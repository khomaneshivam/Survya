import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { getAuthHeaders } from '../utils/apiAuth';
import {
  PageHeader,
  Card,
  CardHeader,
  CardBody,
  Button,
  Badge,
  Modal,
  DataTable,
  uiConfirm
} from '../components/ui';
import { useAppStore } from '../state/useAppStore';
import {
  Plus,
  Trash2,
  Eye,
  Code2,
  Link2,
  Copy,
  Check,
  Monitor,
  Smartphone,
  ArrowUp,
  ArrowDown,
  FileSpreadsheet,
  ExternalLink
} from 'lucide-react';

const FIELD_LIBRARY = [
  { type: 'text', label: 'Short Text', defaultLabel: 'Full Name' },
  { type: 'phone', label: 'WhatsApp Phone', defaultLabel: 'WhatsApp Phone Number' },
  { type: 'email', label: 'Email', defaultLabel: 'Email Address' },
  { type: 'number', label: 'Number', defaultLabel: 'Guest Count / Quantity' },
  { type: 'date', label: 'Date', defaultLabel: 'Preferred Date' },
  { type: 'date_range', label: 'Date Range', defaultLabel: 'Stay Check-In & Check-Out' },
  { type: 'select', label: 'Dropdown Select', defaultLabel: 'Room / Product Category' },
  { type: 'multi_select', label: 'Multi-Select Chips', defaultLabel: 'Interests' },
  { type: 'checkbox', label: 'Checkbox', defaultLabel: 'Include Breakfast / Add-on' },
  { type: 'textarea', label: 'Long Text', defaultLabel: 'Special Requests / Notes' },
  { type: 'consent_checkbox', label: 'WhatsApp Consent', defaultLabel: 'WhatsApp Opt-in' }
];

function isPreviewFieldVisible(field, answers) {
  const rule = field?.visibleWhen;
  if (!rule || !rule.fieldKey) return true;
  const val = answers[rule.fieldKey];
  if (rule.operator === 'truthy') return Boolean(val && String(val).trim() !== '' && val !== 'false');
  if (rule.operator === 'not_equals') return String(val ?? '') !== String(rule.value ?? '');
  if (rule.operator === 'contains') return String(val ?? '').toLowerCase().includes(String(rule.value ?? '').toLowerCase());
  return String(val ?? '') === String(rule.value ?? '');
}

