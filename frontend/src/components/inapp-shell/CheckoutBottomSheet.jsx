import React, { useState, useEffect } from 'react';
import { X, CheckCircle2, ShieldCheck, Loader2, AlertCircle, Minus, Plus } from 'lucide-react';
import { formatMoney } from './domainConfig';

export default function CheckoutBottomSheet({
  isOpen = false,
  experience = {},
  slug = '',
  isPreview = false,
  sessionToken = null,
  stateData = {},
  selectedOffering = null,
  selectedItems = [],
  onChangeItemQty,
  quote = null,
  domainCfg = {},
  checkIn,
  checkOut,
  todayStr = '',
  onChangeDates,
  quantity = 1,
  adults = 2,
  ratePlanId = null,
  mealPlan = null,
  addOnIds = [],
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
  const taxAmount = Number(quote?.totalGst || 0);
  const gstPct = Number(quote?.gstPercent ?? quote?.taxPercent ?? selectedOffering.taxRate ?? 12);
  const currency = quote?.currency || selectedOffering.currency || 'INR';

  const localTodayStr = todayStr || (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (domainCfg.calendarMode !== 'NONE') {
      if (!checkIn) {
        setError(domainCfg.calendarMode === 'RANGE' ? 'Please select your check-in date.' : 'Please select a date.');
        return;
      }
      if (checkIn < localTodayStr) {
        setError('Past dates cannot be selected for booking.');
        return;
      }
      if (domainCfg.calendarMode === 'RANGE') {
        if (!checkOut) {
          setError('Please select your check-out date.');
          return;
        }
        if (checkOut <= checkIn) {
          setError('Check-out date must be after check-in date.');
          return;
        }
      }
    }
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
      const itemsPayload = selectedItems.length > 0
        ? selectedItems.map((entry) => ({
            offeringId: entry.offering.id,
            roomTypeId: entry.offering.roomTypeId || entry.offering.room_type_id || undefined,
            title: entry.offering.title || entry.offering.name,
            quantity: entry.quantity,
            ratePlanId: entry.ratePlanId || ratePlanId || undefined,
            mealPlan: entry.mealPlan || mealPlan || undefined
          }))
        : [{
            offeringId: selectedOffering.id,
            roomTypeId: selectedOffering.roomTypeId || selectedOffering.room_type_id || undefined,
            title: selectedOffering.title || selectedOffering.name,
            quantity,
            ratePlanId,
            mealPlan
          }];

      const res = await fetch(`/api/v1/public/x/${slug}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken,
          offeringId: selectedOffering.id,
          offeringTitle: itemsPayload.length > 1
            ? itemsPayload.map((it) => `${it.quantity}x ${it.title}`).join(', ')
            : (selectedOffering.title || selectedOffering.name),
          roomTypeId: selectedOffering.roomTypeId || selectedOffering.room_type_id || undefined,
          items: itemsPayload,
          checkIn,
          checkOut,
          quantity,
          adults,
          ratePlanId,
          mealPlan,
          addOns: addOnIds.map((id) => ({ addonId: id, id, quantity: 1 })),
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
          {/* Selected Rooms / Offerings + Itemized Breakdown */}
          <div style={{ background: '#F8FAFC', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12.5px' }}>
            {selectedItems.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {selectedItems.map((entry) => (
                  <div key={entry.offering.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {entry.offering.title || entry.offering.name}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                        {formatMoney(entry.offering.price ?? entry.offering.basePrice ?? 0, currency)} / {domainCfg.unitSingular}
                      </div>
                    </div>
                    {onChangeItemQty ? (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <button
                          type="button"
                          aria-label={`Decrease ${entry.offering.title || entry.offering.name}`}
                          onClick={() => {
                            const nextQ = entry.quantity - 1;
                            if (selectedItems.length === 1 && nextQ <= 0) {
                              onChangeItemQty(entry.offering, 0);
                              onClose?.();
                            } else {
                              onChangeItemQty(entry.offering, nextQ);
                            }
                          }}
                          style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <Minus size={12} />
                        </button>
                        <strong style={{ minWidth: '16px', textAlign: 'center', fontSize: '12.5px' }}>{entry.quantity}</strong>
                        <button
                          type="button"
                          aria-label={`Increase ${entry.offering.title || entry.offering.name}`}
                          onClick={() => onChangeItemQty(entry.offering, entry.quantity + 1)}
                          style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    ) : (
                      <strong>×{entry.quantity}</strong>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
                {selectedOffering.title || selectedOffering.name}
              </div>
            )}
              <div style={{ color: '#64748B', fontSize: '12px' }}>
                Total: {quantity} {domainCfg.quantityLabel} {domainCfg.showGuestStepper ? `· ${adults} ${domainCfg.guestLabel}` : ''}
              </div>
              {domainCfg.calendarMode !== 'NONE' && (
              <div style={{ display: 'grid', gridTemplateColumns: domainCfg.calendarMode === 'RANGE' ? '1fr 1fr' : '1fr', gap: '8px', marginTop: '2px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                    {domainCfg.calendarMode === 'RANGE' ? 'Check-In (Today or later)' : 'Booking Date (Today or later)'}
                  </label>
                  <input
                    type="date"
                    min={localTodayStr}
                    value={checkIn || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val && val < localTodayStr) return;
                      if (domainCfg.calendarMode === 'SINGLE_DATE') {
                        onChangeDates?.({ checkIn: val, checkOut: val });
                      } else {
                        onChangeDates?.({ checkIn: val, checkOut: checkOut && val && checkOut > val ? checkOut : '' });
                      }
                    }}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box', background: '#FFFFFF' }}
                  />
                </div>
                {domainCfg.calendarMode === 'RANGE' && (
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                      Check-Out
                    </label>
                    <input
                      type="date"
                      min={(() => {
                        const base = checkIn && checkIn >= localTodayStr ? checkIn : localTodayStr;
                        const d = new Date(`${base}T00:00:00`);
                        d.setDate(d.getDate() + 1);
                        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                      })()}
                      value={checkOut || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val && (val < localTodayStr || (checkIn && val <= checkIn))) return;
                        onChangeDates?.({ checkIn, checkOut: val });
                      }}
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box', background: '#FFFFFF' }}
                    />
                  </div>
                )}
              </div>
            )}
            <div style={{ borderTop: '1px dashed #CBD5E1', marginTop: '4px', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                <span>Item / Tariff Subtotal</span>
                <strong>{formatMoney(itemsSubtotal, currency)}</strong>
              </div>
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
