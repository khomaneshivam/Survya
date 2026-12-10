import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { getAuthHeaders } from '../utils/apiAuth';
import { PageHeader, Skeleton, Card, CardBody, Button, Badge, Tabs, DataTable, uiToast } from '../components/ui';
import ExperiencesListView from '../components/inapp-studio/ExperiencesListView';
import ExperienceDetailEditor from '../components/inapp-studio/ExperienceDetailEditor';
import StarterPackModal from '../components/inapp-studio/StarterPackModal';
import GuidedStudioWizard from '../components/inapp-studio/GuidedStudioWizard';
import IndustryTemplatesTab from '../components/inapp-studio/IndustryTemplatesTab';
import EmailGoalsTab from '../components/inapp-studio/EmailGoalsTab';
import AnalyticsGovernanceTab from '../components/inapp-studio/AnalyticsGovernanceTab';
import QrCodeModal from '../components/inapp-studio/QrCodeModal';
import NegotiationsAndCallsModal from '../components/inapp-studio/NegotiationsAndCallsModal';
import PublicExperiencePage from './PublicExperiencePage';
import {
  LayoutDashboard,
  Layers,
  Sparkles,
  Link2,
  Activity,
  Smartphone,
  Plus,
  Copy,
  ExternalLink,
  MessageCircle,
  Mail,
  BarChart3
} from 'lucide-react';

const STUDIO_TABS = [
  { id: 'experiences', label: 'Theme & Branding', icon: Layers },
  { id: 'templates', label: 'Content & Trust', icon: Sparkles },
  { id: 'simulator', label: 'Live Preview', icon: Smartphone },
  { id: 'analytics', label: 'Share & Analytics', icon: BarChart3 }
];

