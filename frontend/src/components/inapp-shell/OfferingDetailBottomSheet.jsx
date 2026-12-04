import React, { useState, useEffect } from 'react';
import { X, Check, Sparkles } from 'lucide-react';
import PhotoCarouselLightbox from '../inapp-runtime/PhotoCarouselLightbox';
import RequestRatePanel from '../studio-chat/RequestRatePanel';
import { formatMoney } from './domainConfig';

export default function OfferingDetailBottomSheet({
  isOpen = false,
  offering = null,
  experience = {},
  ratePlans = [],
  addOns = [],
  slug = '',
  isPreview = false,
  sessionToken = null,
  stateData = {},
  domainCfg = {},
  checkIn,
  checkOut,
  quantity = 1,
  adults = 2,
  selectedRatePlanId = null,
  selectedAddOnIds = [],
  activeNegotiation = null,
  onClose,
  onApplySelection
}) {
  const [mounted, setMounted] = useState(false);
  const [ratePlanId, setRatePlanId] = useState(selectedRatePlanId || ratePlans[0]?.id || null);
  const [addonIds, setAddonIds] = useState(selectedAddOnIds || []);
  const [negotiation, setNegotiation] = useState(activeNegotiation || null);
  const [liveQuote, setLiveQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);

  const primaryColor = experience.theme?.primaryColor || '#2F5219';

  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => setMounted(true), 10);
      return () => clearTimeout(t);
    }
    setMounted(false);
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !offering) return;
    setRatePlanId(selectedRatePlanId || ratePlans[0]?.id || null);
    setAddonIds(Array.isArray(selectedAddOnIds) ? selectedAddOnIds : []);
    if (activeNegotiation && String(activeNegotiation.offeringId) === String(offering.id)) {
      setNegotiation(activeNegotiation);
    } else {
      setNegotiation(null);
    }
  }, [isOpen, offering?.id]);

  // Live quote recalculation on plan / add-on / negotiation change
  useEffect(() => {
    if (!isOpen || !offering || !slug) return undefined;
    if (isPreview) {
      const base = Number(negotiation?.approvedFinalPrice ?? offering.price ?? offering.basePrice ?? 0);
      const nights = checkIn && checkOut && checkOut > checkIn
        ? Math.max(1, Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000))
        : 1;
      const addonsSub = addOns
        .filter((a) => addonIds.includes(a.id))
        .reduce((sum, a) => sum + Number(a.price || 0), 0);
      const sub = base * nights * quantity + addonsSub;
      const gstPct = Number(offering.taxRate || 12);
      const gst = Math.round(((sub * gstPct) / 100) * 100) / 100;
      setLiveQuote({
        nights,
        itemsSubtotal: base * nights * quantity,
        addonsSubtotal: addonsSub,
        netSubtotal: sub,
        gstPercent: gstPct,
        totalGst: gst,
        grandTotal: Math.round((sub + gst) * 100) / 100,
        negotiatedSavings: 0
      });
      return undefined;
    }

    let active = true;
    setQuoting(true);
    const chosenPlan = ratePlans.find((rp) => String(rp.id) === String(ratePlanId));
    const chosenAddons = addOns
      .filter((a) => addonIds.includes(a.id))
      .map((a) => ({ addonId: a.id, id: a.id, quantity: 1 }));

    fetch(`/api/v1/public/x/${slug}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offeringId: offering.id,
        roomTypeId: offering.roomTypeId || offering.room_type_id || undefined,
        checkIn,
        checkOut,
        quantity,
        adults,
        ratePlanId: ratePlanId || undefined,
        mealPlan: chosenPlan?.meal_plan || undefined,
        addOns: chosenAddons,
        negotiationId: negotiation?.negotiationId || undefined
      })
    })
      .then((r) => r.json())
      .then((res) => {
        if (active && res?.success && res.quote) {
          setLiveQuote(res.quote);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setQuoting(false);
      });

    return () => { active = false; };
  }, [isOpen, offering?.id, slug, isPreview, checkIn, checkOut, quantity, adults, ratePlanId, JSON.stringify(addonIds), negotiation?.negotiationId, negotiation?.approvedFinalPrice]);

  if (!isOpen || !offering) return null;

  const images = Array.isArray(offering.images) && offering.images.length > 0
    ? offering.images
    : (offering.primaryImageUrl ? [{ url: offering.primaryImageUrl, caption: offering.title || offering.name }] : []);

  const toggleAddon = (id) => {
    setAddonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmSheet = () => {
    onApplySelection?.({
      offering,
      ratePlanId,
      mealPlan: ratePlans.find((rp) => String(rp.id) === String(ratePlanId))?.meal_plan || null,
      addOnIds: addonIds,
      negotiation,
      quote: liveQuote
    });
    onClose?.();
  };

  const displayTotal = liveQuote?.grandTotal ?? Number(offering.price ?? offering.basePrice ?? 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: mounted ? 'rgba(15, 23, 42, 0.56)' : 'rgba(15, 23, 42, 0)',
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
          maxHeight: '88dvh',
          background: '#FFFFFF',
          borderRadius: '22px 22px 0 0',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          transform: mounted ? 'translateY(0)' : 'translateY(100%)',
          transition: 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
          boxShadow: '0 -10px 35px rgba(15,23,42,0.22)'
        }}
      >
        {/* Drag Handle + Header */}
        <div style={{ padding: '10px 16px 8px 16px', borderBottom: '1px solid #F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ width: '36px', height: '4px', borderRadius: '99px', background: '#CBD5E1', marginBottom: '2px' }} />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
              {offering.title || offering.name}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close sheet"
            onClick={onClose}
            style={{ width: '32px', height: '32px', borderRadius: '50%', border: 'none', background: '#F1F5F9', color: '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <PhotoCarouselLightbox
            images={images}
            altFallback={offering.title || offering.name}
            height="200px"
            borderRadius="14px"
          />

          {(offering.description || offering.shortDescription) && (
            <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              {offering.description || offering.shortDescription}
            </p>
          )}

          {/* Meal / Rate Plan Selector */}
          {ratePlans.length > 0 && (
            <div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                Select Rate / Meal Plan
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {ratePlans.map((rp) => {
                  const selected = String(rp.id) === String(ratePlanId);
                  return (
                    <button
                      key={rp.id}
                      type="button"
                      onClick={() => setRatePlanId(rp.id)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: '12px',
                        border: selected ? `2px solid ${primaryColor}` : '1px solid #E2E8F0',
                        background: selected ? `${primaryColor}0D` : '#FFFFFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                          {rp.name} {rp.meal_plan ? `(${rp.meal_plan})` : ''}
                        </div>
                        {rp.description && (
                          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>{rp.description}</div>
                        )}
                      </div>
                      <div style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: selected ? primaryColor : 'transparent',
                        border: selected ? 'none' : '1.5px solid #CBD5E1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFFFFF',
                        flexShrink: 0
                      }}>
                        {selected && <Check size={12} />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Add-Ons Toggles */}
          {addOns.length > 0 && (
            <div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                Optional Enhancements &amp; Add-Ons
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {addOns.map((addon) => {
                  const checked = addonIds.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 12px',
                        borderRadius: '12px',
                        border: checked ? `1.5px solid ${primaryColor}` : '1px solid #E2E8F0',
                        background: checked ? `${primaryColor}08` : '#FFFFFF',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAddon(addon.id)}
                        />
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>{addon.name}</div>
                          {addon.description && (
                            <div style={{ fontSize: '11px', color: '#64748B' }}>{addon.description}</div>
                          )}
                        </div>
                      </div>
                      <span style={{ fontSize: '12.5px', fontWeight: 700, color: primaryColor }}>
                        +{formatMoney(addon.price, offering.currency)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Inline Request Better Rate / Group Quote Widget */}
          <RequestRatePanel
            experience={experience}
            item={offering}
            sessionToken={sessionToken}
            slug={slug}
            stateData={stateData}
            primaryColor={primaryColor}
            quantity={quantity}
            onRateUpdated={(negData) => {
              setNegotiation({
                ...negData,
                offeringId: offering.id
              });
            }}
          />

          {/* Live Calculated Breakdown Preview */}
          {liveQuote && (
            <div style={{ background: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '12px', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                <span>Subtotal ({liveQuote.nights || 1} {domainCfg.unitPlural} × {quantity})</span>
                <strong>{formatMoney(liveQuote.itemsSubtotal ?? liveQuote.netSubtotal, liveQuote.currency)}</strong>
              </div>
              {Number(liveQuote.negotiatedSavings || 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803D', fontWeight: 700 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Sparkles size={12} /> Negotiated Savings</span>
                  <span>-{formatMoney(liveQuote.negotiatedSavings, liveQuote.currency)}</span>
                </div>
              )}
              {Number(liveQuote.addonsSubtotal || 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                  <span>Selected Add-Ons</span>
                  <strong>+{formatMoney(liveQuote.addonsSubtotal, liveQuote.currency)}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                <span>GST ({liveQuote.gstPercent ?? liveQuote.taxPercent ?? 12}%)</span>
                <strong>+{formatMoney(liveQuote.totalGst, liveQuote.currency)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #E2E8F0', fontSize: '14.5px', fontWeight: 800, color: '#0F172A' }}>
                <span>Live Total (incl. GST)</span>
                <span style={{ color: primaryColor }}>{quoting ? 'Updating…' : formatMoney(displayTotal, liveQuote.currency)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Primary Action Footer */}
        <div style={{ padding: '12px 16px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF' }}>
          <button
            type="button"
            onClick={handleConfirmSheet}
            style={{
              width: '100%',
              padding: '13px 16px',
              borderRadius: '12px',
              border: 'none',
              background: primaryColor,
              color: '#FFFFFF',
              fontSize: '14.5px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}
          >
            <span>Select {offering.title || offering.name}</span>
            <span>{formatMoney(displayTotal, offering.currency)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
