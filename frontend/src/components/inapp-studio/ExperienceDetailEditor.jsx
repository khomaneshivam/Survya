import React, { useState, useMemo } from 'react';
import {
  Box,
  Tabs as MuiTabs,
  Tab,
  Button as MuiButton,
  IconButton,
  Tooltip,
  Chip,
  ToggleButton,
  ToggleButtonGroup,
  Paper,
  Typography
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import SmartphoneOutlinedIcon from '@mui/icons-material/SmartphoneOutlined';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import { uiToast } from '../ui';
import { getAuthHeaders } from '../../utils/apiAuth';
import BrandingConnectionsTab from './BrandingConnectionsTab';
import MultiScreenFlowTab from './MultiScreenFlowTab';
import FormValidationBuilderTab from './FormValidationBuilderTab';
import AnalyticsGovernanceTab from './AnalyticsGovernanceTab';
import LiveMobilePreviewModal from './LiveMobilePreviewModal';
import PublicExperiencePage from '../../pages/PublicExperiencePage';

const DETAIL_TABS = [
  { id: 'branding', label: 'Theme & Branding', icon: <PaletteOutlinedIcon fontSize="small" /> },
  { id: 'content', label: 'Content & Trust', icon: <LayersOutlinedIcon fontSize="small" /> },
  { id: 'preview', label: 'Live Preview', icon: <SmartphoneOutlinedIcon fontSize="small" /> },
  { id: 'share', label: 'Share & Analytics', icon: <ShareOutlinedIcon fontSize="small" /> }
];

export default function ExperienceDetailEditor({
  experience,
  token,
  onBack,
  onRefresh,
  onOpenQr,
  toast
}) {
  const [activeTab, setActiveTab] = useState('content'); // 'branding' | 'content' | 'preview' | 'share'
  const [contentSection, setContentSection] = useState('screens'); // 'screens' | 'forms'
  const [targetFormScreenId, setTargetFormScreenId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  const publicUrl = `/x/${experience.slug}`;
  const notify = toast || ((msg, sev) => uiToast(msg, sev));

  const handleCopyUrl = () => {
    const fullUrl = `${window.location.origin}${publicUrl}`;
    navigator.clipboard.writeText(fullUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
    notify('Experience URL copied to clipboard', 'success');
  };

  const handleSaveBranding = async (updatedData) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/inapp/experiences/${experience.id}`, {
        method: 'PUT',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(updatedData)
      });
      const data = await res.json();
      if (data.success) {
        if (onRefresh) await onRefresh();
        notify('Branding & settings updated successfully', 'success');
      } else {
        uiToast(data.message || 'Failed to update experience', 'error');
      }
    } catch (err) {
      uiToast(err.message || 'Error saving experience', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    const newStatus = experience.status === 'PUBLISHED' ? 'PAUSED' : 'PUBLISHED';
    try {
      const endpoint = newStatus === 'PUBLISHED'
        ? `/api/v1/studio/experiences/${experience.id}/publish`
        : `/api/v1/inapp/experiences/${experience.id}/status`;
      const method = newStatus === 'PUBLISHED' ? 'POST' : 'PATCH';
      const bodyPayload = newStatus === 'PUBLISHED' ? { changelog: 'Published from Studio editor' } : { status: newStatus };

      const res = await fetch(endpoint, {
        method,
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(bodyPayload)
      });
      const data = await res.json();
      if (data.success) {
        notify(`Experience ${newStatus === 'PUBLISHED' ? 'published' : 'paused'}`, 'success');
        if (onRefresh) onRefresh();
      } else {
        uiToast(data.message || 'Failed to update status', 'error');
      }
    } catch (err) {
      uiToast(err.message || 'Error updating status', 'error');
    }
  };

  const handleJumpToFormBuilder = (screen) => {
    setTargetFormScreenId(screen.id);
    setActiveTab('content');
    setContentSection('forms');
  };

  const draftPreviewPayload = useMemo(() => {
    const parseJson = (val, fb) => {
      if (val && typeof val === 'object') return val;
      try { return JSON.parse(val || JSON.stringify(fb)); } catch { return fb; }
    };
    const rawScreens = experience.screens || [];
    const normalizedScreens = rawScreens.map((s, idx) => ({
      id: s.id,
      screenKey: s.screen_key || s.screenKey,
      title: s.title || '',
      subtitle: s.subtitle || '',
      screenType: s.screen_type || s.screenType || 'DYNAMIC_FORM',
      config: parseJson(s.config_json, s.config || {}),
      navigationRules: parseJson(s.transitions_json, s.navigationRules || {}),
      displayOrder: s.display_order ?? idx
    }));
    const fieldsMap = {};
    for (const s of rawScreens) {
      fieldsMap[s.id] = (s.fields || []).map((f) => ({
        id: f.id,
        fieldKey: f.field_key || f.fieldKey,
        label: f.label,
        fieldType: f.field_type || f.fieldType || 'TEXT',
        required: Boolean(f.required),
        placeholder: f.placeholder || '',
        options: parseJson(f.options_json, f.options || []),
        validation: parseJson(f.validation_json, f.validation || {})
      }));
    }
    return {
      experience: {
        id: experience.id,
        slug: experience.slug,
        name: experience.name,
        domainType: experience.domain_type,
        entryScreenKey: experience.entry_screen_key || normalizedScreens[0]?.screenKey || 'welcome',
        theme: parseJson(experience.theme_json, {}),
        features: parseJson(experience.features_json, {})
      },
      screens: normalizedScreens,
      formFieldsByScreen: fieldsMap
    };
  }, [experience]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Top Header */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
          <MuiButton
            variant="outlined"
            size="small"
            startIcon={<ArrowBackIcon fontSize="small" />}
            onClick={onBack}
          >
            Back to Studio
          </MuiButton>

          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h6" sx={{ fontSize: '18px', fontWeight: 700, m: 0 }}>
                {experience.name}
              </Typography>
              <Chip
                label={experience.status}
                size="small"
                color={experience.status === 'PUBLISHED' ? 'success' : (experience.status === 'PAUSED' ? 'warning' : 'default')}
              />
              <Chip label={experience.domain_type} size="small" variant="outlined" />
            </Box>
            <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'text.secondary' }}>
              {publicUrl}
            </Typography>
          </Box>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Tooltip title="QR Code">
            <IconButton size="small" onClick={() => onOpenQr(experience)} sx={{ border: '1px solid #CBD5E1' }}>
              <QrCode2Icon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={copied ? 'Copied URL' : 'Copy Public URL'}>
            <IconButton size="small" onClick={handleCopyUrl} color={copied ? 'success' : 'default'} sx={{ border: '1px solid #CBD5E1' }}>
              {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Tooltip title="Open Live Experience">
            <IconButton
              size="small"
              component="a"
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              sx={{ border: '1px solid #CBD5E1' }}
            >
              <OpenInNewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <MuiButton
            variant={experience.status === 'PUBLISHED' ? 'outlined' : 'contained'}
            size="small"
            startIcon={experience.status === 'PUBLISHED' ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
            onClick={handleToggleStatus}
          >
            {experience.status === 'PUBLISHED' ? 'Pause Experience' : 'Publish Experience'}
          </MuiButton>
        </Box>
      </Box>

      {/* Consolidated 4 Clean MUI Scrollable Tabs */}
      <Box sx={{ borderBottom: '1px solid #E2E8F0', bgcolor: 'background.paper', borderRadius: '10px 10px 0 0', px: 1 }}>
        <MuiTabs
          value={activeTab}
          onChange={(_, val) => setActiveTab(val)}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label="Experience editor tabs"
        >
          {DETAIL_TABS.map((t) => (
            <Tab key={t.id} value={t.id} label={t.label} icon={t.icon} iconPosition="start" />
          ))}
        </MuiTabs>
      </Box>

      {/* Tab 1: Theme & Branding */}
      {activeTab === 'branding' && (
        <BrandingConnectionsTab
          experience={experience}
          token={token}
          onSave={handleSaveBranding}
          saving={saving}
        />
      )}

      {/* Tab 2: Content & Trust (Multi-Screen Flow + Form Validation) */}
      {activeTab === 'content' && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={contentSection}
              onChange={(_, val) => val && setContentSection(val)}
            >
              <ToggleButton value="screens">Multi-Screen Flow ({(experience.screens || []).length})</ToggleButton>
              <ToggleButton value="forms">Form Fields &amp; Validation</ToggleButton>
            </ToggleButtonGroup>

            <MuiButton
              size="small"
              variant="outlined"
              onClick={() => setActiveTab('branding')}
            >
              Edit Trust Badges in Theme &amp; Branding
            </MuiButton>
          </Box>

          {contentSection === 'screens' ? (
            <MultiScreenFlowTab
              experience={experience}
              token={token}
              screens={experience.screens || []}
              onRefresh={onRefresh}
              onOpenFormBuilder={handleJumpToFormBuilder}
              toast={notify}
            />
          ) : (
            <FormValidationBuilderTab
              experience={experience}
              token={token}
              screens={experience.screens || []}
              selectedScreenId={targetFormScreenId}
              onRefresh={onRefresh}
              toast={notify}
            />
          )}
        </Box>
      )}

      {/* Tab 3: Live Preview */}
      {activeTab === 'preview' && (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Interactive Mobile Preview ({experience.status})
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                Preview the live mobile experience or test steps safely before sharing with customers.
              </Typography>
            </Box>
            <MuiButton
              variant="outlined"
              size="small"
              startIcon={<SmartphoneOutlinedIcon fontSize="small" />}
              onClick={() => setPreviewModalOpen(true)}
            >
              Open Fullscreen Frame
            </MuiButton>
          </Box>
          <Box sx={{ maxWidth: 440, height: 640, mx: 'auto', borderRadius: 4, overflow: 'hidden', border: '1px solid #CBD5E1', position: 'relative', transform: 'translateZ(0)' }}>
            {experience.status === 'PUBLISHED' ? (
              <PublicExperiencePage key={`exp-live-${experience.slug}`} slug={experience.slug} isPreview demoMode />
            ) : (
              <PublicExperiencePage
                key={`exp-draft-${experience.id}`}
                slug={experience.slug}
                isPreview
                demoMode
                previewExperience={draftPreviewPayload.experience}
                previewScreens={draftPreviewPayload.screens}
                previewFields={draftPreviewPayload.formFieldsByScreen}
              />
            )}
          </Box>
        </Paper>
      )}

      {/* Tab 4: Share & Analytics */}
      {activeTab === 'share' && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Share Public Concierge / Storefront Link</Typography>
              <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'text.secondary' }}>
                {typeof window !== 'undefined' ? `${window.location.origin}${publicUrl}` : publicUrl}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <MuiButton variant="outlined" size="small" startIcon={<ContentCopyIcon fontSize="small" />} onClick={handleCopyUrl}>
                {copied ? 'Copied' : 'Copy Link'}
              </MuiButton>
              <MuiButton variant="contained" size="small" startIcon={<QrCode2Icon fontSize="small" />} onClick={() => onOpenQr(experience)}>
                Show QR Code
              </MuiButton>
            </Box>
          </Paper>

          <AnalyticsGovernanceTab
            token={token}
            experiences={[experience]}
            onRefreshExperiences={onRefresh}
            toast={notify}
          />
        </Box>
      )}

      <LiveMobilePreviewModal
        isOpen={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        experience={experience}
      />
    </Box>
  );
}
