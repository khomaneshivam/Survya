import React, { useState, useEffect, useMemo } from 'react';
import { CheckCircle2, AlertCircle, Loader2, ShieldCheck } from 'lucide-react';

function isFieldVisible(field, answers) {
  const rule = field?.visibleWhen;
  if (!rule || !rule.fieldKey) return true;
  const val = answers[rule.fieldKey];
  const expected = rule.value;
  switch (rule.operator) {
    case 'truthy':
      return Boolean(val && String(val).trim() !== '' && val !== 'false');
    case 'not_equals':
      return String(val ?? '') !== String(expected ?? '');
    case 'contains':
      if (Array.isArray(val)) return val.map(String).includes(String(expected ?? ''));
      return String(val ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    case 'equals':
    default:
      if (Array.isArray(val)) return val.map(String).includes(String(expected ?? ''));
      return String(val ?? '') === String(expected ?? '');
  }
}

export default function PublicFormPage({ tenantSlug, formSlug }) {
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(null);

  const attribution = useMemo(() => {
    if (typeof window === 'undefined') return {};
    const sp = new URLSearchParams(window.location.search);
    return {
      utm_source: sp.get('utm_source') || undefined,
      utm_medium: sp.get('utm_medium') || undefined,
      utm_campaign: sp.get('utm_campaign') || undefined,
      utm_content: sp.get('utm_content') || undefined,
      cta_id: sp.get('cta_id') || sp.get('cta') || undefined,
      referrer_url: sp.get('referrer') || sp.get('referrer_url') || (typeof document !== 'undefined' ? document.referrer || undefined : undefined)
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadForm() {
      setLoading(true);
      setError('');
      try {
        const preview = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview') === '1' ? '?preview=1' : '';
        const res = await fetch(`/api/v1/public/forms/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(formSlug)}${preview}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.message || 'Form not found or unavailable.');
        }
        if (active) {
          setForm(json.data);
          const defaults = {};
          (json.data.fields || []).forEach((f) => {
            if (f.defaultValue !== null && f.defaultValue !== undefined) {
              defaults[f.key] = f.defaultValue;
            } else if (f.type === 'multi_select') {
              defaults[f.key] = [];
            } else if (f.type === 'checkbox' || f.type === 'consent_checkbox') {
              defaults[f.key] = false;
            }
          });
          setAnswers(defaults);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadForm();
    return () => { active = false; };
  }, [tenantSlug, formSlug]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/public/forms/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(formSlug)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers,
          ...attribution
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Submission failed. Please check required fields.');
      }
      setSubmitted(json.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const primaryColor = form?.theme?.primaryColor || '#0f766e';

  if (loading) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', color: '#475569' }}>
        <Loader2 size={22} className="spin-slow" />
      </div>
    );
  }

  if (error && !form) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', padding: '20px' }}>
        <div style={{ maxWidth: '420px', width: '100%', background: '#fff', borderRadius: '14px', padding: '28px', textAlign: 'center', border: '1px solid #E2E8F0' }}>
          <AlertCircle size={32} color="#DC2626" style={{ margin: '0 auto 10px' }} />
          <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700, color: '#0F172A' }}>Form Unavailable</h2>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#64748B' }}>{error}</p>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', padding: '20px' }}>
        <div style={{ maxWidth: '460px', width: '100%', background: '#fff', borderRadius: '16px', padding: '32px', textAlign: 'center', border: '1px solid #E2E8F0', boxShadow: '0 10px 30px rgba(15,23,42,0.06)' }}>
          <CheckCircle2 size={44} color={primaryColor} style={{ margin: '0 auto 14px' }} />
          <h2 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: 800, color: '#0F172A' }}>
            Thank you!
          </h2>
          <p style={{ margin: '0 0 18px', fontSize: '14px', color: '#475569', lineHeight: 1.5 }}>
            {form?.settings?.successMessage || 'Your response has been received. Our team will reach out shortly.'}
          </p>
          <div style={{ fontSize: '12px', color: '#94A3B8' }}>
            Reference ID: #{submitted.submissionId}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: '#F8FAFC', padding: '24px 16px', display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
      <div style={{ width: '100%', maxWidth: '560px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 10px 30px rgba(15,23,42,0.06)', overflow: 'hidden' }}>
        <div style={{ background: primaryColor, color: '#FFFFFF', padding: '22px 24px' }}>
          {form?.tenant_name && (
            <div style={{ fontSize: '12px', fontWeight: 600, opacity: 0.9, marginBottom: '4px' }}>
              {form.tenant_name}
            </div>
          )}
          <h1 style={{ margin: 0, fontSize: '21px', fontWeight: 800 }}>{form?.name}</h1>
          {form?.description && (
            <p style={{ margin: '6px 0 0', fontSize: '13.5px', opacity: 0.92, lineHeight: 1.45 }}>
              {form.description}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {error && (
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '13px', fontWeight: 600 }}>
              {error}
            </div>
          )}

          {(form?.fields || []).filter((f) => isFieldVisible(f, answers)).map((field) => (
            <div key={field.id || field.key} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {field.type !== 'checkbox' && field.type !== 'consent_checkbox' && (
                <label style={{ fontSize: '13px', fontWeight: 700, color: '#1E293B' }}>
                  {field.label} {field.required && <span style={{ color: '#DC2626' }}>*</span>}
                </label>
              )}

              {(field.type === 'text' || field.type === 'email' || field.type === 'phone' || field.type === 'number' || field.type === 'date') && (
                <input
                  type={field.type === 'phone' ? 'tel' : field.type}
                  required={field.required}
                  placeholder={field.placeholder || ''}
                  value={answers[field.key] ?? ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '14px', boxSizing: 'border-box' }}
                />
              )}

              {field.type === 'textarea' && (
                <textarea
                  rows={3}
                  required={field.required}
                  placeholder={field.placeholder || ''}
                  value={answers[field.key] ?? ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '14px', boxSizing: 'border-box' }}
                />
              )}

              {field.type === 'date_range' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <input
                    type="date"
                    required={field.required}
                    value={answers[field.key]?.start || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: { ...(prev[field.key] || {}), start: e.target.value } }))}
                    style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                  />
                  <input
                    type="date"
                    required={field.required}
                    value={answers[field.key]?.end || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: { ...(prev[field.key] || {}), end: e.target.value } }))}
                    style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                  />
                </div>
              )}

              {field.type === 'select' && (
                <select
                  required={field.required}
                  value={answers[field.key] ?? ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '14px', background: '#fff' }}
                >
                  <option value="">Select an option...</option>
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              )}

              {field.type === 'multi_select' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {(field.options || []).map((opt) => {
                    const selected = Array.isArray(answers[field.key]) && answers[field.key].includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setAnswers((prev) => {
                            const cur = Array.isArray(prev[field.key]) ? prev[field.key] : [];
                            const next = selected ? cur.filter((x) => x !== opt) : [...cur, opt];
                            return { ...prev, [field.key]: next };
                          });
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '999px',
                          border: `1px solid ${selected ? primaryColor : '#CBD5E1'}`,
                          background: selected ? primaryColor : '#FFFFFF',
                          color: selected ? '#FFFFFF' : '#334155',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              )}

              {(field.type === 'checkbox' || field.type === 'consent_checkbox') && (
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '10px 12px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0', cursor: 'pointer', fontSize: '13px', color: '#334155' }}>
                  <input
                    type="checkbox"
                    required={field.required}
                    checked={Boolean(answers[field.key])}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.checked }))}
                    style={{ marginTop: '3px', width: '16px', height: '16px' }}
                  />
                  <span>
                    {field.consentText || field.label} {field.required && <span style={{ color: '#DC2626' }}>*</span>}
                  </span>
                </label>
              )}

              {field.helpText && <span style={{ fontSize: '11.5px', color: '#64748B' }}>{field.helpText}</span>}
            </div>
          ))}

          <button
            type="submit"
            disabled={submitting}
            style={{
              marginTop: '6px',
              width: '100%',
              padding: '12px 18px',
              borderRadius: '10px',
              border: 'none',
              background: primaryColor,
              color: '#FFFFFF',
              fontSize: '15px',
              fontWeight: 700,
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.7 : 1
            }}
          >
            {submitting ? 'Submitting...' : (form?.settings?.submitLabel || 'Submit')}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '11.5px', color: '#94A3B8', marginTop: '4px' }}>
            <ShieldCheck size={13} /> Secured by SARVYA
          </div>
        </form>
      </div>
    </div>
  );
}
