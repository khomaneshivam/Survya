import React, { useState, useEffect } from 'react';
import { X, CheckCircle2, ShieldCheck, Loader2, Sparkles, AlertCircle } from 'lucide-react';
import { formatMoney } from './domainConfig';

export default function CheckoutBottomSheet({
  isOpen = false,
  experience = {},
  slug = '',
  isPreview = false,
  sessionToken = null,
  stateData = {},
  selectedOffering = null,
  quote = null,
  domainCfg = {},
  checkIn,
  checkOut,
  quantity = 1,
  adults = 2,
  ratePlanId = null,
  mealPlan = null,
  addOnIds = [],
  negotiation = null,
  onClose,
  onBookingCompleted
}) {
  const [mounted, setMounted] = useState(false);
  const [guestName, setGuestName] = useState(stateData?.full_name || stateData?.name || stateData?.guest_name || '');
  const [guestPhone, setGuestPhone] = useState(stateData?.whatsapp_phone || stateData?.phone || '');
  const [guestEmail, setGuestEmail] = useState(stateData?.email || '');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const primaryColor = experience.theme?.primaryColor || '#2F5219';

  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => setMounted(true), 10);
      if (stateData?.full_name || stateData?.name) {
        setGuestName((prev) => prev || stateData.full_name || stateData.name || '');
      }
      if (stateData?.whatsapp_phone || stateData?.phone) {
        setGuestPhone((prev) => prev || stateData.whatsapp_phone || stateData.phone || '');
      }
      if (stateData?.email) {
        setGuestEmail((prev) => prev || stateData.email || '');
      }
      setError('');
      return () => clearTimeout(t);
    }
    setMounted(false);
    return undefined;
  }, [isOpen, stateData?.full_name, stateData?.whatsapp_phone]);

  if (!isOpen || !selectedOffering) return null;

  const grandTotal = Number(quote?.grandTotal ?? selectedOffering.price ?? selectedOffering.basePrice ?? 0);
  const itemsSubtotal = Number(quote?.itemsSubtotal ?? quote?.netSubtotal ?? grandTotal);
  const addonsSubtotal = Number(quote?.addonsSubtotal || 0);
  const savings = Number(quote?.negotiatedSavings || 0);
  const taxAmount = Number(quote?.totalGst || 0);
  const gstPct = Number(quote?.gstPercent ?? quote?.taxPercent ?? selectedOffering.taxRate ?? 12);
  const currency = quote?.currency || selectedOffering.currency || 'INR';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!guestName.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (guestPhone.replace(/\D/g, '').length < 8) {
      setError('Please enter a valid WhatsApp mobile number.');
      return;
    }

    if (isPreview) {
      onBookingCompleted?.({
        referenceCode: `SRV-PREVIEW-${Date.now().toString().slice(-4)}`,
        receiptUrl: null,
        sessionToken,
        guestName: guestName.trim(),
        guestPhone: guestPhone.trim()
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/public/x/${slug}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken,
          offeringId: selectedOffering.id,
          offeringTitle: selectedOffering.title || selectedOffering.name,
          roomTypeId: selectedOffering.roomTypeId || selectedOffering.room_type_id || undefined,
          checkIn,
          checkOut,
          quantity,
          adults,
          ratePlanId,
          mealPlan,
          addOns: addOnIds.map((id) => ({ addonId: id, id, quantity: 1 })),
          negotiationId: negotiation?.negotiationId || quote?.negotiationId || undefined,
          negotiatedPrice: negotiation?.approvedFinalPrice || quote?.negotiatedUnitPrice || undefined,
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
          guestEmail: guestEmail.trim() || undefined,
          notes: notes.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Could not confirm booking request.');
        return;
      }
      onBookingCompleted?.(data);
    } catch (err) {
      setError(err.message || 'Network error submitting booking request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 70,
        background: mounted ? 'rgba(15, 23, 42, 0.6)' : 'rgba(15, 23, 42, 0)',
        transition: 'background 0.24s ease',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '430px',
          maxHeight: '90dvh',
          background: '#FFFFFF',
          borderRadius: '22px 22px 0 0',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          transform: mounted ? 'translateY(0)' : 'translateY(100%)',
          transition: 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
          boxShadow: '0 -10px 35px rgba(15,23,42,0.24)'
        }}
      >
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ width: '36px', height: '4px', borderRadius: '99px', background: '#CBD5E1', marginBottom: '4px' }} />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>Review &amp; Confirm</h3>
          </div>
          <button
            type="button"
            aria-label="Close checkout"
            onClick={onClose}
            style={{ width: '32px', height: '32px', borderRadius: '50%', border: 'none', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Selected Offering + Itemized Breakdown */}
          <div style={{ background: '#F8FAFC', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px' }}>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
              {selectedOffering.title || selectedOffering.name}
            </div>
            {checkIn && (
              <div style={{ color: '#64748B', fontSize: '12px' }}>
                {checkIn}{checkOut && checkOut !== checkIn ? ` → ${checkOut}` : ''} · {quantity} {domainCfg.quantityLabel} {domainCfg.showGuestStepper ? `· ${adults} ${domainCfg.guestLabel}` : ''}
              </div>
            )}
            <div style={{ borderTop: '1px dashed #CBD5E1', marginTop: '4px', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                <span>Item / Tariff Subtotal</span>
                <strong>{formatMoney(itemsSubtotal, currency)}</strong>
              </div>
              {savings > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803D', fontWeight: 700 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Sparkles size={12} /> Negotiated Discount</span>
                  <span>-{formatMoney(savings, currency)}</span>
                </div>
              )}
              {addonsSubtotal > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                  <span>Add-Ons ({addOnIds.length})</span>
                  <strong>+{formatMoney(addonsSubtotal, currency)}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                <span>GST ({gstPct}%)</span>
                <strong>+{formatMoney(taxAmount, currency)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', paddingTop: '6px', borderTop: '1px solid #CBD5E1', fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>
                <span>Grand Total</span>
                <span style={{ color: primaryColor }}>{formatMoney(grandTotal, currency)}</span>
              </div>
            </div>
          </div>

          {/* Guest Details */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Full Name *
              </label>
              <input
                type="text"
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Your full name"
                style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                WhatsApp Number *
              </label>
              <input
                type="tel"
                required
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="e.g. 919876543210"
                style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Email (for GST receipt, optional)
              </label>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="guest@example.com"
                style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Special Requests / Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Arrival time, dietary notes, etc."
                style={{ width: '100%', padding: '8px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
              />
            </div>
          </div>

          {error && (
            <div style={{ padding: '9px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertCircle size={14} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#64748B' }}>
            <ShieldCheck size={14} color="#16A34A" />
            <span>Instant confirmation &amp; GST receipt synced back to WhatsApp.</span>
          </div>

          <button
            type="submit"
            disabled={submitting}
            style={{
              width: '100%',
              padding: '13px 16px',
              borderRadius: '12px',
              border: 'none',
              background: primaryColor,
              color: '#FFFFFF',
              fontSize: '14.5px',
              fontWeight: 800,
              cursor: submitting ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            {submitting ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
            <span>{submitting ? 'Confirming Reservation...' : 'Confirm Booking Request'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
