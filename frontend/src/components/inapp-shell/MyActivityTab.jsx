import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  MessageCircle,
  Search,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import { formatMoney } from './domainConfig';

export default function MyActivityTab({
  slug = '',
  sessionToken = null,
  experience = {},
  linkedProperty = null,
  domainCfg = {},
  refreshNonce = 0,
  onGoToChat
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lookupPhone, setLookupPhone] = useState('');

  const primaryColor = experience.theme?.primaryColor || '#2F5219';

  const fetchActivity = useCallback(async (phoneOverride = null) => {
    if (!slug) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (sessionToken) qs.set('sessionToken', sessionToken);
      if (phoneOverride) qs.set('phone', phoneOverride);
      const res = await fetch(`/api/v1/public/x/${slug}/activity?${qs.toString()}`);
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.items)) {
        setItems(data.items);
      }
    } catch (_) {} finally {
      setLoading(false);
    }
  }, [slug, sessionToken]);

  useEffect(() => {
    fetchActivity();
  }, [fetchActivity, refreshNonce]);

  const handlePhoneSearch = (e) => {
    e.preventDefault();
    if (!lookupPhone.trim()) return;
    fetchActivity(lookupPhone.trim());
  };

  const directionsUrl = linkedProperty?.directionsUrl || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingBottom: '20px' }}>
      {/* Header + Phone Lookup for Returning PWA Guests */}
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>
              {domainCfg.activityTabLabel || 'My Activity'}
            </h2>
            <div style={{ fontSize: '11.5px', color: '#64748B' }}>Track your live requests, locked rates &amp; GST receipts</div>
          </div>
          <button
            type="button"
            onClick={() => fetchActivity(lookupPhone.trim() || null)}
            aria-label="Refresh activity"
            style={{ width: '32px', height: '32px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <RefreshCw size={14} color="#475569" />
          </button>
        </div>

        <form onSubmit={handlePhoneSearch} style={{ display: 'flex', gap: '6px' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94A3B8' }} />
            <input
              type="tel"
              value={lookupPhone}
              onChange={(e) => setLookupPhone(e.target.value)}
              placeholder={domainCfg.isStorefront ? 'Enter phone number to track orders...' : 'Enter phone number to track bookings...'}
              style={{ width: '100%', padding: '8px 10px 8px 30px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', boxSizing: 'border-box' }}
            />
          </div>
          <button
            type="submit"
            style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: primaryColor, color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
          >
            Find
          </button>
        </form>
      </div>

      {/* Bookings & Timeline Cards */}
      {loading ? (
        <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '24px', textAlign: 'center', color: '#64748B', fontSize: '13px', border: '1px solid #E2E8F0' }}>
          Loading your activity...
        </div>
      ) : items.length === 0 ? (
        <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '26px 18px', textAlign: 'center', color: '#64748B', fontSize: '13px', border: '1px solid #E2E8F0' }}>
          No active bookings or quotes linked to this device yet. Select an offering to begin or look up your phone number above.
        </div>
      ) : (
        items.map((item) => (
          <div key={item.id} style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', boxShadow: '0 2px 8px rgba(15,23,42,0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 700, fontFamily: 'monospace', color: primaryColor, background: `${primaryColor}12`, padding: '2px 7px', borderRadius: '6px' }}>
                  {item.referenceCode}
                </span>
                <h3 style={{ margin: '6px 0 2px 0', fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>{item.title}</h3>
                {item.checkIn && (
                  <div style={{ fontSize: '12px', color: '#64748B' }}>
                    {String(item.checkIn).slice(0, 10)}{item.checkOut ? ` → ${String(item.checkOut).slice(0, 10)}` : ''}
                  </div>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>{formatMoney(item.grandTotal, item.currency)}</div>
                <span style={{ fontSize: '10.5px', fontWeight: 700, color: item.fulfillmentStatus === 'CONFIRMED' ? '#15803D' : '#D97706' }}>
                  {item.fulfillmentStatus}
                </span>
              </div>
            </div>

            {/* Dynamic 3-Step / 4-Step Status Timeline */}
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, (item.timeline || []).length)}, minmax(0, 1fr))`, gap: '6px', background: '#F8FAFC', borderRadius: '10px', padding: '10px 8px' }}>
              {(item.timeline || []).map((st) => (
                <div key={st.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '4px' }}>
                  <div style={{
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    background: st.done ? '#16A34A' : '#E2E8F0',
                    color: st.done ? '#FFFFFF' : '#94A3B8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    {st.done ? <CheckCircle2 size={13} /> : <Clock size={12} />}
                  </div>
                  <span style={{ fontSize: '10.5px', fontWeight: st.done ? 700 : 500, color: st.done ? '#0F172A' : '#64748B', lineHeight: 1.2 }}>
                    {st.label}
                  </span>
                </div>
              ))}
            </div>

            {item.trackingInfo?.awbNumber && (
              <div style={{ padding: '7px 10px', borderRadius: '8px', background: '#EFF6FF', fontSize: '11.5px', color: '#1E40AF', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span><strong>{item.trackingInfo.courierName || 'Courier'}</strong> · AWB: <code>{item.trackingInfo.awbNumber}</code></span>
                {item.trackingInfo.trackingUrl && (
                  <a href={item.trackingInfo.trackingUrl} target="_blank" rel="noreferrer" style={{ color: '#1D4ED8', fontWeight: 700, textDecoration: 'none' }}>Track ↗</a>
                )}
              </div>
            )}

            {/* Itemized GST Summary & Receipt / Invoice Link */}
            <div style={{ fontSize: '12px', color: '#475569', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
              <span>Subtotal {formatMoney(item.subtotal, item.currency)} + GST {formatMoney(item.taxAmount, item.currency)}{Number(item.shippingFee || 0) > 0 ? ` + Ship ${formatMoney(item.shippingFee, item.currency)}` : ''}</span>
              {item.receiptUrl && (
                <a
                  href={item.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: primaryColor, fontWeight: 700, textDecoration: 'none', flexShrink: 0 }}
                >
                  <FileText size={13} />
                  <span>{item.isStoreOrder || domainCfg.isStorefront ? 'GST Invoice' : 'GST Receipt'}</span>
                  <ExternalLink size={11} />
                </a>
              )}
            </div>

            {/* 1-Tap Message Business & Directions */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={onGoToChat}
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: '10px',
                  border: `1px solid ${primaryColor}40`,
                  background: `${primaryColor}0D`,
                  color: primaryColor,
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px'
                }}
              >
                <MessageCircle size={13} />
                <span>Message Business</span>
              </button>

              {(item.directionsUrl || directionsUrl) && (
                <a
                  href={item.directionsUrl || directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    flex: 1,
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    color: '#0F172A',
                    fontSize: '12px',
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px'
                  }}
                >
                  <MapPin size={13} color={primaryColor} />
                  <span>Directions</span>
                </a>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