export default function InAppStudioPage() {
  const { token } = useAuth();
  const [studioTab, setStudioTab] = useState('experiences');
  const [analyticsSubTab, setAnalyticsSubTab] = useState('analytics');
  const [contentSubTab, setContentSubTab] = useState('templates');
  const [overview, setOverview] = useState(null);
  const [experiences, setExperiences] = useState([]);
  const [shareLinks, setShareLinks] = useState([]);
  const [historyRows, setHistoryRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedExperience, setSelectedExperience] = useState(null);
  const [simulatorExp, setSimulatorExp] = useState(null);
  const [simulatorPreview, setSimulatorPreview] = useState(null);

  // Share link form
  const [shareForm, setShareForm] = useState({
    experienceId: '',
    phoneNumber: '',
    prefilledMessage: '',
    initialReplyText: ''
  });
  const [generatingLink, setGeneratingLink] = useState(false);

  // Modals
  const [starterModalOpen, setStarterModalOpen] = useState(false);
  const [starterLoading, setStarterLoading] = useState(false);
  const [guidedWizardOpen, setGuidedWizardOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrData, setQrData] = useState(null);
  const [negModalOpen, setNegModalOpen] = useState(false);

  const showToast = useCallback((msg, severity) => {
    uiToast(msg, severity);
  }, []);

  const loadExperiences = useCallback(async () => {
    try {
      setLoading(true);
      const [expRes, ovRes, linkRes, histRes] = await Promise.all([
        fetch('/api/v1/inapp/experiences', { headers: getAuthHeaders(token) }),
        fetch('/api/v1/studio/overview', { headers: getAuthHeaders(token) }),
        fetch('/api/v1/studio/share-links', { headers: getAuthHeaders(token) }),
        fetch('/api/v1/studio/execution-history?limit=40', { headers: getAuthHeaders(token) })
      ]);
      const expData = await expRes.json();
      if (expData.success) {
        const list = expData.data || [];
        setExperiences(list);
        setSimulatorExp((prev) => prev || list[0] || null);
        setShareForm((f) => (!f.experienceId && list.length > 0 ? { ...f, experienceId: String(list[0].id) } : f));
      }
      const ovData = await ovRes.json();
      if (ovData.success) setOverview(ovData.data);
      const lkData = await linkRes.json();
      if (lkData.success) setShareLinks(lkData.data || []);
      const hiData = await histRes.json();
      if (hiData.success) setHistoryRows(hiData.data || []);
    } catch (err) {
      console.error('[SurvyaStudio] Load error:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadExperiences();
  }, [loadExperiences]);

  // Load local preview snapshot for DRAFT / non-published experiences in Simulator
  useEffect(() => {
    let cancelled = false;
    async function loadDraftSimData() {
      if (studioTab !== 'simulator' || !simulatorExp?.id || simulatorExp.status === 'PUBLISHED') {
        setSimulatorPreview(null);
        return;
      }
      try {
        const res = await fetch(`/api/v1/inapp/experiences/${simulatorExp.id}`, { headers: getAuthHeaders(token) });
        const json = await res.json();
        if (cancelled || !json.success || !json.data) return;
        const raw = json.data;
        const parseJson = (val, fb) => {
          if (val && typeof val === 'object') return val;
          try { return JSON.parse(val || JSON.stringify(fb)); } catch { return fb; }
        };
        const normalizedScreens = (raw.screens || []).map((s, idx) => ({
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
        for (const s of (raw.screens || [])) {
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
        setSimulatorPreview({
          experience: {
            id: raw.id,
            slug: raw.slug,
            name: raw.name,
            domainType: raw.domain_type,
            entryScreenKey: raw.entry_screen_key || normalizedScreens[0]?.screenKey || 'welcome',
            theme: parseJson(raw.theme_json, {}),
            features: parseJson(raw.features_json, {})
          },
          screens: normalizedScreens,
          formFieldsByScreen: fieldsMap
        });
      } catch (_) {}
    }
    loadDraftSimData();
    return () => { cancelled = true; };
  }, [studioTab, simulatorExp?.id, simulatorExp?.status, token]);

  const handleSelectExperience = async (exp) => {
    try {
      const res = await fetch(`/api/v1/inapp/experiences/${exp.id}`, {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      setSelectedExperience(data.success ? data.data : exp);
    } catch (_) {
      setSelectedExperience(exp);
    }
  };

  const handleRefreshSelected = async () => {
    if (!selectedExperience) return;
    try {
      const res = await fetch(`/api/v1/inapp/experiences/${selectedExperience.id}`, {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success) setSelectedExperience(data.data);
      loadExperiences();
    } catch (_) {}
  };

  const handleSelectStarter = async (domainType) => {
    try {
      setStarterLoading(true);
      const res = await fetch('/api/v1/inapp/experiences/from-starter', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ domainType })
      });
      const data = await res.json();
      if (data.success) {
        setStarterModalOpen(false);
        showToast(`Created ${domainType} starter experience!`);
        await loadExperiences();
        if (data.data) setSelectedExperience(data.data);
      } else {
        uiToast(data.message || 'Failed to instantiate starter pack', 'error');
      }
    } catch (err) {
      uiToast(err.message || 'Error creating starter experience', 'error');
    } finally {
      setStarterLoading(false);
    }
  };

  const handleGenerateShareLink = async (e) => {
    e.preventDefault();
    if (!shareForm.experienceId) return;
    setGeneratingLink(true);
    try {
      const res = await fetch(`/api/v1/studio/experiences/${shareForm.experienceId}/share-link`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          phoneNumber: shareForm.phoneNumber,
          prefilledMessage: shareForm.prefilledMessage,
          initialReplyText: shareForm.initialReplyText
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast('WhatsApp Share Link & first reply generated!', 'success');
        await loadExperiences();
      } else {
        uiToast(data.message || 'Failed to generate share link', 'error');
      }
    } catch (err) {
      uiToast(err.message || 'Error creating link', 'error');
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleOpenQr = async (exp) => {
    try {
      const res = await fetch(`/api/v1/inapp/experiences/${exp.id}/qr`, {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success) {
        setQrData(data.data);
        setQrModalOpen(true);
      }
    } catch (_) {
      uiToast('Unable to generate QR Code', 'error');
    }
  };

  return (
    <div className="inapp-studio-page" style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto' }}>

      {selectedExperience ? (
        <ExperienceDetailEditor
          experience={selectedExperience}
          token={token}
          onBack={() => {
            setSelectedExperience(null);
            loadExperiences();
          }}
          onRefresh={handleRefreshSelected}
          onOpenQr={handleOpenQr}
          toast={showToast}
        />
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <PageHeader
              title="SARVYA Studio"
              subtitle="Build guided customer journeys, configure automated replies, and track goals."
            />
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button variant="secondary" onClick={() => setStarterModalOpen(true)}>
                <Layers size={15} /> Starter Templates
              </Button>
              <Button variant="primary" onClick={() => setGuidedWizardOpen(true)}>
                <Sparkles size={15} /> Guided Setup
              </Button>
            </div>
          </div>

          <div style={{ marginBottom: '18px' }}>
            <Tabs tabs={STUDIO_TABS} activeTab={studioTab} onChange={setStudioTab} />
          </div>

          {loading ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
              <Skeleton style={{ height: '160px', borderRadius: '12px' }} />
              <Skeleton style={{ height: '160px', borderRadius: '12px' }} />
              <Skeleton style={{ height: '160px', borderRadius: '12px' }} />
            </div>
          ) : studioTab === 'templates' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Tabs
                tabs={[
                  { id: 'templates', label: 'Industry Templates', icon: Sparkles },
                  { id: 'overview', label: 'Studio Overview Metrics', icon: LayoutDashboard }
                ]}
                activeTab={contentSubTab}
                onChange={setContentSubTab}
                ariaLabel="Content and Trust sub-navigation"
              />
              {contentSubTab === 'overview' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
                    <MetricTile label="Total Experiences" value={overview?.totalExperiences ?? experiences.length} />
                    <MetricTile label="Published Live" value={overview?.publishedExperiences ?? 0} />
                    <MetricTile label="WhatsApp Share Links" value={overview?.shareLinksCount ?? shareLinks.length} />
                    <MetricTile label="Link Clicks" value={overview?.totalLinkClicks ?? 0} />
                    <MetricTile label="Customer Sessions" value={overview?.totalSessions ?? 0} />
                    <MetricTile label="Registry Widgets" value={overview?.registeredComponentsCount ?? 29} />
                  </div>
                  <Card>
                    <CardBody style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 700 }}>Start a New Conversational Experience</h3>
                        <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>
                          Use Guided Setup for quick provisioning or the Custom Builder for multi-step journeys.
                        </p>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <Button variant="secondary" onClick={() => setContentSubTab('templates')}>
                          <Sparkles size={14} /> Explore Industry Library
                        </Button>
                        <Button variant="secondary" onClick={() => { setStudioTab('analytics'); setAnalyticsSubTab('share_links'); }}>
                          <Link2 size={14} /> Manage Share Links
                        </Button>
                        <Button variant="primary" onClick={() => setGuidedWizardOpen(true)}>
                          <Plus size={14} /> Start Guided Setup
                        </Button>
                      </div>
                    </CardBody>
                  </Card>
                </div>
              ) : (
                <IndustryTemplatesTab
                  token={token}
                  onInstalled={(exp) => {
                    loadExperiences();
                    if (exp) setSelectedExperience(exp);
                  }}
                  toast={showToast}
                />
              )}
            </div>
          ) : studioTab === 'experiences' ? (
            <ExperiencesListView
              experiences={experiences}
              token={token}
              loading={loading}
              onSelectExperience={handleSelectExperience}
              onOpenStarterModal={() => setStarterModalOpen(true)}
              onOpenNegotiationsModal={() => setNegModalOpen(true)}
              onOpenQr={handleOpenQr}
              onRefresh={loadExperiences}
              toast={showToast}
            />
          ) : studioTab === 'simulator' ? (
            <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '20px', alignItems: 'start' }}>
              <Card>
                <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>Select Experience to Test</div>
                  {experiences.map((exp) => (
                    <button
                      key={exp.id}
                      type="button"
                      onClick={() => setSimulatorExp(exp)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: simulatorExp?.id === exp.id ? '2px solid #2F5219' : '1px solid #E2E8F0',
                        background: simulatorExp?.id === exp.id ? '#F0FDF4' : '#FFFFFF',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: '13.5px', color: '#0F172A' }}>{exp.name}</div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>/{exp.slug} · {exp.status}</div>
                    </button>
                  ))}
                </CardBody>
              </Card>
              <div style={{ height: '640px', borderRadius: '20px', overflow: 'hidden', border: '1px solid #CBD5E1', position: 'relative', transform: 'translateZ(0)' }}>
                {simulatorExp ? (
                  simulatorExp.status === 'PUBLISHED' ? (
                    <PublicExperiencePage key={`sim-live-${simulatorExp.slug}`} slug={simulatorExp.slug} isPreview={true} demoMode />
                  ) : simulatorPreview?.experience ? (
                    <PublicExperiencePage
                      key={`sim-draft-${simulatorExp.id}`}
                      slug={simulatorExp.slug}
                      isPreview={true}
                      demoMode
                      previewExperience={simulatorPreview.experience}
                      previewScreens={simulatorPreview.screens}
                      previewFields={simulatorPreview.formFieldsByScreen}
                    />
                  ) : (
                    <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>Loading draft experience preview...</div>
                  )
                ) : (
                  <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>Create or select an experience to simulate.</div>
                )}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Tabs
                tabs={[
                  { id: 'analytics', label: 'Analytics & Governance', icon: BarChart3 },
                  { id: 'share_links', label: 'WhatsApp Share Links', icon: Link2 },
                  { id: 'email_goals', label: 'Email & Goals', icon: Mail },
                  { id: 'history', label: 'Execution History', icon: Activity }
                ]}
                activeTab={analyticsSubTab}
                onChange={setAnalyticsSubTab}
                ariaLabel="Share and Analytics sections"
              />

              {analyticsSubTab === 'share_links' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  <Card>
                    <CardBody>
                      <h3 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: 700 }}>
                        Generate WhatsApp Entry Link & Automated First Reply
                      </h3>
                      <form onSubmit={handleGenerateShareLink} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', alignItems: 'end' }}>
                        <div>
                          <label style={labelCss}>Target Experience</label>
                          <select
                            value={shareForm.experienceId}
                            onChange={(e) => setShareForm({ ...shareForm, experienceId: e.target.value })}
                            style={inputCss}
                          >
                            {experiences.map((exp) => (
                              <option key={exp.id} value={exp.id}>{exp.name} ({exp.status})</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label style={labelCss}>WhatsApp Number (optional if WABA verified)</label>
                          <input
                            type="text"
                            placeholder="919820012345"
                            value={shareForm.phoneNumber}
                            onChange={(e) => setShareForm({ ...shareForm, phoneNumber: e.target.value })}
                            style={inputCss}
                          />
                        </div>
                        <div>
                          <label style={labelCss}>Pre-filled WhatsApp Message</label>
                          <input
                            type="text"
                            placeholder="Hi, I want to book / enquire"
                            value={shareForm.prefilledMessage}
                            onChange={(e) => setShareForm({ ...shareForm, prefilledMessage: e.target.value })}
                            style={inputCss}
                          />
                        </div>
                        <div>
                          <label style={labelCss}>First Automated Reply Copy</label>
                          <input
                            type="text"
                            placeholder="Tap below to open our interactive chat:"
                            value={shareForm.initialReplyText}
                            onChange={(e) => setShareForm({ ...shareForm, initialReplyText: e.target.value })}
                            style={inputCss}
                          />
                        </div>
                        <Button type="submit" variant="primary" disabled={generatingLink}>
                          <MessageCircle size={14} />
                          {generatingLink ? 'Saving...' : 'Generate WA Link'}
                        </Button>
                      </form>
                    </CardBody>
                  </Card>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '14px' }}>
                    {shareLinks.map((lnk) => (
                      <Card key={lnk.id}>
                        <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '14px' }}>{lnk.title}</strong>
                            <Badge variant="success">{lnk.clicks_count || 0} clicks</Badge>
                          </div>
                          <div style={{ fontSize: '12px', color: '#475569' }}>
                            WA Number: <code>{lnk.phone_number}</code> · Slug: <code>/c/{lnk.slug}</code>
                          </div>
                          <div style={{ fontSize: '12px', background: '#F8FAFC', padding: '8px', borderRadius: '8px', wordBreak: 'break-all' }}>
                            {lnk.waMeUrl}
                          </div>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                navigator.clipboard.writeText(lnk.waMeUrl);
                                showToast('wa.me link copied', 'success');
                              }}
                            >
                              <Copy size={13} /> Copy wa.me
                            </Button>
                            {lnk.directChatUrl && (
                              <Button variant="secondary" onClick={() => window.open(lnk.directChatUrl, '_blank', 'noopener,noreferrer')}>
                                <ExternalLink size={13} /> Open Chat
                              </Button>
                            )}
                          </div>
                        </CardBody>
                      </Card>
                    ))}
                  </div>
                </div>
              ) : analyticsSubTab === 'email_goals' ? (
                <EmailGoalsTab token={token} toast={showToast} />
              ) : analyticsSubTab === 'analytics' ? (
                <AnalyticsGovernanceTab
                  token={token}
                  experiences={experiences}
                  onRefreshExperiences={loadExperiences}
                  toast={showToast}
                />
              ) : (
                <Card>
                  <CardBody style={{ padding: 0 }}>
                    <div style={{ padding: '14px 16px 0', fontSize: '15px', fontWeight: 700 }}>Recent Customer Executions</div>
                    <DataTable
                      density="compact"
                      data={historyRows}
                      columns={[
                        { key: 'experience_name', header: 'Experience', render: (v) => <strong>{v}</strong> },
                        { key: 'visitor_name', header: 'Customer', render: (v, row) => v || row.visitor_phone || 'Anonymous' },
                        { key: 'current_screen_key', header: 'Step', render: (v) => <code>{v}</code> },
                        { key: 'channel_owner', header: 'Owner', render: (v) => <Badge variant="info">{v}</Badge> },
                        {
                          key: 'goal_status',
                          header: 'Goal',
                          render: (v, row) => (
                            <span>
                              <Badge variant={v === 'COMPLETED' ? 'success' : 'warning'}>{v}</Badge>
                              {' '}
                              <small style={{ color: '#64748B' }}>{row.demo_mode ? 'Demo' : 'Live'}</small>
                            </span>
                          )
                        }
                      ]}
                      emptyTitle="No sessions recorded yet."
                    />
                  </CardBody>
                </Card>
              )}
            </div>
          )}
        </>
      )}

      <GuidedStudioWizard
        isOpen={guidedWizardOpen}
        onClose={() => setGuidedWizardOpen(false)}
        token={token}
        onCreated={(resData) => {
          loadExperiences();
          if (resData?.experience) setSelectedExperience(resData.experience);
        }}
        toast={showToast}
      />

      <NegotiationsAndCallsModal
        isOpen={negModalOpen}
        token={token}
        onClose={() => setNegModalOpen(false)}
        toast={showToast}
      />

      <StarterPackModal
        isOpen={starterModalOpen}
        onClose={() => setStarterModalOpen(false)}
        onSelectStarter={handleSelectStarter}
        loading={starterLoading}
      />

      <QrCodeModal
        isOpen={qrModalOpen}
        onClose={() => {
          setQrModalOpen(false);
          setQrData(null);
        }}
        qrData={qrData}
      />
    </div>
  );
}

function MetricTile({ label, value }) {
  return (
    <Card>
      <CardBody style={{ padding: '14px 16px' }}>
        <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>{value}</div>
      </CardBody>
    </Card>
  );
}

const labelCss = { display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' };
const inputCss = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px' };
