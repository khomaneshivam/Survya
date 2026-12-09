import React, { useState, useEffect, useCallback } from 'react';
import {
  Tag,
  Plus,
  X,
  ShieldCheck,
  ShieldAlert,
  Clock,
  FileText,
  MessageSquare,
  Receipt,
  CheckSquare,
  Globe,
  RefreshCw,
  ShoppingBag
} from 'lucide-react';

const EVENT_ICONS = {
  FORM_SUBMITTED: FileText,
  MESSAGE_RECEIVED: MessageSquare,
  MESSAGE_SENT: MessageSquare,
  WHATSAPP_TEMPLATE_SENT: MessageSquare,
  ENQUIRY_CREATED: Globe,
  STAFF_NOTE: FileText,
  QUOTATION: Receipt,
  TASK: CheckSquare,
  CONSENT_EVENT: ShieldCheck,
  TRANSACTION: ShoppingBag,
  AUDIT_EVENT: Clock
};

export default function CustomerTimelineAndCrmPanel({
  token,
  contactId = null,
  phone = null,
  enquiryId = null,
  compact = false
}) {
  const [loading, setLoading] = useState(false);
  const [contact, setContact] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [subTab, setSubTab] = useState('timeline'); // 'timeline' | 'crm' | 'consents'
  const [newTag, setNewTag] = useState('');
  const [attrKey, setAttrKey] = useState('');
  const [attrVal, setAttrVal] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!token || (!contactId && !phone)) return;
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const qs = enquiryId ? `?enquiryId=${encodeURIComponent(enquiryId)}` : '';
      const url = contactId
        ? `/api/v1/contacts/${encodeURIComponent(contactId)}/timeline${qs}`
        : `/api/v1/contacts/by-phone/${encodeURIComponent(String(phone).replace(/\D/g, '') || phone)}/timeline${qs}`;
      const res = await fetch(url, { headers });
      const json = await res.json();
      if (json.success) {
        setContact(json.contact || null);
        setTimeline(Array.isArray(json.timeline) ? json.timeline : []);
      }
    } catch (e) {
      console.warn('[Timeline] Load warning:', e);
    } finally {
      setLoading(false);
    }
  }, [token, contactId, phone, enquiryId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAddTag(e) {
    e.preventDefault();
    if (!newTag.trim() || !contact?.id) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/contacts/${contact.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ addTag: newTag.trim() })
      });
      const json = await res.json();
      if (json.success) {
        setContact(json.data);
        setNewTag('');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveTag(tagToRemove) {
    if (!contact?.id) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/contacts/${contact.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ removeTag: tagToRemove })
      });
      const json = await res.json();
      if (json.success) setContact(json.data);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAttribute(e) {
    e.preventDefault();
    if (!attrKey.trim() || !contact?.id) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/contacts/${contact.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ customAttributes: { [attrKey.trim()]: attrVal } })
      });
      const json = await res.json();
      if (json.success) {
        setContact(json.data);
        setAttrKey('');
        setAttrVal('');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: compact ? '12px' : '13px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', borderBottom: '1px solid #E5E5E8', paddingBottom: '6px' }}>
        <div style={{ display: 'flex', gap: '4px' }}>
          {[
            { id: 'timeline', label: `Timeline (${timeline.length})` },
            { id: 'crm', label: 'Tags & UTMs' },
            { id: 'consents', label: `Consent (${contact?.consents?.length || 0})` }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              style={{
                padding: '4px 8px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor: subTab === t.id ? '#2F5219' : '#E5E5E8',
                background: subTab === t.id ? '#EDF4E6' : '#FFFFFF',
                color: subTab === t.id ? '#2F5219' : '#4B5563',
                fontWeight: 600,
                fontSize: '11.5px',
                cursor: 'pointer'
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={loadData}
          title="Refresh timeline"
          style={{ border: '1px solid #E5E5E8', background: '#FFFFFF', borderRadius: '6px', padding: '4px 6px', cursor: 'pointer', color: '#4B5563' }}
        >
          <RefreshCw size={12} className={loading ? 'spin-slow' : ''} />
        </button>
      </div>

      {subTab === 'timeline' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: compact ? '340px' : '420px', overflowY: 'auto', paddingRight: '2px' }}>
          {loading && timeline.length === 0 && (
            <div style={{ color: '#6B7280', padding: '10px 0' }}>Loading customer activity...</div>
          )}
          {!loading && timeline.length === 0 && (
            <div style={{ color: '#6B7280', padding: '12px', background: '#F9FAFB', borderRadius: '8px', border: '1px dashed #D1D5DB' }}>
              No recorded timeline activity yet.
            </div>
          )}
          {timeline.map((ev) => {
            const EvIcon = EVENT_ICONS[ev.type] || Clock;
            return (
              <div
                key={ev.id}
                style={{
                  display: 'flex',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid #E5E7EB',
                  background: '#FFFFFF'
                }}
              >
                <div style={{ width: '24px', height: '24px', borderRadius: '6px', background: '#F3F6EE', color: '#2F5219', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: '2px' }}>
                  <EvIcon size={13} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
                    <span style={{ fontWeight: 700, color: '#111827', fontSize: '12px' }}>{ev.title}</span>
                    <span style={{ fontSize: '10.5px', color: '#6B7280', whiteSpace: 'nowrap' }}>
                      {ev.timestamp ? new Date(ev.timestamp).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                    </span>
                  </div>
                  {ev.description && (
                    <div style={{ color: '#374151', fontSize: '11.5px', marginTop: '3px', wordBreak: 'break-word' }}>
                      {ev.description}
                    </div>
                  )}
                  {ev.metadata?.utm_source && (
                    <div style={{ fontSize: '10.5px', color: '#2F5219', marginTop: '3px', fontWeight: 600 }}>
                      UTM: {ev.metadata.utm_source}{ev.metadata.utm_campaign ? ` / ${ev.metadata.utm_campaign}` : ''}
                    </div>
                  )}
                  <div style={{ fontSize: '10.5px', color: '#9CA3AF', marginTop: '2px' }}>
                    {ev.actor} · {ev.channel}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'crm' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Tags */}
          <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '8px', padding: '10px' }}>
            <div style={{ fontWeight: 700, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px' }}>
              <Tag size={12} /> Contact Tags
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
              {(contact?.tags || []).length === 0 && <span style={{ color: '#9CA3AF', fontSize: '11.5px' }}>No tags yet</span>}
              {(contact?.tags || []).map((t) => (
                <span
                  key={t}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: '#EDF4E6',
                    color: '#2F5219',
                    fontSize: '11px',
                    fontWeight: 600
                  }}
                >
                  {t}
                  <button type="button" onClick={() => handleRemoveTag(t)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#2F5219', padding: 0, display: 'flex' }}>
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
            {contact?.id && (
              <form onSubmit={handleAddTag} style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Add tag (e.g. VIP, Group)"
                  style={{ flex: 1, padding: '5px 8px', borderRadius: '6px', border: '1px solid #D1D5DB', fontSize: '12px' }}
                />
                <button type="submit" disabled={saving || !newTag.trim()} style={{ padding: '5px 10px', borderRadius: '6px', border: 'none', background: '#2F5219', color: '#fff', fontWeight: 600, fontSize: '11.5px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <Plus size={12} /> Add
                </button>
              </form>
            )}
          </div>

          {/* Custom Attributes */}
          <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '8px', padding: '10px' }}>
            <div style={{ fontWeight: 700, marginBottom: '6px', fontSize: '12px' }}>Custom Attributes</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px' }}>
              {Object.entries(contact?.custom_attributes || {}).length === 0 && (
                <span style={{ color: '#9CA3AF', fontSize: '11.5px' }}>No custom attributes stored.</span>
              )}
              {Object.entries(contact?.custom_attributes || {}).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', borderBottom: '1px dashed #E5E7EB', paddingBottom: '3px' }}>
                  <span style={{ color: '#6B7280', fontWeight: 600 }}>{k}</span>
                  <span style={{ color: '#111827', fontWeight: 500 }}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
                </div>
              ))}
            </div>
            {contact?.id && (
              <form onSubmit={handleSaveAttribute} style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={attrKey}
                  onChange={(e) => setAttrKey(e.target.value)}
                  placeholder="Key"
                  style={{ flex: 1, minWidth: '80px', padding: '5px 7px', borderRadius: '6px', border: '1px solid #D1D5DB', fontSize: '11.5px' }}
                />
                <input
                  type="text"
                  value={attrVal}
                  onChange={(e) => setAttrVal(e.target.value)}
                  placeholder="Value"
                  style={{ flex: 1, minWidth: '90px', padding: '5px 7px', borderRadius: '6px', border: '1px solid #D1D5DB', fontSize: '11.5px' }}
                />
                <button type="submit" disabled={saving || !attrKey.trim()} style={{ padding: '5px 10px', borderRadius: '6px', border: 'none', background: '#1F2937', color: '#fff', fontWeight: 600, fontSize: '11.5px', cursor: 'pointer' }}>
                  Save
                </button>
              </form>
            )}
          </div>

          {/* Source Attribution */}
          <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '8px', padding: '10px' }}>
            <div style={{ fontWeight: 700, marginBottom: '6px', fontSize: '12px' }}>Attribution (First & Last Touch)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '11.5px' }}>
              <div><span style={{ color: '#6B7280' }}>UTM Source:</span> <strong>{contact?.utm_source || '—'}</strong></div>
              <div><span style={{ color: '#6B7280' }}>UTM Medium:</span> <strong>{contact?.utm_medium || '—'}</strong></div>
              <div><span style={{ color: '#6B7280' }}>Campaign:</span> <strong>{contact?.utm_campaign || '—'}</strong></div>
              <div><span style={{ color: '#6B7280' }}>CTA ID:</span> <strong>{contact?.cta_id || '—'}</strong></div>
            </div>
            {contact?.referrer_url && (
              <div style={{ fontSize: '11px', color: '#6B7280', marginTop: '4px', wordBreak: 'break-all' }}>
                Referrer: {contact.referrer_url}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'consents' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{
            padding: '8px 10px',
            borderRadius: '8px',
            background: contact?.opt_out_status === 'OPTED_OUT' ? '#FEF2F2' : '#ECFDF5',
            border: `1px solid ${contact?.opt_out_status === 'OPTED_OUT' ? '#FECACA' : '#A7F3D0'}`,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 700,
            color: contact?.opt_out_status === 'OPTED_OUT' ? '#991B1B' : '#065F46',
            fontSize: '12px'
          }}>
            {contact?.opt_out_status === 'OPTED_OUT' ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
            <span>WhatsApp Status: {contact?.opt_out_status || 'ACTIVE'}</span>
          </div>
          {(contact?.consents || []).length === 0 ? (
            <div style={{ color: '#6B7280', fontSize: '12px' }}>No consent events logged for this contact yet.</div>
          ) : (
            (contact?.consents || []).map((c) => (
              <div key={c.id} style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid #E5E7EB', background: '#FFFFFF', fontSize: '11.5px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span style={{ color: c.status === 'OPTED_OUT' ? '#B91C1C' : '#047857' }}>{c.channel} · {c.status}</span>
                  <span style={{ color: '#6B7280', fontWeight: 400 }}>{c.created_at ? new Date(c.created_at).toLocaleString('en-IN') : ''}</span>
                </div>
                <div style={{ color: '#4B5563', marginTop: '2px' }}>
                  Source: {c.source}{c.notes ? ` · ${c.notes}` : ''}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
