import React, { useState, useEffect, useCallback } from 'react';
import { getAuthHeaders } from '../../utils/apiAuth';
import { uiToast } from '../ui';
import {
  MapPin,
  Copy,
  Check,
  AlertTriangle,
  ExternalLink,
  Star,
  CheckSquare,
  Square,
  Save,
  RefreshCw
} from 'lucide-react';

export default function GbpGrowthKitCard({ token, experienceId = null, gbpMetrics = null, onSaved }) {
  const [kit, setKit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [customPhone, setCustomPhone] = useState('');
  const [reviewUrl, setReviewUrl] = useState('');
  const [boosterEnabled, setBoosterEnabled] = useState(false);
  const [delayHours, setDelayHours] = useState('24');
  const [errorMsg, setErrorMsg] = useState('');

  const loadKit = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = experienceId ? `?experienceId=${encodeURIComponent(experienceId)}` : '';
      const res = await fetch(`/api/v1/studio/gbp-kit${qs}`, {
        headers: getAuthHeaders(token)
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const d = json.data;
        setKit(d);
        setCustomPhone(d.whatsapp?.source === 'CUSTOM_GBP' ? (d.whatsapp?.rawPhone || '') : (d.whatsapp?.digitsOnly || ''));
        setReviewUrl(d.reviewBooster?.google_review_url || '');
        setBoosterEnabled(Boolean(d.reviewBooster?.review_booster_enabled));
        setDelayHours(String(d.reviewBooster?.review_delay_hours || 24));
      } else {
        setErrorMsg(json?.message || 'Unable to load GBP Kit');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load GBP Kit');
    } finally {
      setLoading(false);
    }
  }, [token, experienceId]);

  useEffect(() => {
    loadKit();
  }, [loadKit]);

  const handleCopy = (key, value) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    uiToast('Copied GBP link', 'success');
    setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1800);
  };

  const handleToggleChecklist = async (stepKey) => {
    if (!kit) return;
    const nextChecklist = {
      ...kit.checklist,
      [stepKey]: !kit.checklist?.[stepKey]
    };
    setKit((prev) => (prev ? { ...prev, checklist: nextChecklist } : prev));
    try {
      const res = await fetch('/api/v1/studio/gbp-kit', {
        method: 'PUT',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          experienceId: kit.selectedExperience?.id || experienceId || undefined,
          checklist: nextChecklist
        })
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setKit(json.data);
      }
    } catch (_) {}
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (customPhone.trim()) {
      if (/[+\s-]/.test(customPhone) || !/^\d{11,15}$/.test(customPhone.trim())) {
        setErrorMsg("WhatsApp number must include country code cleanly as 11-15 digits with no '+' or spaces (e.g., 919307382030).");
        return;
      }
    }
    setSaving(true);
    try {
      const res = await fetch('/api/v1/studio/gbp-kit', {
        method: 'PUT',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          experienceId: kit?.selectedExperience?.id || experienceId || undefined,
          customWhatsappPhone: customPhone.trim(),
          google_review_url: reviewUrl.trim(),
          review_booster_enabled: boosterEnabled,
          review_delay_hours: Number(delayHours || 24),
          checklist: {
            ...(kit?.checklist || {}),
            ...(reviewUrl.trim() ? { step_review_link: true } : {})
          }
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Unable to save GBP Growth Kit');
      }
      setKit(json.data);
      uiToast('Google Business Profile settings saved', 'success');
      onSaved?.(json.data);
    } catch (err) {
      setErrorMsg(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const links = kit?.links || {};
  const checklist = kit?.checklist || {};
  const completedCount = Object.values(checklist).filter(Boolean).length;

  const steps = [
    { key: 'step_whatsapp_chat', label: '1. Paste WhatsApp in GBP Chat' },
    { key: 'step_booking_action', label: '2. Paste Action Link in Bookings/Order' },
    { key: 'step_website', label: '3. Paste Website Link' },
    { key: 'step_review_link', label: '4. Add Google Review Link below' }
  ];

  const cardStyle = {
    background: '#FFFFFF',
    border: '1px solid #E2E8F0',
    borderRadius: '12px',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px'
  };

  const linkRowStyle = {
    background: '#F8FAFC',
    border: '1px solid #E2E8F0',
    borderRadius: '10px',
    padding: '10px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px'
  };

  const btnCopyStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    padding: '5px 10px',
    borderRadius: '8px',
    border: '1px solid #CBD5E1',
    background: '#FFFFFF',
    color: '#0F172A',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
    flexShrink: 0
  };

  return (
    <div style={cardStyle} data-testid="gbp-growth-kit-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#EFF6FF', color: '#1D4ED8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <MapPin size={17} />
          </div>
          <div>
            <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
              Google Business Profile Kit
            </div>
            <div style={{ fontSize: '12px', color: '#64748B' }}>
              {kit?.selectedExperience ? `${kit.selectedExperience.name} (/x/${kit.selectedExperience.slug})` : 'Crawler-safe canonical GBP links'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 9px', borderRadius: '999px', background: completedCount === 4 ? '#DCFCE7' : '#F1F5F9', color: completedCount === 4 ? '#166534' : '#334155' }}>
            {completedCount}/4 Setup Done
          </span>
          <button type="button" onClick={loadKit} style={{ ...btnCopyStyle, padding: '5px 8px' }} title="Refresh GBP links">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {gbpMetrics && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
          <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748B' }}>GBP Visits</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{gbpMetrics.visits ?? 0}</div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748B' }}>GBP Leads</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{gbpMetrics.leads ?? 0}</div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748B' }}>Confirmed</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{gbpMetrics.confirmedCount ?? gbpMetrics.confirmed_count ?? 0}</div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #BBF7D0', background: '#F0FDF4' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#166534' }}>GBP Revenue</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#14532D' }}>
              ₹{Number(gbpMetrics.revenue || 0).toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div style={{ padding: '9px 12px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '12.5px', fontWeight: 600 }}>
          {errorMsg}
        </div>
      )}

      {loading && !kit ? (
        <div style={{ fontSize: '13px', color: '#64748B' }}>Loading Google Business Profile setup...</div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {/* 1. GBP Chat (WhatsApp) */}
            <div style={linkRowStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>1. GBP Chat (WhatsApp) Link</span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={!links.chatWhatsapp?.url}
                    onClick={() => handleCopy('chat', links.chatWhatsapp?.url)}
                    style={btnCopyStyle}
                  >
                    {copiedKey === 'chat' ? <Check size={13} color="#16A34A" /> : <Copy size={13} />}
                    {copiedKey === 'chat' ? 'Copied' : 'Copy wa.me'}
                  </button>
                  <button
                    type="button"
                    disabled={!links.chatWhatsapp?.prefilledUrl}
                    onClick={() => handleCopy('chat_pre', links.chatWhatsapp?.prefilledUrl)}
                    style={btnCopyStyle}
                  >
                    {copiedKey === 'chat_pre' ? <Check size={13} color="#16A34A" /> : <Copy size={13} />}
                    Copy Prefilled
                  </button>
                </div>
              </div>
              <code style={{ fontSize: '12px', color: '#1E293B', wordBreak: 'break-all' }}>
                {links.chatWhatsapp?.url || 'Enter country code + digits below (e.g., 919307382030)'}
              </code>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', padding: '7px 9px', borderRadius: '8px', background: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '11.5px', color: '#92400E', fontWeight: 600 }}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                <span>In GBP → Contact → Chat, add WhatsApp ONLY (if SMS is also added, Google hides WhatsApp).</span>
              </div>
            </div>

            {/* 2. GBP Website Link */}
            <div style={linkRowStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>2. GBP Website Link</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    disabled={!links.website?.url}
                    onClick={() => handleCopy('website', links.website?.url)}
                    style={btnCopyStyle}
                  >
                    {copiedKey === 'website' ? <Check size={13} color="#16A34A" /> : <Copy size={13} />}
                    {copiedKey === 'website' ? 'Copied' : 'Copy Link'}
                  </button>
                  {links.website?.url && (
                    <a href={links.website.url} target="_blank" rel="noopener noreferrer" style={{ ...btnCopyStyle, textDecoration: 'none' }}>
                      <ExternalLink size={12} /> Open
                    </a>
                  )}
                </div>
              </div>
              <code style={{ fontSize: '12px', color: '#1E293B', wordBreak: 'break-all' }}>
                {links.website?.url || 'Publish a storefront experience to generate your Website link'}
              </code>
            </div>

            {/* 3. GBP Book Online / Order Link */}
            <div style={linkRowStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>
                  3. {links.action?.label || 'GBP Book Online / Order Link'}
                </span>
                <button
                  type="button"
                  disabled={!links.action?.url}
                  onClick={() => handleCopy('action', links.action?.url)}
                  style={btnCopyStyle}
                >
                  {copiedKey === 'action' ? <Check size={13} color="#16A34A" /> : <Copy size={13} />}
                  {copiedKey === 'action' ? 'Copied' : 'Copy Action Link'}
                </button>
              </div>
              <code style={{ fontSize: '12px', color: '#1E293B', wordBreak: 'break-all' }}>
                {links.action?.url || 'Publish a storefront experience to generate your Booking/Order link'}
              </code>
              <span style={{ fontSize: '11px', color: '#64748B' }}>
                Direct canonical URL only — never paste wa.me or URL shorteners in Booking/Order fields.
              </span>
            </div>
          </div>

          {/* 4-Step GBP Checklist */}
          <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '12px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: '8px' }}>
              Launch Checklist
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
              {steps.map((s) => {
                const done = Boolean(checklist[s.key]);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => handleToggleChecklist(s.key)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: `1px solid ${done ? '#BBF7D0' : '#E2E8F0'}`,
                      background: done ? '#F0FDF4' : '#FFFFFF',
                      color: done ? '#166534' : '#334155',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      textAlign: 'left',
                      cursor: 'pointer'
                    }}
                  >
                    {done ? <CheckSquare size={15} color="#16A34A" /> : <Square size={15} color="#94A3B8" />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 4 & Custom Phone Form */}
          <form onSubmit={handleSaveConfig} style={{ borderTop: '1px solid #E2E8F0', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  WhatsApp Chat Phone (digits + country code, no +)
                </label>
                <input
                  type="text"
                  value={customPhone}
                  onChange={(e) => setCustomPhone(e.target.value)}
                  placeholder="919307382030"
                  className="sarvya-input"
                  style={{ width: '100%', padding: '7px 10px', fontSize: '13px' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Google Review Link (Step 4)
                </label>
                <input
                  type="url"
                  value={reviewUrl}
                  onChange={(e) => setReviewUrl(e.target.value)}
                  placeholder="https://g.page/r/your-business/review"
                  className="sarvya-input"
                  style={{ width: '100%', padding: '7px 10px', fontSize: '13px' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 600, color: '#0F172A', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={boosterEnabled}
                    onChange={(e) => setBoosterEnabled(e.target.checked)}
                  />
                  <Star size={14} color="#D97706" />
                  Auto-send Review Request on Checkout/Delivery
                </label>
                <select
                  value={delayHours}
                  onChange={(e) => setDelayHours(e.target.value)}
                  aria-label="Review request delay hours"
                  style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px', background: '#FFFFFF' }}
                >
                  <option value="2">2h after completion</option>
                  <option value="12">12h after completion</option>
                  <option value="24">24h after completion</option>
                  <option value="48">48h after completion</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={saving}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: saving ? 'not-allowed' : 'pointer'
                }}
              >
                <Save size={13} />
                {saving ? 'Saving...' : 'Save GBP Kit'}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