export default function FormsPage() {
  const { token } = useAuth();
  const [forms, setForms] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [experiences, setExperiences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSubView, setActiveSubView] = useState('builder'); // 'builder' | 'submissions' | 'cta'
  const [selectedFormId, setSelectedFormId] = useState(null);
  const [previewDevice, setPreviewDevice] = useState('desktop'); // 'desktop' | 'mobile'
  const [previewAnswers, setPreviewAnswers] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const [draft, setDraft] = useState({
    name: 'Resort & Lead Capture Form',
    slug: '',
    description: 'Share your details and receive instant options on WhatsApp.',
    status: 'PUBLISHED',
    theme: { primaryColor: '#0f766e' },
    settings: { submitLabel: 'Submit Enquiry', successMessage: 'Thank you! We received your enquiry.' },
    fields: [
      { id: 'f1', key: 'full_name', type: 'text', label: 'Full Name', required: true, placeholder: 'Enter your name' },
      { id: 'f2', key: 'phone', type: 'phone', label: 'WhatsApp Phone Number', required: true, placeholder: '+91 9876543210' },
      { id: 'f3', key: 'email', type: 'email', label: 'Email Address', required: false, placeholder: 'you@example.com' },
      { id: 'f4', key: 'enquiry_type', type: 'select', label: 'Booking Type', required: false, options: ['Family Stay', 'Group / Corporate', 'Event'] },
      { id: 'f5', key: 'group_size', type: 'number', label: 'Group Headcount', required: false, visibleWhen: { fieldKey: 'enquiry_type', operator: 'equals', value: 'Group / Corporate' } },
      { id: 'f6', key: 'whatsapp_consent', type: 'consent_checkbox', label: 'WhatsApp Opt-in', consentText: 'I agree to receive stay quotes & updates on WhatsApp.', required: true, channel: 'WHATSAPP' }
    ]
  });

  // Embed modal
  const [embedModalOpen, setEmbedModalOpen] = useState(false);

  // CTA Campaign Link Builder state
  const [ctaForm, setCtaForm] = useState({
    targetType: 'FORM', // 'FORM' | 'EXPERIENCE'
    targetSlug: '',
    utm_source: 'instagram',
    utm_medium: 'social_bio',
    utm_campaign: 'monsoon_2026',
    cta_label: 'book_now_hero'
  });

  const loadFormsData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const headers = getAuthHeaders(token);
      const [formsRes, subRes, expRes] = await Promise.all([
        fetch('/api/v1/forms', { headers }),
        fetch('/api/v1/forms/submissions', { headers }),
        fetch('/api/v1/inapp/experiences', { headers }).catch(() => ({ json: () => ({ success: false }) }))
      ]);
      const fJson = await formsRes.json();
      const sJson = await subRes.json();
      const eJson = await expRes.json();
      if (fJson.success && Array.isArray(fJson.data)) {
        setForms(fJson.data);
        if (fJson.data.length > 0 && !selectedFormId) {
          selectFormForEdit(fJson.data[0]);
        }
      }
      if (sJson.success) setSubmissions(Array.isArray(sJson.data) ? sJson.data : []);
      if (eJson.success && Array.isArray(eJson.data)) setExperiences(eJson.data);
    } catch (e) {
      console.warn('[FormsPage] load error:', e);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadFormsData();
  }, [loadFormsData]);

  function selectFormForEdit(form) {
    setSelectedFormId(form.id);
    setDraft({
      id: form.id,
      name: form.name,
      slug: form.slug,
      description: form.description || '',
      status: form.status || 'PUBLISHED',
      theme: form.theme || { primaryColor: '#0f766e' },
      settings: form.settings || { submitLabel: 'Submit', successMessage: 'Thank you!' },
      fields: Array.isArray(form.fields) ? form.fields : [],
      hostedUrl: form.hostedUrl,
      hostedPath: form.hostedPath,
      iframeSnippet: form.iframeSnippet,
      scriptSnippet: form.scriptSnippet
    });
  }

  function startNewForm() {
    setSelectedFormId(null);
    setDraft({
      name: 'New Lead Form',
      slug: '',
      description: 'Complete this form to receive instant details.',
      status: 'PUBLISHED',
      theme: { primaryColor: '#0f766e' },
      settings: { submitLabel: 'Submit', successMessage: 'Thank you! We received your details.' },
      fields: [
        { id: `f_${Date.now()}_1`, key: 'full_name', type: 'text', label: 'Full Name', required: true, placeholder: 'Your name' },
        { id: `f_${Date.now()}_2`, key: 'phone', type: 'phone', label: 'WhatsApp Phone Number', required: true, placeholder: '+91 9876543210' },
        { id: `f_${Date.now()}_3`, key: 'whatsapp_consent', type: 'consent_checkbox', label: 'WhatsApp Opt-in', consentText: 'I agree to receive WhatsApp updates.', required: true, channel: 'WHATSAPP' }
      ]
    });
  }

  function addFieldFromLibrary(item) {
    const idx = draft.fields.length + 1;
    const keyBase = item.type === 'phone' ? 'phone' : item.type === 'email' ? 'email' : item.type === 'consent_checkbox' ? 'whatsapp_consent' : `${item.type}_${idx}`;
    setDraft((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          id: `fld_${Date.now()}_${idx}`,
          key: keyBase,
          type: item.type,
          label: item.defaultLabel,
          placeholder: '',
          required: item.type === 'phone' || item.type === 'consent_checkbox',
          options: item.type === 'select' || item.type === 'multi_select' ? ['Option A', 'Option B'] : [],
          channel: item.type === 'consent_checkbox' ? 'WHATSAPP' : undefined,
          consentText: item.type === 'consent_checkbox' ? 'I agree to receive WhatsApp messages.' : undefined
        }
      ]
    }));
  }

  function updateField(index, patch) {
    setDraft((prev) => {
      const next = [...prev.fields];
      next[index] = { ...next[index], ...patch };
      return { ...prev, fields: next };
    });
  }

  function moveField(index, delta) {
    setDraft((prev) => {
      const next = [...prev.fields];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, fields: next };
    });
  }

  function removeField(index) {
    setDraft((prev) => ({
      ...prev,
      fields: prev.fields.filter((_, i) => i !== index)
    }));
  }

  async function saveForm() {
    setSaving(true);
    setNotice(null);
    try {
      const isEdit = Boolean(selectedFormId);
      const url = isEdit ? `/api/v1/forms/${selectedFormId}` : '/api/v1/forms';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(draft)
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to save form.');
      setNotice({ type: 'success', text: isEdit ? 'Form updated cleanly!' : 'Form created and published!' });
      selectFormForEdit(json.data);
      loadFormsData();
    } catch (e) {
      setNotice({ type: 'error', text: e.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteForm(id) {
    const confirmed = await uiConfirm({
      title: 'Delete Form?',
      message: 'Are you sure you want to delete this form?',
      confirmLabel: 'Delete Form',
      tone: 'error'
    });
    if (!confirmed) return;
    const res = await fetch(`/api/v1/forms/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(token)
    });
    if (res.ok) {
      if (selectedFormId === id) startNewForm();
      loadFormsData();
    }
  }

  function copyText(key, text) {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  }

  const activeFormObj = forms.find((f) => f.id === selectedFormId) || draft;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const ctaTargetPath = ctaForm.targetType === 'EXPERIENCE'
    ? `/x/${ctaForm.targetSlug || experiences[0]?.slug || ''}`
    : (activeFormObj?.hostedPath || `/f/${forms[0]?.tenant_slug || 'workspace'}/${ctaForm.targetSlug || activeFormObj?.slug || 'enquiry'}`);
  const ctaParams = new URLSearchParams();
  if (ctaForm.utm_source) ctaParams.set('utm_source', ctaForm.utm_source);
  if (ctaForm.utm_medium) ctaParams.set('utm_medium', ctaForm.utm_medium);
  if (ctaForm.utm_campaign) ctaParams.set('utm_campaign', ctaForm.utm_campaign);
  if (ctaForm.cta_label) ctaParams.set('cta_id', ctaForm.cta_label);
  const generatedCtaUrl = `${origin}${ctaTargetPath}?${ctaParams.toString()}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <PageHeader
        title="Visual Form Builder & Lead Attribution"
        subtitle="Build hosted /f/:tenant/:slug forms, embed on your website, generate tracked CTA campaign links, and trigger workflows on submission."
        actions={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={activeSubView === 'builder' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveSubView('builder')}>
              Builder & Preview
            </Button>
            <Button variant={activeSubView === 'submissions' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveSubView('submissions')}>
              Submissions ({submissions.length})
            </Button>
            <Button variant={activeSubView === 'cta' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveSubView('cta')}>
              <Link2 size={14} /> CTA Link Builder
            </Button>
          </div>
        }
      />

      {notice && (
        <div style={{
          padding: '10px 14px',
          borderRadius: '8px',
          background: notice.type === 'success' ? '#ECFDF5' : '#FEF2F2',
          border: `1px solid ${notice.type === 'success' ? '#A7F3D0' : '#FECACA'}`,
          color: notice.type === 'success' ? '#065F46' : '#991B1B',
          fontSize: '13px',
          fontWeight: 600
        }}>
          {notice.text}
        </div>
      )}

      {activeSubView === 'builder' && (
        <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr 380px', gap: '16px', alignItems: 'start' }}>
          {/* Left: Forms + Field Library */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Card>
              <CardHeader
                title="Saved Forms"
                actions={<Button size="sm" variant="secondary" onClick={startNewForm}><Plus size={13} /> New</Button>}
              />
              <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px' }}>
                {loading && forms.length === 0 && <div style={{ fontSize: '12px', color: '#6B7280' }}>Loading forms...</div>}
                {forms.map((f) => (
                  <div
                    key={f.id}
                    onClick={() => selectFormForEdit(f)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: `1px solid ${selectedFormId === f.id ? '#2F5219' : '#E5E7EB'}`,
                      background: selectedFormId === f.id ? '#EDF4E6' : '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</div>
                      <div style={{ fontSize: '11px', color: '#6B7280' }}>/f/.../{f.slug} · {f.submission_count} leads</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleDeleteForm(f.id); }}
                      style={{ background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer', padding: '2px' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Field Library" />
              <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px' }}>
                {FIELD_LIBRARY.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => addFieldFromLibrary(item)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '7px 10px',
                      borderRadius: '7px',
                      border: '1px solid #E5E7EB',
                      background: '#FAFAFB',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <span>{item.label}</span>
                    <Plus size={13} color="#2F5219" />
                  </button>
                ))}
              </CardBody>
            </Card>
          </div>

          {/* Center: Form Config & Field Rules */}
          <Card>
            <CardHeader
              title={selectedFormId ? `Editing: ${draft.name}` : 'Create New Form'}
              actions={
                <div style={{ display: 'flex', gap: '8px' }}>
                  {selectedFormId && (
                    <Button size="sm" variant="secondary" onClick={() => setEmbedModalOpen(true)}>
                      <Code2 size={13} /> Embed & Share
                    </Button>
                  )}
                  <Button size="sm" variant="primary" onClick={saveForm} disabled={saving}>
                    {saving ? 'Saving...' : (selectedFormId ? 'Save & Publish' : 'Create Form')}
                  </Button>
                </div>
              }
            />
            <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Form Title</label>
                  <input className="sarvya-input" style={{ width: '100%' }} value={draft.name} onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>URL Slug</label>
                  <input className="sarvya-input" style={{ width: '100%' }} placeholder="auto-from-title" value={draft.slug} onChange={(e) => setDraft((p) => ({ ...p, slug: e.target.value }))} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Status</label>
                  <select className="sarvya-input" style={{ width: '100%' }} value={draft.status} onChange={(e) => setDraft((p) => ({ ...p, status: e.target.value }))}>
                    <option value="PUBLISHED">PUBLISHED</option>
                    <option value="DRAFT">DRAFT</option>
                    <option value="PAUSED">PAUSED</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Description</label>
                <input className="sarvya-input" style={{ width: '100%' }} value={draft.description} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} />
              </div>

              <div style={{ fontWeight: 800, fontSize: '13px', marginTop: '4px' }}>Form Fields & Conditional Visibility</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {draft.fields.map((fld, idx) => (
                  <div key={fld.id || idx} style={{ padding: '12px', borderRadius: '10px', border: '1px solid #E5E7EB', background: '#FAFAFB', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Badge tone="blue">{fld.type}</Badge>
                        <span style={{ fontSize: '12px', fontWeight: 700 }}>{fld.label}</span>
                        <span className="font-mono" style={{ fontSize: '11px', color: '#6B7280' }}>({fld.key})</span>
                      </div>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button type="button" onClick={() => moveField(idx, -1)} style={{ border: '1px solid #D1D5DB', background: '#fff', borderRadius: '5px', padding: '3px', cursor: 'pointer' }}><ArrowUp size={12} /></button>
                        <button type="button" onClick={() => moveField(idx, 1)} style={{ border: '1px solid #D1D5DB', background: '#fff', borderRadius: '5px', padding: '3px', cursor: 'pointer' }}><ArrowDown size={12} /></button>
                        <button type="button" onClick={() => removeField(idx)} style={{ border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', borderRadius: '5px', padding: '3px', cursor: 'pointer' }}><Trash2 size={12} /></button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px', gap: '8px' }}>
                      <input className="sarvya-input" placeholder="Label" value={fld.label} onChange={(e) => updateField(idx, { label: e.target.value })} />
                      <input className="sarvya-input" placeholder="Field Key" value={fld.key} onChange={(e) => updateField(idx, { key: e.target.value })} />
                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 600 }}>
                        <input type="checkbox" checked={Boolean(fld.required)} onChange={(e) => updateField(idx, { required: e.target.checked })} />
                        Required
                      </label>
                    </div>

                    {(fld.type === 'select' || fld.type === 'multi_select') && (
                      <input
                        className="sarvya-input"
                        placeholder="Comma-separated options (e.g. Room Only, Breakfast Included)"
                        value={(fld.options || []).join(', ')}
                        onChange={(e) => updateField(idx, { options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                      />
                    )}

                    {/* Conditional Visibility Rule */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '11.5px', color: '#4B5563' }}>
                      <span style={{ fontWeight: 600 }}>Show only if:</span>
                      <select
                        className="sarvya-input"
                        style={{ padding: '4px 6px', fontSize: '11.5px' }}
                        value={fld.visibleWhen?.fieldKey || ''}
                        onChange={(e) => updateField(idx, {
                          visibleWhen: e.target.value
                            ? { fieldKey: e.target.value, operator: fld.visibleWhen?.operator || 'equals', value: fld.visibleWhen?.value || '' }
                            : null
                        })}
                      >
                        <option value="">Always Visible</option>
                        {draft.fields.filter((_, i) => i !== idx).map((other) => (
                          <option key={other.key} value={other.key}>{other.label} ({other.key})</option>
                        ))}
                      </select>
                      {fld.visibleWhen?.fieldKey && (
                        <>
                          <select
                            className="sarvya-input"
                            style={{ padding: '4px 6px', fontSize: '11.5px' }}
                            value={fld.visibleWhen.operator || 'equals'}
                            onChange={(e) => updateField(idx, { visibleWhen: { ...fld.visibleWhen, operator: e.target.value } })}
                          >
                            <option value="equals">equals</option>
                            <option value="not_equals">not equals</option>
                            <option value="contains">contains</option>
                            <option value="truthy">is checked/non-empty</option>
                          </select>
                          {fld.visibleWhen.operator !== 'truthy' && (
                            <input
                              className="sarvya-input"
                              style={{ padding: '4px 8px', fontSize: '11.5px', width: '130px' }}
                              placeholder="Target value"
                              value={fld.visibleWhen.value || ''}
                              onChange={(e) => updateField(idx, { visibleWhen: { ...fld.visibleWhen, value: e.target.value } })}
                            />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>

          {/* Right: Desktop + Mobile Responsive Live Preview */}
          <Card>
            <CardHeader
              title="Live Preview"
              actions={
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #D1D5DB', background: previewDevice === 'desktop' ? '#1E293B' : '#fff', color: previewDevice === 'desktop' ? '#fff' : '#334155', cursor: 'pointer' }}
                  >
                    <Monitor size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #D1D5DB', background: previewDevice === 'mobile' ? '#1E293B' : '#fff', color: previewDevice === 'mobile' ? '#fff' : '#334155', cursor: 'pointer' }}
                  >
                    <Smartphone size={13} />
                  </button>
                </div>
              }
            />
            <CardBody style={{ display: 'flex', justifyContent: 'center', background: '#F1F5F9', padding: '14px' }}>
              <div style={{
                width: previewDevice === 'mobile' ? '320px' : '100%',
                background: '#FFFFFF',
                borderRadius: '14px',
                border: previewDevice === 'mobile' ? '4px solid #1E293B' : '1px solid #E2E8F0',
                overflow: 'hidden',
                boxShadow: '0 6px 20px rgba(0,0,0,0.06)'
              }}>
                <div style={{ background: draft.theme?.primaryColor || '#0f766e', color: '#FFFFFF', padding: '14px 16px' }}>
                  <div style={{ fontWeight: 800, fontSize: '15px' }}>{draft.name || 'Untitled Form'}</div>
                  {draft.description && <div style={{ fontSize: '11.5px', opacity: 0.9, marginTop: '3px' }}>{draft.description}</div>}
                </div>
                <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {draft.fields.filter((f) => isPreviewFieldVisible(f, previewAnswers)).map((f) => (
                    <div key={f.id || f.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {f.type !== 'checkbox' && f.type !== 'consent_checkbox' && (
                        <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#1E293B' }}>
                          {f.label} {f.required && <span style={{ color: '#DC2626' }}>*</span>}
                        </label>
                      )}
                      {f.type === 'select' ? (
                        <select
                          value={previewAnswers[f.key] || ''}
                          onChange={(e) => setPreviewAnswers((p) => ({ ...p, [f.key]: e.target.value }))}
                          style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }}
                        >
                          <option value="">Select...</option>
                          {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (f.type === 'checkbox' || f.type === 'consent_checkbox') ? (
                        <label style={{ display: 'flex', gap: '8px', fontSize: '11.5px', alignItems: 'center' }}>
                          <input type="checkbox" checked={Boolean(previewAnswers[f.key])} onChange={(e) => setPreviewAnswers((p) => ({ ...p, [f.key]: e.target.checked }))} />
                          <span>{f.consentText || f.label}</span>
                        </label>
                      ) : (
                        <input
                          type="text"
                          placeholder={f.placeholder || f.label}
                          value={previewAnswers[f.key] || ''}
                          onChange={(e) => setPreviewAnswers((p) => ({ ...p, [f.key]: e.target.value }))}
                          style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }}
                        />
                      )}
                    </div>
                  ))}
                  <div style={{ marginTop: '4px', textAlign: 'center', padding: '9px', borderRadius: '8px', background: draft.theme?.primaryColor || '#0f766e', color: '#fff', fontWeight: 700, fontSize: '12.5px' }}>
                    {draft.settings?.submitLabel || 'Submit'}
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      )}

      {activeSubView === 'submissions' && (
        <Card>
          <CardHeader title="Recent Form Submissions & Attribution" />
          <CardBody style={{ padding: 0 }}>
            <DataTable
              density="compact"
              data={submissions}
              onRowClick={(s) => {
                if (s.contact_id || s.contact_phone) {
                  useAppStore.getState().openDrawer({
                    type: 'contact',
                    entityId: s.contact_id || null,
                    payload: { phone: s.contact_phone }
                  });
                }
              }}
              columns={[
                { key: 'form_name', header: 'Form', render: (v, s) => <strong>{v || `#${s.form_id}`}</strong> },
                {
                  key: 'contact_name',
                  header: 'Contact',
                  render: (v, s) => (
                    <div>
                      <div>{v || 'Visitor'}</div>
                      <div className="font-mono" style={{ fontSize: '11.5px', color: '#6B7280' }}>{s.contact_phone || s.contact_email || '—'}</div>
                    </div>
                  )
                },
                {
                  key: 'answers',
                  header: 'Answers',
                  render: (v) => (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {Object.entries(v || {}).map(([k, val]) => {
                        const label = String(k).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                        const formatted = Array.isArray(val)
                          ? val.join(', ')
                          : (typeof val === 'boolean' ? (val ? 'Yes' : 'No') : (val && typeof val === 'object' ? Object.values(val).join(' — ') : String(val ?? '—')));
                        return (
                          <span key={k} style={{ fontSize: '11.5px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '6px', padding: '2px 7px', color: '#334155' }}>
                            <strong>{label}:</strong> {formatted}
                          </span>
                        );
                      })}
                    </div>
                  )
                },
                {
                  key: 'utm_source',
                  header: 'Source',
                  render: (v, s) => (v ? <Badge tone="green">{v}{s.utm_campaign ? ` / ${s.utm_campaign}` : ''}</Badge> : 'Direct')
                },
                {
                  key: 'created_at',
                  header: 'Submitted',
                  render: (v) => <span style={{ fontSize: '12px', color: '#6B7280' }}>{v ? new Date(v).toLocaleString('en-IN') : '—'}</span>
                }
              ]}
              emptyTitle="No form submissions yet."
            />
          </CardBody>
        </Card>
      )}

      {activeSubView === 'cta' && (
        <Card>
          <CardHeader title="CTA & Campaign Link Builder (UTM + Referrer Tracking)" />
          <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Destination Type</label>
                <select className="sarvya-input" style={{ width: '100%' }} value={ctaForm.targetType} onChange={(e) => setCtaForm((p) => ({ ...p, targetType: e.target.value, targetSlug: '' }))}>
                  <option value="FORM">Hosted Form (/f/:tenant/:slug)</option>
                  <option value="EXPERIENCE">SARVYA Experience (/x/:slug)</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Target Slug</label>
                {ctaForm.targetType === 'FORM' ? (
                  <select className="sarvya-input" style={{ width: '100%' }} value={ctaForm.targetSlug || activeFormObj?.slug || ''} onChange={(e) => setCtaForm((p) => ({ ...p, targetSlug: e.target.value }))}>
                    {forms.map((f) => <option key={f.id} value={f.slug}>{f.name} (/f/{f.tenant_slug}/{f.slug})</option>)}
                  </select>
                ) : (
                  <select className="sarvya-input" style={{ width: '100%' }} value={ctaForm.targetSlug || experiences[0]?.slug || ''} onChange={(e) => setCtaForm((p) => ({ ...p, targetSlug: e.target.value }))}>
                    {experiences.map((ex) => <option key={ex.id} value={ex.slug}>{ex.name} (/x/{ex.slug})</option>)}
                  </select>
                )}
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>utm_source</label>
                <input className="sarvya-input" style={{ width: '100%' }} value={ctaForm.utm_source} onChange={(e) => setCtaForm((p) => ({ ...p, utm_source: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>utm_medium</label>
                <input className="sarvya-input" style={{ width: '100%' }} value={ctaForm.utm_medium} onChange={(e) => setCtaForm((p) => ({ ...p, utm_medium: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>utm_campaign</label>
                <input className="sarvya-input" style={{ width: '100%' }} value={ctaForm.utm_campaign} onChange={(e) => setCtaForm((p) => ({ ...p, utm_campaign: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>CTA Label / ID</label>
                <input className="sarvya-input" style={{ width: '100%' }} value={ctaForm.cta_label} onChange={(e) => setCtaForm((p) => ({ ...p, cta_label: e.target.value }))} />
              </div>
            </div>

            <div style={{ padding: '12px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #CBD5E1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <code style={{ fontSize: '12.5px', wordBreak: 'break-all', color: '#0F172A' }}>{generatedCtaUrl}</code>
              <Button size="sm" variant="primary" onClick={() => copyText('cta', generatedCtaUrl)}>
                {copiedKey === 'cta' ? <Check size={13} /> : <Copy size={13} />} Copy URL
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      <Modal isOpen={embedModalOpen} onClose={() => setEmbedModalOpen(false)} title="Hosted URL & Website Embed Snippets">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '4px' }}>Hosted Form URL</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input className="sarvya-input" readOnly style={{ flex: 1 }} value={activeFormObj?.hostedUrl || ''} />
              <Button size="sm" variant="secondary" onClick={() => copyText('url', activeFormObj?.hostedUrl || '')}>
                {copiedKey === 'url' ? <Check size={13} /> : <Copy size={13} />} Copy
              </Button>
              {activeFormObj?.hostedPath && (
                <a href={activeFormObj.hostedPath} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '6px 10px', borderRadius: '7px', background: '#2F5219', color: '#fff', fontSize: '12px', fontWeight: 600, textDecoration: 'none' }}>
                  <ExternalLink size={12} /> Open
                </a>
              )}
            </div>
          </div>

          <div>
            <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '4px' }}>Responsive iframe Embed</div>
            <textarea className="sarvya-input font-mono" readOnly rows={3} style={{ width: '100%', fontSize: '11.5px' }} value={activeFormObj?.iframeSnippet || ''} />
            <Button size="sm" variant="secondary" style={{ marginTop: '6px' }} onClick={() => copyText('iframe', activeFormObj?.iframeSnippet || '')}>
              {copiedKey === 'iframe' ? <Check size={13} /> : <Copy size={13} />} Copy iframe
            </Button>
          </div>

          <div>
            <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '4px' }}>Auto-UTM Forwarding Script Embed</div>
            <textarea className="sarvya-input font-mono" readOnly rows={4} style={{ width: '100%', fontSize: '11.5px' }} value={activeFormObj?.scriptSnippet || ''} />
            <Button size="sm" variant="secondary" style={{ marginTop: '6px' }} onClick={() => copyText('script', activeFormObj?.scriptSnippet || '')}>
              {copiedKey === 'script' ? <Check size={13} /> : <Copy size={13} />} Copy script
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
