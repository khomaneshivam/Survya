import React, { useState, useEffect } from 'react';
import { Sparkles, CheckCircle2, Clock, MessageSquareDiff, Loader2 } from 'lucide-react';

/**
 * Compact inline Rate Discussion / Group Quote widget shared across
 * Step 3 (Room Selection cards in CatalogExplorerScreen) and Step 5 (Booking Summary in componentRegistry).
 */
export default function RequestRatePanel({
  experience = {},
  item = {},
  sessionToken = null,
  slug = '',
  stateData = {},
  primaryColor = '#2F5219',
  quantity = 1,
  onRateUpdated
}) {
  const featureEnabled = experience?.features?.enableRateDiscussion !== false;
  const itemAllows =
    item?.allowRateDiscussion !== false &&
    Number(item?.allow_rate_discussion ?? 1) !== 0;

  if (!featureEnabled || !itemAllows || !item?.id) return null;

  const basePrice = Number(item.price ?? item.basePrice ?? item.base_rate ?? stateData?.selectedItemPrice ?? 0);
  const defaultOffer = basePrice > 0 ? Math.round(basePrice * 0.9) : 0;

  const [open, setOpen] = useState(false);
  const [targetRate, setTargetRate] = useState(defaultOffer || '');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(() => {
    if (stateData?.negotiationStatus && stateData?.negotiationId) {
      return {
        status: stateData.negotiationStatus,
        negotiationId: stateData.negotiationId,
        approvedFinalPrice: stateData.approvedFinalPrice || stateData.negotiatedPrice || null,
        agentCounterPrice: stateData.agentCounterPrice || null,
        subtotal: stateData.subtotal || null,
        taxAmount: stateData.taxAmount || null,
        grandTotal: stateData.grandTotal || null
      };
    }
    return null;
  });

  useEffect(() => {
    if (!sessionToken || !slug || !result?.negotiationId) return undefined;
    if (!['PENDING_HOST_REVIEW', 'PENDING_AGENT'].includes(result.status)) return undefined;

    let es = null;
    try {
      es = new EventSource(`/api/v1/public/x/${slug}/stream?sessionToken=${encodeURIComponent(sessionToken)}`);
      es.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'negotiation_updated' && parsed.data) {
            const upd = parsed.data;
            setResult((prev) => ({ ...(prev || {}), ...upd }));
            if (['AGENT_APPROVED', 'AUTO_APPROVED', 'ACCEPTED'].includes(upd.status) && onRateUpdated) {
              const rate = Number(upd.approvedFinalPrice || prevRateFallback(upd, targetRate));
              onRateUpdated({
                negotiationId: upd.negotiationId || result.negotiationId,
                negotiationStatus: upd.status,
                approvedFinalPrice: rate,
                negotiatedPrice: rate
              });
            }
          }
        } catch (_) {}
      };
    } catch (_) {}

    return () => {
      if (es) es.close();
    };
  }, [sessionToken, slug, result?.negotiationId, result?.status]);

  function prevRateFallback(upd, fallback) {
    return upd.agentCounterPrice || upd.customerOfferPrice || fallback;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const numericRate = Number(targetRate);
    if (!numericRate || numericRate <= 0) {
      setError('Please enter a valid target rate (₹).');
      return;
    }
    if (!sessionToken || !slug) {
      setError('Start a live preview session to submit rate requests.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/public/x/${slug}/negotiations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken,
          offeringId: item.room_type_id || item.id,
          catalogItemId: item.room_type_id || item.id,
          quantity: Math.max(1, Number(quantity) || 1),
          customerOfferPrice: numericRate,
          notes: note.trim() || undefined,
          basePrice
        })
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.message || 'Could not submit rate request');
      }

      setResult(data);
      if (data.status === 'AUTO_APPROVED' && onRateUpdated) {
        onRateUpdated({
          negotiationId: data.negotiationId,
          referenceCode: data.referenceCode,
          negotiationStatus: 'AUTO_APPROVED',
          approvedFinalPrice: Number(data.approvedFinalPrice || numericRate),
          negotiatedPrice: Number(data.approvedFinalPrice || numericRate),
          subtotal: data.subtotal,
          taxRate: data.taxRate,
          taxAmount: data.taxAmount,
          grandTotal: data.grandTotal,
          holdValidUntil: data.validUntil
        });
      } else if (onRateUpdated) {
        onRateUpdated({
          negotiationId: data.negotiationId,
          referenceCode: data.referenceCode,
          negotiationStatus: data.status
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to submit rate offer');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptCounter = async (e) => {
    e.stopPropagation();
    if (!result?.negotiationId || !sessionToken || !slug) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/public/x/${slug}/negotiations/${result.negotiationId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken, response: 'ACCEPT' })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Accept failed');
      const finalRate = Number(data.approvedFinalPrice || result.agentCounterPrice);
      setResult((prev) => ({ ...(prev || {}), status: 'ACCEPTED', approvedFinalPrice: finalRate }));
      if (onRateUpdated) {
        onRateUpdated({
          negotiationId: result.negotiationId,
          negotiationStatus: 'ACCEPTED',
          approvedFinalPrice: finalRate,
          negotiatedPrice: finalRate,
          grandTotal: data.grandTotal
        });
      }
    } catch (err) {
      setError(err.message || 'Could not accept counter offer');
    } finally {
      setSubmitting(false);
    }
  };

  const status = result?.status;
  const isApproved = ['AUTO_APPROVED', 'AGENT_APPROVED', 'ACCEPTED'].includes(status);
  const isPendingReview = ['PENDING_HOST_REVIEW', 'PENDING_AGENT'].includes(status);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ marginTop: '6px' }}
    >
      {isApproved ? (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '8px',
            backgroundColor: '#ECFDF5',
            border: '1px solid #86EFAC',
            color: '#166534',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 600
          }}
        >
          <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
          <span>
            Special rate locked for 30 mins (₹{Number(result.approvedFinalPrice || targetRate).toLocaleString('en-IN')})
          </span>
        </div>
      ) : isPendingReview ? (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '8px',
            backgroundColor: '#FFFBEB',
            border: '1px solid #FCD34D',
            color: '#92400E',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 600
          }}
        >
          <Clock size={14} style={{ flexShrink: 0 }} />
          <span>Sent to the resort manager for quick review</span>
        </div>
      ) : status === 'AGENT_COUNTERED' ? (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '8px',
            backgroundColor: '#EFF6FF',
            border: '1px solid #93C5FD',
            color: '#1E40AF',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px'
          }}
        >
          <span>
            Counter offer: <strong>₹{Number(result.agentCounterPrice).toLocaleString('en-IN')}</strong>
          </span>
          <button
            type="button"
            disabled={submitting}
            onClick={handleAcceptCounter}
            style={{
              background: '#2563EB',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '4px 10px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Accept Rate
          </button>
        </div>
      ) : (
        <>
          {status === 'EXPIRED' && (
            <div style={{ fontSize: '11.5px', color: '#B45309', marginBottom: '4px', fontWeight: 600 }}>
              Previous rate hold expired. Submit a fresh offer below.
            </div>
          )}
          {status === 'AGENT_REJECTED' && (
            <div style={{ fontSize: '11.5px', color: '#DC2626', marginBottom: '4px', fontWeight: 600 }}>
              Previous offer was declined. You can propose a revised rate.
            </div>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpen((prev) => !prev);
            }}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: '8px',
              border: `1px dashed ${primaryColor}55`,
              backgroundColor: `${primaryColor}08`,
              color: primaryColor,
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}
          >
            <MessageSquareDiff size={13} />
            <span>Request Better Rate / Group Quote</span>
          </button>

          {open && (
            <form
              onSubmit={handleSubmit}
              style={{
                marginTop: '8px',
                padding: '10px',
                borderRadius: '10px',
                backgroundColor: '#F8FAFC',
                border: '1px solid #CBD5E1',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 700, color: '#0F172A' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Sparkles size={12} color={primaryColor} /> Enter Target Rate ({item.unitLabel || 'per night'})
                </span>
                <span style={{ color: '#64748B', fontWeight: 500 }}>Standard: ₹{basePrice.toLocaleString('en-IN')}</span>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="number"
                  required
                  min={1}
                  placeholder="₹ Target rate"
                  value={targetRate}
                  onChange={(e) => setTargetRate(e.target.value)}
                  style={{
                    width: '120px',
                    padding: '6px 8px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    fontWeight: 700
                  }}
                />
                <input
                  type="text"
                  placeholder="Optional note (e.g. 4 rooms group stay)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12px'
                  }}
                />
              </div>

              {error && <div style={{ color: '#DC2626', fontSize: '11.5px' }}>{error}</div>}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#475569',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: primaryColor,
                    color: '#FFFFFF',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  {submitting && <Loader2 size={12} className="animate-spin" />}
                  <span>{submitting ? 'Submitting...' : 'Submit Offer'}</span>
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
