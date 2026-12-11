import React, { useState, useEffect, useCallback } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload
} from 'lucide-react';
import { apiRequest } from '../../utils/apiClient';

const DOMAIN_OPTIONS = [
  { code: 'RETAIL_ECOM', label: 'Retail & D2C E-Commerce' },
  { code: 'HOSPITALITY', label: 'Hospitality & Resorts' },
  { code: 'RESTAURANT_FOOD', label: 'Restaurants & Cloud Kitchens' },
  { code: 'SALON_WELLNESS', label: 'Salons & Wellness Spas' },
  { code: 'CLINIC_HEALTH', label: 'Clinics & Healthcare' },
  { code: 'REAL_ESTATE', label: 'Real Estate & Living' },
  { code: 'EDUCATION_COACHING', label: 'Education & Coaching' },
  { code: 'B2B_WHOLESALE', label: 'B2B Wholesale & Distribution' }
];

const TEMPLATE_DOMAINS = ['RETAIL_ECOM', 'HOSPITALITY', 'RESTAURANT_FOOD', 'SALON_WELLNESS'];

export default function OnboardingSetupWizard({
  customerId,
  customerName,
  setupId,
  token,
  providerStatus,
  onUpdated,
  flashSuccess,
  flashError
}) {
  const [stepTab, setStepTab] = useState(0);
  const [loading, setLoading] = useState(false);
  const [setupDetails, setSetupDetails] = useState(null);

  // Domain & Manual
  const [selectedDomain, setSelectedDomain] = useState('RETAIL_ECOM');
  const [manualForm, setManualForm] = useState({ name: '', phone: '', email: '', city: '', state: '' });

  // Discovery & Website
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCity, setSearchCity] = useState('');
  const [discoveryResult, setDiscoveryResult] = useState(null);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [websiteExtractResult, setWebsiteExtractResult] = useState(null);

  // Spreadsheet & Mappings
  const [uploadSummary, setUploadSummary] = useState(null);
  const [mappingState, setMappingState] = useState({ sheets: {}, availableTargets: [], saveReusable: false, templateName: '' });

  // Validation, Conflicts & Apply
  const [importMode, setImportMode] = useState('ATOMIC');
  const [validationResult, setValidationResult] = useState(null);
  const [conflictDecisions, setConflictDecisions] = useState({});
  const [approveSensitive, setApproveSensitive] = useState(false);
  const [applyAsync, setApplyAsync] = useState(false);
  const [applyResult, setApplyResult] = useState(null);

  // Preview, Test, Readiness & Publish
  const [previewExp, setPreviewExp] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [readiness, setReadiness] = useState(null);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);

  const loadSession = useCallback(async () => {
    if (!customerId || !setupId) return;
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}`, { token });
      const data = res.data;
      setSetupDetails(data);
      if (data?.session?.business_domain) setSelectedDomain(data.session.business_domain);
      if (data?.session?.website_url) {
        setWebsiteUrl((prev) => prev || data.session.website_url);
      }

      const rdRes = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/readiness`, { token }).catch(() => null);
      if (rdRes?.data) setReadiness(rdRes.data);
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  }, [customerId, setupId, token, flashError]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadSession();
    });
    return () => { active = false; };
  }, [loadSession]);

  const loadMappings = async () => {
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/mappings`, { token });
      const d = res.data || {};
      const activeSheets = Object.keys(d.suggestedMappings || {}).length > 0 ? d.suggestedMappings : (d.savedMappings || {});
      setMappingState((prev) => ({
        ...prev,
        sheets: activeSheets,
        availableTargets: d.availableTargets || []
      }));
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleDomainSave = async () => {
    try {
      await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/domain`, {
        method: 'PUT',
        token,
        body: { domain: selectedDomain }
      });
      flashSuccess?.(`Domain updated to ${selectedDomain}.`);
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleSaveManual = async () => {
    try {
      await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/manual`, {
        method: 'PUT',
        token,
        body: {
          identity: { name: manualForm.name, city: manualForm.city, state: manualForm.state },
          contacts: { phone: manualForm.phone, email: manualForm.email }
        }
      });
      flashSuccess?.('Manual business configuration saved into draft proposal.');
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleDiscoverBusiness = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/discover`, {
        method: 'POST',
        token,
        body: { googleMapsUrl, query: searchQuery, city: searchCity, websiteUrl }
      });
      setDiscoveryResult(res.data);
      if (res.data?.detectedWebsiteUrl && !websiteUrl) setWebsiteUrl(res.data.detectedWebsiteUrl);
      if (res.data?.degraded) flashError?.(res.data.message || 'Discovery degraded.');
      else flashSuccess?.(`Found ${res.data?.candidates?.length || 0} business candidate(s). Confirm one below.`);
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPlace = async (cand) => {
    try {
      await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/discover/confirm`, {
        method: 'POST',
        token,
        body: {
          placeId: cand.placeId,
          websiteUrl: cand.websiteUri || websiteUrl || null,
          confirmCoordinates: Boolean(cand.latitude && cand.longitude),
          latitude: cand.latitude,
          longitude: cand.longitude
        }
      });
      if (cand.websiteUri) setWebsiteUrl(cand.websiteUri);
      flashSuccess?.(`Confirmed Google Place ID ${cand.placeId}.`);
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleExtractWebsite = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/extract`, {
        method: 'POST',
        token,
        body: { websiteUrl, runAi: true }
      });
      setWebsiteExtractResult(res.data);
      flashSuccess?.(`Extracted ${res.data?.pagesCrawled || 0} page(s) safely.`);
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (evt) => {
    const file = evt.target.files?.[0];
    if (!file) return;
    setLoading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('importMode', importMode);
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/import-file`, {
        method: 'POST',
        token,
        body: form
      });
      setUploadSummary(res.data);
      flashSuccess?.(`Uploaded '${file.name}' (${res.data?.totalDataRows || 0} rows across ${res.data?.sheetNames?.length || 0} sheet(s)).`);
      await loadMappings();
      await loadSession();
      setStepTab(1);
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
      evt.target.value = '';
    }
  };

  const handleDownloadTemplate = async (domainCode) => {
    try {
      const rawRes = await apiRequest(`/api/v1/admin/customers/templates/${domainCode}/download`, {
        token,
        rawResponse: true
      });
      const blob = await rawRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `survya-${domainCode.toLowerCase()}-template.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleUpdateMappingRule = (sheetName, sourceCol, patch) => {
    setMappingState((prev) => {
      const sheet = prev.sheets[sheetName];
      if (!sheet) return prev;
      const nextRules = (sheet.rules || []).map((r) =>
        r.sourceCol === sourceCol ? { ...r, ...patch, confirmed: true, requiresConfirmation: false } : r
      );
      return {
        ...prev,
        sheets: {
          ...prev.sheets,
          [sheetName]: { ...sheet, rules: nextRules }
        }
      };
    });
  };

  const handleSaveMappings = async () => {
    try {
      await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/mappings`, {
        method: 'PUT',
        token,
        body: {
          mappedSheets: mappingState.sheets,
          saveAsReusableTemplate: mappingState.saveReusable,
          templateName: mappingState.templateName || undefined
        }
      });
      flashSuccess?.('Column mappings saved cleanly.');
      setStepTab(2);
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleValidateData = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/validate`, {
        method: 'POST',
        token,
        body: { importMode }
      });
      setValidationResult(res.data);
      const initConf = {};
      (res.data?.conflicts || []).forEach((c) => {
        initConf[c.id] = { action: 'KEEP_EXISTING', editedValue: '' };
      });
      setConflictDecisions(initConf);
      flashSuccess?.(`Validation finished (${res.data?.validation?.blockingErrorsCount || 0} blocking error(s), ${res.data?.conflicts?.length || 0} conflict(s)).`);
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadErrors = async (fmt = 'csv') => {
    try {
      const rawRes = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/errors/download?format=${fmt}`, {
        token,
        rawResponse: true
      });
      const blob = await rawRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `onboarding-errors-${setupId}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleResolveProposal = async () => {
    try {
      const resolutions = Object.entries(conflictDecisions).map(([conflictId, dec]) => ({
        conflictId: Number(conflictId),
        action: dec.action,
        editedValue: dec.action === 'EDIT_VALUE' ? dec.editedValue : undefined
      }));
      await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/proposal`, {
        method: 'PUT',
        token,
        body: {
          expectedProposalVersion: validationResult?.proposal?.proposal_version || setupDetails?.proposal?.proposal_version,
          resolutions,
          approveSensitiveFields: approveSensitive
        }
      });
      flashSuccess?.('Proposal & sensitive approvals saved cleanly.');
      setStepTab(3);
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleApplyDraft = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/apply`, {
        method: 'POST',
        token,
        body: {
          importMode,
          async: applyAsync,
          idempotencyKey: `ui_apply_${customerId}_${setupId}_${setupDetails?.proposal?.proposal_version || 'v'}_${importMode}`
        }
      });
      setApplyResult(res.data);
      flashSuccess?.(applyAsync ? 'Background import job queued cleanly.' : 'Draft business setup applied cleanly.');
      await loadSession();
      onUpdated?.();
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelJob = async (jobId) => {
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/jobs/${jobId}/cancel`, {
        method: 'POST',
        token
      });
      flashSuccess?.(res.data?.message || (res.data?.cancelled ? 'Job cancelled prior to commit.' : 'Unable to cancel committed job.'));
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handlePreviewDraftExperience = async () => {
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/preview-experience`, { token });
      setPreviewExp(res.data);
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleRunTests = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/test`, {
        method: 'POST',
        token
      });
      setTestResult(res.data);
      if (res.data?.passed) flashSuccess?.('All sandbox verification checks passed.');
      else flashError?.('Verification reported blockers.');
      loadSession();
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async () => {
    setConfirmPublishOpen(false);
    setLoading(true);
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${setupId}/publish`, {
        method: 'POST',
        token,
        body: { confirmPublish: true }
      });
      flashSuccess?.(`Published '${customerName}' cleanly (${res.data?.readinessState}).`);
      await loadSession();
      onUpdated?.();
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  const session = setupDetails?.session;
  const jobs = setupDetails?.jobs || [];
  const valErrors = validationResult?.validation?.errors || setupDetails?.errors || [];
  const activeConflicts = validationResult?.conflicts || setupDetails?.conflicts || [];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Persistent Locked Context Banner */}
      <Paper elevation={0} sx={{ p: 1.5, border: '1px solid #CBD5E1', bgcolor: '#F8FAFC', borderRadius: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={1}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Chip size="small" color="primary" label={`Context Locked: ${customerName || `Tenant #${customerId}`}`} />
            <Chip size="small" variant="outlined" label={`Tenant #${customerId} · Setup #${setupId}`} />
            <Chip size="small" variant="outlined" label={session?.business_domain || selectedDomain} />
            <Chip
              size="small"
              color={session?.status === 'PUBLISHED' ? 'success' : session?.status === 'FAILED' ? 'error' : 'info'}
              label={`Session: ${session?.status || 'CREATED'}`}
            />
            {readiness && (
              <Chip
                size="small"
                color={readiness.readinessState === 'PRODUCTION_READY' || readiness.readinessState === 'PUBLISHED' ? 'success' : 'warning'}
                label={`Readiness: ${readiness.readinessState} (${readiness.readinessScore}%)`}
              />
            )}
          </Stack>
          <Button size="small" variant="outlined" onClick={loadSession} startIcon={<RefreshCw size={14} />}>
            Refresh
          </Button>
        </Stack>
        {loading && <LinearProgress sx={{ mt: 1 }} />}
      </Paper>

      <Paper elevation={0} sx={{ border: '1px solid #E2E8F0', borderRadius: 2 }}>
        <Tabs value={stepTab} onChange={(_, v) => { setStepTab(v); if (v === 1) loadMappings(); }} variant="scrollable" scrollButtons="auto">
          <Tab label="1. Domain & Sources" />
          <Tab label="2. Map Columns" />
          <Tab label="3. Validate & Conflicts" />
          <Tab label="4. Apply Draft & Jobs" />
          <Tab label="5. Test & Publish" />
        </Tabs>
        <Divider />

        {/* STEP 1: DOMAIN & SOURCES */}
        {stepTab === 0 && (
          <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="center">
              <FormControl size="small" sx={{ minWidth: 260 }}>
                <InputLabel>Primary Domain</InputLabel>
                <Select label="Primary Domain" value={selectedDomain} onChange={(e) => setSelectedDomain(e.target.value)}>
                  {DOMAIN_OPTIONS.map((d) => <MenuItem key={d.code} value={d.code}>{d.label}</MenuItem>)}
                </Select>
              </FormControl>
              <Button variant="outlined" size="small" onClick={handleDomainSave}>Save Domain</Button>
            </Stack>

            {/* Google Discovery */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.5}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Search size={16} />
                  <Typography variant="subtitle2" fontWeight={700}>Google Business Discovery</Typography>
                </Stack>
                <Chip
                  size="small"
                  label={providerStatus?.providers?.googlePlaces?.status || 'UNKNOWN'}
                  color={providerStatus?.providers?.googlePlaces?.configured ? 'success' : 'warning'}
                />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
                <TextField size="small" fullWidth label="Google Maps / Profile URL" placeholder="https://maps.app.goo.gl/..." value={googleMapsUrl} onChange={(e) => setGoogleMapsUrl(e.target.value)} />
                <TextField size="small" label="Business Name Query" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} sx={{ minWidth: 180 }} />
                <TextField size="small" label="City" value={searchCity} onChange={(e) => setSearchCity(e.target.value)} sx={{ minWidth: 140 }} />
                <Button variant="contained" size="small" onClick={handleDiscoverBusiness} disabled={loading}>Find business</Button>
              </Stack>
              {discoveryResult && (
                <Box sx={{ mt: 1.5 }}>
                  <Alert severity={discoveryResult.degraded ? 'warning' : 'info'} sx={{ mb: 1 }}>
                    {discoveryResult.attribution?.requiredDisplayText} — {discoveryResult.message || discoveryResult.attribution?.governanceNote}
                  </Alert>
                  {(discoveryResult.candidates || []).map((c) => (
                    <Paper key={c.placeId} variant="outlined" sx={{ p: 1.25, mb: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                      <Box>
                        <Typography variant="body2" fontWeight={700}>{c.displayName} ({c.placeId})</Typography>
                        <Typography variant="caption" color="text.secondary">{c.formattedAddress} · {c.websiteUri || 'No website'}</Typography>
                      </Box>
                      <Button size="small" variant="outlined" onClick={() => handleConfirmPlace(c)}>
                        {session?.selected_place_id === c.placeId ? 'Confirmed' : 'Confirm Match'}
                      </Button>
                    </Paper>
                  ))}
                </Box>
              )}
            </Paper>

            {/* Website Extraction */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center" mb={1.5}>
                <Globe size={16} />
                <Typography variant="subtitle2" fontWeight={700}>Website Extraction & AI Structuring</Typography>
                <Chip size="small" label={providerStatus?.providers?.ai?.status || 'FALLBACK'} />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <TextField size="small" fullWidth label="Merchant HTTPS Website URL" placeholder="https://example.com" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} />
                <Button variant="contained" size="small" onClick={handleExtractWebsite} startIcon={<Sparkles size={14} />} disabled={loading || !websiteUrl}>
                  Extract details
                </Button>
              </Stack>
              {websiteExtractResult && (
                <Box sx={{ mt: 1.5 }}>
                  <Typography variant="caption" color="text.secondary">
                    Crawled {websiteExtractResult.pagesCrawled} page(s) · AI Mode: {websiteExtractResult.aiExtraction?.modeUsed || 'NONE'} · Cost: ${websiteExtractResult.aiExtraction?.tokenUsage?.estimatedCostUsd || 0}
                  </Typography>
                  {websiteExtractResult.aiExtraction?.scrubbedWarnings?.map((w, idx) => (
                    <Alert key={idx} severity="warning" sx={{ mt: 0.75 }}>{w}</Alert>
                  ))}
                </Box>
              )}
            </Paper>

            {/* Excel / CSV Upload & Template Download */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} mb={1.5}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <FileSpreadsheet size={16} />
                  <Typography variant="subtitle2" fontWeight={700}>Excel (.xlsx) / CSV Upload</Typography>
                </Stack>
                <Stack direction="row" spacing={1} flexWrap="wrap">
                  {TEMPLATE_DOMAINS.map((td) => (
                    <Button key={td} size="small" variant="outlined" startIcon={<Download size={13} />} onClick={() => handleDownloadTemplate(td)}>
                      {td.replace('_', ' ')} Template
                    </Button>
                  ))}
                </Stack>
              </Stack>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Button component="label" variant="contained" size="small" startIcon={<Upload size={14} />}>
                  Upload file (.xlsx / .csv)
                  <input type="file" hidden accept=".xlsx,.csv" onChange={handleFileUpload} />
                </Button>
                {uploadSummary && (
                  <Chip
                    size="small"
                    color={uploadSummary.formulaViolations?.length ? 'error' : 'success'}
                    label={`${uploadSummary.totalDataRows} rows · ${(uploadSummary.sheetNames || []).join(', ')}`}
                  />
                )}
              </Stack>
            </Paper>

            {/* Manual Fallback Entry */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="subtitle2" fontWeight={700} mb={1.5}>Manual Entry</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} flexWrap="wrap">
                <TextField size="small" label="Business / Store Name" value={manualForm.name} onChange={(e) => setManualForm({ ...manualForm, name: e.target.value })} />
                <TextField size="small" label="Phone" value={manualForm.phone} onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })} />
                <TextField size="small" label="Email" value={manualForm.email} onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })} />
                <TextField size="small" label="City" value={manualForm.city} onChange={(e) => setManualForm({ ...manualForm, city: e.target.value })} />
                <TextField size="small" label="State" value={manualForm.state} onChange={(e) => setManualForm({ ...manualForm, state: e.target.value })} />
                <Button variant="outlined" size="small" onClick={handleSaveManual}>Save Manual Config</Button>
              </Stack>
            </Paper>
          </Box>
        )}

        {/* STEP 2: MAP COLUMNS */}
        {stepTab === 1 && (
          <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle2" fontWeight={700}>Column Mapping Review</Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <FormControlLabel
                  control={<Checkbox size="small" checked={mappingState.saveReusable} onChange={(e) => setMappingState({ ...mappingState, saveReusable: e.target.checked })} />}
                  label={<Typography variant="caption">Save reusable template</Typography>}
                />
                {mappingState.saveReusable && (
                  <TextField size="small" label="Template Name" value={mappingState.templateName} onChange={(e) => setMappingState({ ...mappingState, templateName: e.target.value })} />
                )}
                <Button variant="contained" size="small" onClick={handleSaveMappings}>Map columns & Continue</Button>
              </Stack>
            </Stack>
            {Object.keys(mappingState.sheets || {}).length === 0 ? (
              <Alert severity="info">No spreadsheet uploaded yet. Upload a file in Step 1 or proceed to Validate Data.</Alert>
            ) : (
              Object.entries(mappingState.sheets).map(([sName, sConf]) => (
                <Paper key={sName} variant="outlined" sx={{ p: 1.5 }}>
                  <Typography variant="subtitle2" fontWeight={700} mb={1}>Worksheet: {sName} ({sConf.rowCount || 0} rows)</Typography>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Source Column</TableCell>
                        <TableCell>Target Field</TableCell>
                        <TableCell>Origin</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(sConf.rules || []).map((r) => (
                        <TableRow key={r.sourceCol}>
                          <TableCell>{r.sourceCol}</TableCell>
                          <TableCell>
                            <Select
                              size="small"
                              value={r.targetField || ''}
                              displayEmpty
                              onChange={(e) => handleUpdateMappingRule(sName, r.sourceCol, { targetField: e.target.value || null })}
                              sx={{ minWidth: 200 }}
                            >
                              <MenuItem value=""><em>-- Select Target --</em></MenuItem>
                              <MenuItem value="IGNORE">IGNORE Column</MenuItem>
                              <MenuItem value="variant_attribute">Custom Variant Attribute</MenuItem>
                              {(mappingState.availableTargets || []).map((t) => (
                                <MenuItem key={t.key} value={t.key}>{t.label} ({t.key})</MenuItem>
                              ))}
                            </Select>
                          </TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={r.requiresConfirmation ? 'AMBIGUOUS — CONFIRM' : (r.mappingOrigin || 'DIRECT')}
                              color={r.requiresConfirmation ? 'warning' : 'default'}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Paper>
              ))
            )}
          </Box>
        )}

        {/* STEP 3: VALIDATE & CONFLICTS */}
        {stepTab === 2 && (
          <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
              <FormControl size="small" sx={{ minWidth: 180 }}>
                <InputLabel>Import Mode</InputLabel>
                <Select label="Import Mode" value={importMode} onChange={(e) => setImportMode(e.target.value)}>
                  <MenuItem value="ATOMIC">ATOMIC (All-or-Nothing)</MenuItem>
                  <MenuItem value="PARTIAL">PARTIAL (Skip Invalid Rows)</MenuItem>
                </Select>
              </FormControl>
              <Button variant="contained" size="small" onClick={handleValidateData} disabled={loading}>Validate data</Button>
              {valErrors.length > 0 && (
                <>
                  <Button variant="outlined" size="small" startIcon={<Download size={14} />} onClick={() => handleDownloadErrors('csv')}>Error CSV</Button>
                  <Button variant="outlined" size="small" startIcon={<Download size={14} />} onClick={() => handleDownloadErrors('xlsx')}>Error XLSX</Button>
                </>
              )}
            </Stack>

            {valErrors.length > 0 && (
              <Paper variant="outlined" sx={{ p: 1.5 }}>
                <Typography variant="subtitle2" fontWeight={700} color="error.main" mb={1}>
                  Validation Diagnostics ({valErrors.length})
                </Typography>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Sheet / Row</TableCell>
                      <TableCell>Column</TableCell>
                      <TableCell>Severity</TableCell>
                      <TableCell>Code</TableCell>
                      <TableCell>Explanation</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {valErrors.slice(0, 25).map((e, i) => (
                      <TableRow key={e.id || i}>
                        <TableCell>{e.sheet_name} #{e.row_number}</TableCell>
                        <TableCell>{e.column_name}</TableCell>
                        <TableCell><Chip size="small" label={e.severity} color={e.severity === 'BLOCKING_ERROR' ? 'error' : 'warning'} /></TableCell>
                        <TableCell>{e.error_code}</TableCell>
                        <TableCell>{e.explanation}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Paper>
            )}

            <Paper variant="outlined" sx={{ p: 1.5 }}>
              <Typography variant="subtitle2" fontWeight={700} mb={1}>Multi-Source Conflicts & Sensitive Approvals ({activeConflicts.length})</Typography>
              {activeConflicts.length > 0 && (
                <Table size="small" sx={{ mb: 1.5 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Entity / Field</TableCell>
                      <TableCell>Live Value</TableCell>
                      <TableCell>Resolution Action</TableCell>
                      <TableCell>Custom Value</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {activeConflicts.map((c) => {
                      const cur = conflictDecisions[c.id] || { action: c.resolution_action === 'UNRESOLVED' ? 'KEEP_EXISTING' : c.resolution_action, editedValue: '' };
                      return (
                        <TableRow key={c.id}>
                          <TableCell>{c.entity_kind} [{c.entity_key}] · {c.field_name}</TableCell>
                          <TableCell>{c.existing_value_json}</TableCell>
                          <TableCell>
                            <Select
                              size="small"
                              value={cur.action}
                              onChange={(e) => setConflictDecisions((p) => ({ ...p, [c.id]: { ...cur, action: e.target.value } }))}
                            >
                              <MenuItem value="KEEP_EXISTING">KEEP EXISTING</MenuItem>
                              <MenuItem value="ACCEPT_INCOMING">ACCEPT INCOMING</MenuItem>
                              <MenuItem value="EDIT_VALUE">EDIT VALUE</MenuItem>
                              <MenuItem value="IGNORE">IGNORE</MenuItem>
                            </Select>
                          </TableCell>
                          <TableCell>
                            {cur.action === 'EDIT_VALUE' && (
                              <TextField size="small" value={cur.editedValue} onChange={(e) => setConflictDecisions((p) => ({ ...p, [c.id]: { ...cur, editedValue: e.target.value } }))} />
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                <FormControlLabel
                  control={<Checkbox size="small" checked={approveSensitive} onChange={(e) => setApproveSensitive(e.target.checked)} />}
                  label={<Typography variant="body2">Confirm review of pricing, tariffs, opening inventory, GST & policies</Typography>}
                />
                <Button variant="contained" size="small" onClick={handleResolveProposal} disabled={loading}>Review changes & Approve Draft</Button>
              </Stack>
            </Paper>
          </Box>
        )}

        {/* STEP 4: APPLY DRAFT & JOBS */}
        {stepTab === 3 && (
          <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
              <FormControlLabel
                control={<Checkbox size="small" checked={applyAsync} onChange={(e) => setApplyAsync(e.target.checked)} />}
                label={<Typography variant="body2">Run asynchronously via Worker Queue</Typography>}
              />
              <Button variant="contained" size="small" startIcon={<Play size={14} />} onClick={handleApplyDraft} disabled={loading}>
                Apply draft ({importMode})
              </Button>
              <Button variant="outlined" size="small" onClick={() => setStepTab(4)}>Proceed to Test & Publish</Button>
            </Stack>

            {applyResult && (
              <Alert severity="success">
                Job #{applyResult.jobId || applyResult.importJobId} status: <strong>{applyResult.status}</strong>
                {applyResult.idempotentReplay ? ' (Idempotent replay — existing balances protected)' : ''}
              </Alert>
            )}

            <Paper variant="outlined" sx={{ p: 1.5 }}>
              <Typography variant="subtitle2" fontWeight={700} mb={1}>Setup Jobs, Telemetry & Cost Ledger</Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Job ID</TableCell>
                    <TableCell>Kind</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Stage</TableCell>
                    <TableCell>Tokens / Cost</TableCell>
                    <TableCell>Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {jobs.map((j) => (
                    <TableRow key={j.id}>
                      <TableCell>#{j.id}</TableCell>
                      <TableCell>{j.job_kind}</TableCell>
                      <TableCell><Chip size="small" label={j.status} /></TableCell>
                      <TableCell>{j.stage_label || '—'}</TableCell>
                      <TableCell>{j.ai_prompt_tokens || 0}/{j.ai_completion_tokens || 0} · ${Number(j.estimated_cost_usd || 0).toFixed(4)}</TableCell>
                      <TableCell>
                        {!j.committed_at && j.status !== 'CANCELLED' && (
                          <Button size="small" color="error" onClick={() => handleCancelJob(j.id)}>Cancel Job</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </Box>
        )}

        {/* STEP 5: TEST & PUBLISH */}
        {stepTab === 4 && (
          <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Stack direction="row" spacing={1.5} flexWrap="wrap">
              <Button variant="outlined" size="small" onClick={handlePreviewDraftExperience} startIcon={<ExternalLink size={14} />}>
                Load Draft Studio Preview
              </Button>
              <Button variant="contained" size="small" onClick={handleRunTests} startIcon={<Play size={14} />} disabled={loading}>
                Run tests (Sandbox)
              </Button>
              <Button
                variant="contained"
                color="success"
                size="small"
                startIcon={<ShieldCheck size={14} />}
                onClick={() => setConfirmPublishOpen(true)}
                disabled={loading || !readiness?.hasPassingVerification}
              >
                Publish Business Setup
              </Button>
            </Stack>

            {readiness && (
              <Paper variant="outlined" sx={{ p: 1.5 }}>
                <Typography variant="subtitle2" fontWeight={700} mb={1}>
                  Readiness Checks ({readiness.readinessState} — {readiness.readinessScore}%)
                </Typography>
                <Stack spacing={0.5}>
                  {(readiness.checks || []).map((chk) => (
                    <Stack key={chk.key} direction="row" spacing={1} alignItems="center">
                      {chk.passed ? <CheckCircle2 size={15} color="#16A34A" /> : <AlertCircle size={15} color={chk.optional ? '#D97706' : '#DC2626'} />}
                      <Typography variant="body2">{chk.label}</Typography>
                      {chk.optional && <Chip size="small" label="Optional" />}
                    </Stack>
                  ))}
                </Stack>
                {(readiness.blockers || []).map((b, i) => (
                  <Alert key={i} severity="error" sx={{ mt: 1 }}>{b}</Alert>
                ))}
              </Paper>
            )}

            {testResult && (
              <Alert severity={testResult.passed ? 'success' : 'error'}>
                <strong>Synthetic Sandbox Verification ({testResult.readinessState})</strong> — {testResult.simulationOnlyNotice}
              </Alert>
            )}

            {previewExp && (
              <Paper variant="outlined" sx={{ p: 1.5 }}>
                <Typography variant="subtitle2" fontWeight={700} mb={0.5}>
                  Authenticated Draft Studio Preview: {previewExp.experience?.name} (`/x/{previewExp.experience?.slug}`)
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Public Access Locked: {previewExp.publicAccessBlockedWhileDraft ? 'YES (HTTP 410 until published)' : 'NO (Live)'} · Draft Flows: {previewExp.draftFlows?.length || 0} · Draft FAQs: {previewExp.draftFaqs?.length || 0}
                </Typography>
              </Paper>
            )}
          </Box>
        )}
      </Paper>

      <Dialog open={confirmPublishOpen} onClose={() => setConfirmPublishOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Confirm Customer Publish</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Promote approved draft storefront, catalog, and FAQ knowledge for <strong>{customerName}</strong> (Tenant #{customerId})? Live WhatsApp sending remains off until WABA credentials are connected.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmPublishOpen(false)}>Cancel</Button>
          <Button variant="contained" color="success" startIcon={<RotateCcw size={14} />} onClick={handlePublish}>Confirm Publish</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
