import React, { useState, useEffect } from 'react';
import { X, Check, Minus, Plus, Tag, CheckCircle2, Clock } from 'lucide-react';
import PhotoCarouselLightbox from '../inapp-runtime/PhotoCarouselLightbox';
import { formatMoney } from './domainConfig';

const MEAL_PLAN_PCT_MAP = { EP: 0, CP: 15, MAP: 35, AP: 50 };

function getMealPlanNightlySurcharge(rp, basePrice) {
  if (!rp) return 0;
  if (rp.daily_surcharge !== undefined && rp.daily_surcharge !== null) return Number(rp.daily_surcharge);
  if (rp.surcharge_amount !== undefined && rp.surcharge_amount !== null) return Number(rp.surcharge_amount);
  const code = String(rp.code || rp.meal_plan || 'EP').toUpperCase();
  const pct = rp.surcharge_pct !== undefined && rp.surcharge_pct !== null
    ? Number(rp.surcharge_pct)
    : (MEAL_PLAN_PCT_MAP[code] ?? 0);
  if (!pct || !basePrice) return 0;
  return Math.round(Number(basePrice) * (pct / 100));
}

export default function OfferingDetailBottomSheet({
  isOpen = false,
  offering = null,
  initialVariantRef = '',
  experience = {},
  ratePlans = [],
  addOns = [],
  slug = '',
  isPreview = false,
  sessionToken = null,
  onSessionTokenUpdate,
  domainCfg = {},
  checkIn,
  checkOut,
  quantity = 1,
  initialSelectedQty = 0,
  adults = 2,
  selectedRatePlanId = null,
  selectedAddOnIds = [],
  activeNegotiation = null,
  onNegotiationApplied,
  onClose,
  onApplySelection
}) {
  const [mounted, setMounted] = useState(false);
  const [sheetQty, setSheetQty] = useState(Math.max(1, Number(quantity || 1)));
  const [ratePlanId, setRatePlanId] = useState(selectedRatePlanId || ratePlans[0]?.id || null);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [addonIds, setAddonIds] = useState(selectedAddOnIds || []);
  const [liveQuote, setLiveQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);

  // Rate discussion inline state
  const [showRateForm, setShowRateForm] = useState(false);
  const [offerRate, setOfferRate] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);
  const [offerResult, setOfferResult] = useState(null);
  const [offerError, setOfferError] = useState('');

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
    setSheetQty(Math.max(1, Number(initialSelectedQty || quantity || 1)));
    setRatePlanId(selectedRatePlanId || ratePlans[0]?.id || null);
    const vars = Array.isArray(offering.variants) ? offering.variants : [];
    const deepRef = String(initialVariantRef || '').trim().toLowerCase();
    const matchedVar = deepRef
      ? vars.find(
          (v) =>
            String(v.sku ?? '').toLowerCase() === deepRef ||
            String(v.variantSku ?? '').toLowerCase() === deepRef ||
            String(v.id ?? '').toLowerCase() === deepRef ||
            String(v.variantId ?? '').toLowerCase() === deepRef
        )
      : null;
    setSelectedVariant(matchedVar || vars.find((v) => Number(v.stock ?? v.stockSummary?.available ?? 1) > 0) || vars[0] || null);
    setAddonIds(Array.isArray(selectedAddOnIds) ? selectedAddOnIds : []);
    setShowRateForm(false);
    setOfferError('');
    setOfferNote('');
    const baseNum = Number(offering.price ?? offering.basePrice ?? 0);
    setOfferRate(baseNum > 0 ? String(Math.round(baseNum * 0.9)) : '');
    if (activeNegotiation && String(activeNegotiation.offeringId) === String(offering.id)) {
      setOfferResult(activeNegotiation);
    } else {
      setOfferResult(null);
    }
  }, [isOpen, offering?.id]);

  const stayNights = (domainCfg.calendarMode === 'RANGE' && checkIn && checkOut && checkOut > checkIn)
    ? Math.max(1, Math.round((new Date(`${checkOut}T00:00:00`) - new Date(`${checkIn}T00:00:00`)) / 86400000))
    : 1;

  const activeNegId = (offerResult?.status === 'AUTO_APPROVED' || offerResult?.status === 'APPROVED')
    ? offerResult.negotiationId
    : (activeNegotiation && String(activeNegotiation.offeringId) === String(offering?.id) ? activeNegotiation.negotiationId : undefined);

  // Live quote recalculation on plan / add-on / variant / quantity change
  useEffect(() => {
    if (!isOpen || !offering || !slug) return undefined;
    const activeVariantId = selectedVariant?.variantId || selectedVariant?.id || null;
    if (isPreview) {
      const base = Number(selectedVariant?.price ?? selectedVariant?.selling_price ?? offering.price ?? offering.basePrice ?? 0);
      const chosenPlan = ratePlans.find((rp) => String(rp.id) === String(ratePlanId));
      const planSurcharge = getMealPlanNightlySurcharge(chosenPlan, base);
      const nights = domainCfg.calendarMode === 'RANGE' ? stayNights : 1;
      const addonsSub = addOns
        .filter((a) => addonIds.includes(a.id))
        .reduce((sum, a) => sum + Number(a.price || 0), 0);
      const sub = (base + planSurcharge) * nights * sheetQty + addonsSub;
      const gstPct = Number(offering.gstPercent ?? offering.taxRate ?? (domainCfg.isStorefront ? 0 : 12));
      const gst = Math.round(((sub * gstPct) / 100) * 100) / 100;
      setLiveQuote({
        nights,
        itemsSubtotal: (base + planSurcharge) * nights * sheetQty,
        addonsSubtotal: addonsSub,
        netSubtotal: sub,
        gstPercent: gstPct,
        totalGst: gst,
        grandTotal: Math.round((sub + gst) * 100) / 100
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
        itemId: offering.id,
        variantId: activeVariantId || undefined,
        roomTypeId: offering.roomTypeId || offering.room_type_id || undefined,
        checkIn: checkIn || undefined,
        checkOut: checkOut || undefined,
        quantity: sheetQty,
        adults,
        ratePlanId: ratePlanId || undefined,
        mealPlan: chosenPlan?.meal_plan || undefined,
        addOns: chosenAddons,
        negotiationId: activeNegId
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
  }, [isOpen, offering?.id, selectedVariant?.variantId, selectedVariant?.id, slug, isPreview, checkIn, checkOut, stayNights, sheetQty, adults, ratePlanId, JSON.stringify(addonIds), activeNegId]);

  if (!isOpen || !offering) return null;

  const images = Array.isArray(offering.images) && offering.images.length > 0
    ? offering.images
    : (offering.primaryImageUrl ? [{ url: offering.primaryImageUrl, caption: offering.title || offering.name }] : []);

  const toggleAddon = (id) => {
    setAddonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmSheet = () => {
    const effectiveOffering = selectedVariant
      ? {
          ...offering,
          variantId: selectedVariant.variantId || selectedVariant.id,
          variantSku: selectedVariant.sku,
          variantTitle: selectedVariant.name || selectedVariant.title,
          price: Number(selectedVariant.price ?? selectedVariant.selling_price ?? offering.price ?? 0)
        }
      : offering;
    onApplySelection?.({
      offering: effectiveOffering,
      quantity: sheetQty,
      ratePlanId,
      mealPlan: ratePlans.find((rp) => String(rp.id) === String(ratePlanId))?.meal_plan || null,
      addOnIds: addonIds,
      quote: liveQuote
    });
    onClose?.();
  };

  const handleSubmitRateRequest = async (e) => {
    e.preventDefault();
    setOfferError('');
    const numOffer = Number(offerRate);
    if (!numOffer || numOffer <= 0) {
      setOfferError('Please enter a valid target rate per night.');
      return;
    }

    if (isPreview) {
      const baseNum = Number(offering.price ?? offering.basePrice ?? 0);
      const floor = Number(offering.minFloorPrice ?? Math.round(baseNum * 0.9));
      const approved = numOffer >= floor;
      const mockRes = {
        success: true,
        status: approved ? 'AUTO_APPROVED' : 'PENDING_HOST_REVIEW',
        negotiationId: 999,
        offeringId: offering.id,
        approvedFinalPrice: approved ? numOffer : null,
        message: approved
          ? 'Special rate locked for 30 mins'
          : 'Sent to the resort manager for quick review'
      };
      setOfferResult(mockRes);
      if (approved) onNegotiationApplied?.(mockRes);
      return;
    }

    setSubmittingOffer(true);
    try {
      const res = await fetch(`/api/v1/public/x/${slug}/negotiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: sessionToken || undefined,
          offeringId: offering.id,
          roomTypeId: offering.roomTypeId || offering.room_type_id || undefined,
          quantity: sheetQty,
          customerOfferPrice: numOffer,
          notes: offerNote.trim() || undefined,
          basePrice: offering.price ?? offering.basePrice ?? undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setOfferError(data.message || 'Unable to submit rate request right now.');
        return;
      }
      if (data.sessionToken) {
        onSessionTokenUpdate?.(data.sessionToken);
      }
      const enriched = { ...data, offeringId: offering.id };
      setOfferResult(enriched);
      if (data.status === 'AUTO_APPROVED') {
        onNegotiationApplied?.(enriched);
      }
    } catch (err) {
      setOfferError(err?.message || 'Network error sending rate request.');
    } finally {
      setSubmittingOffer(false);
    }
  };

  const canDiscussRate = Boolean(
    experience?.features?.enableRateDiscussion &&
    (offering?.allowRateDiscussion || offering?.allow_rate_discussion || offering?.allowRateNegotiation)
  );

  const displayTotal = liveQuote?.grandTotal ?? Number(offering.price ?? offering.basePrice ?? 0);
  const displayNights = domainCfg.calendarMode === 'RANGE'
    ? Math.max(Number(liveQuote?.nights || 1), stayNights)
    : Number(liveQuote?.nights || 1);
  const displayNightUnit = displayNights === 1
    ? (domainCfg.unitSingular || 'night')
    : (domainCfg.unitPlural || 'nights');
  const baseUnitRate = Number(offering.price ?? offering.basePrice ?? 0);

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

          {/* E-Commerce Variant Selector (Size / Color / SKU / Live Stock) */}
          {Array.isArray(offering.variants) && offering.variants.length > 0 && (
            <div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                Select Variant / Option
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {offering.variants.map((v) => {
                  const vid = v.variantId || v.id || v.sku;
                  const activeVid = selectedVariant?.variantId || selectedVariant?.id || selectedVariant?.sku;
                  const isSel = String(vid) === String(activeVid);
                  const availStock = v.stock ?? v.stockSummary?.available ?? null;
                  const soldOut = availStock !== null && Number(availStock) <= 0;
                  return (
                    <button
                      key={vid}
                      type="button"
                      disabled={soldOut}
                      onClick={() => setSelectedVariant(v)}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: isSel ? `2px solid ${primaryColor}` : '1px solid #CBD5E1',
                        background: soldOut ? '#F1F5F9' : (isSel ? `${primaryColor}12` : '#FFFFFF'),
                        color: soldOut ? '#94A3B8' : '#0F172A',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: soldOut ? 'not-allowed' : 'pointer'
                      }}
                    >
                      {v.name || v.title || v.sku} · {formatMoney(v.price ?? v.selling_price ?? offering.price, offering.currency)}
                      {availStock !== null && (
                        <span style={{ marginLeft: '6px', fontSize: '10.5px', color: soldOut ? '#DC2626' : '#059669' }}>
                          {soldOut ? '(Out of Stock)' : `(${availStock} left)`}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity Stepper for Multi-Room / Multi-Unit */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                Select {domainCfg.quantityLabel || 'Quantity'}
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                Add 1 or more of this option to your booking
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setSheetQty((q) => Math.max(1, q - 1))}
                style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <Minus size={14} />
              </button>
              <strong style={{ fontSize: '14px', minWidth: '20px', textAlign: 'center', color: '#0F172A' }}>{sheetQty}</strong>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setSheetQty((q) => Math.min(20, q + 1))}
                style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          {/* Meal / Rate Plan Selector */}
          {ratePlans.length > 0 && (
            <div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                Select Rate / Meal Plan
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {ratePlans.map((rp) => {
                  const selected = String(rp.id) === String(ratePlanId);
                  const surcharge = getMealPlanNightlySurcharge(rp, baseUnitRate);
                  const surchargeLabel = surcharge > 0
                    ? `+${formatMoney(surcharge, offering.currency)}/${domainCfg.unitSingular || 'night'}`
                    : 'Included';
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
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                          <span>{rp.name} {rp.meal_plan ? `(${rp.meal_plan})` : ''}</span>
                          <span style={{ fontSize: '11.5px', fontWeight: 700, color: surcharge > 0 ? primaryColor : '#475569' }}>
                            · {surchargeLabel}
                          </span>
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

          {/* Request Better Rate / Group Quote Panel (when enabled by property + experience) */}
          {canDiscussRate && (
            <div style={{ borderRadius: '12px', border: `1px solid ${primaryColor}35`, background: `${primaryColor}08`, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {!showRateForm && !offerResult && (
                <button
                  type="button"
                  onClick={() => setShowRateForm(true)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    cursor: 'pointer',
                    color: primaryColor,
                    fontSize: '12.5px',
                    fontWeight: 700
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Tag size={14} /> Request Better Rate / Group Quote
                  </span>
                  <span style={{ fontSize: '11px', textDecoration: 'underline' }}>Make Offer</span>
                </button>
              )}

              {showRateForm && !offerResult && (
                <form onSubmit={handleSubmitRateRequest} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <strong style={{ fontSize: '12.5px', color: '#0F172A' }}>
                      Request Better Rate ({offering.title || offering.name})
                    </strong>
                    <button
                      type="button"
                      onClick={() => setShowRateForm(false)}
                      style={{ border: 'none', background: 'none', color: '#64748B', fontSize: '11.5px', cursor: 'pointer' }}
                    >
                      Cancel
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: '8px' }}>
                    <input
                      type="number"
                      min="1"
                      required
                      value={offerRate}
                      onChange={(e) => setOfferRate(e.target.value)}
                      placeholder="Target ₹ / night"
                      style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', background: '#FFFFFF' }}
                    />
                    <input
                      type="text"
                      value={offerNote}
                      onChange={(e) => setOfferNote(e.target.value)}
                      placeholder="Optional note (e.g. group stay)"
                      style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', background: '#FFFFFF' }}
                    />
                  </div>
                  {offerError && (
                    <div style={{ fontSize: '11.5px', color: '#DC2626', fontWeight: 600 }}>{offerError}</div>
                  )}
                  <button
                    type="submit"
                    disabled={submittingOffer}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      background: primaryColor,
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: submittingOffer ? 'wait' : 'pointer'
                    }}
                  >
                    {submittingOffer ? 'Checking Rate...' : 'Submit Rate Request'}
                  </button>
                </form>
              )}

              {offerResult && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: offerResult.status === 'AUTO_APPROVED' ? '#166534' : '#92400E'
                }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    {offerResult.status === 'AUTO_APPROVED' ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                    {offerResult.message || (offerResult.status === 'AUTO_APPROVED'
                      ? 'Special rate locked for 30 mins'
                      : 'Sent to the resort manager for quick review')}
                  </span>
                  {offerResult.approvedFinalPrice && (
                    <span>{formatMoney(offerResult.approvedFinalPrice, offering.currency)}/{domainCfg.unitSingular || 'night'}</span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Calculated Breakdown Preview */}
          {liveQuote && (
            <div style={{ background: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '12px', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                <span>
                  {domainCfg.calendarMode === 'RANGE'
                    ? `Subtotal (${displayNights} ${displayNightUnit} × ${sheetQty})`
                    : `Subtotal (${sheetQty} ${sheetQty === 1 ? (domainCfg.unitSingular || 'item') : (domainCfg.unitPlural || 'items')})`}
                </span>
                <strong>{formatMoney(liveQuote.itemsSubtotal ?? liveQuote.netSubtotal, liveQuote.currency)}</strong>
              </div>
              {Number(liveQuote.negotiatedSavings || 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#166534', fontWeight: 600 }}>
                  <span>Special Approved Rate Savings</span>
                  <strong>-{formatMoney(liveQuote.negotiatedSavings, liveQuote.currency)}</strong>
                </div>
              )}
              {Number(liveQuote.addonsSubtotal || 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                  <span>Selected Add-Ons</span>
                  <strong>+{formatMoney(liveQuote.addonsSubtotal, liveQuote.currency)}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                <span>GST ({liveQuote.gstPercent ?? liveQuote.taxPercent ?? offering.gstPercent ?? offering.taxRate ?? (domainCfg.isStorefront ? 0 : 12)}%)</span>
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
            <span>
              {domainCfg.isStorefront
                ? (initialSelectedQty > 0 ? `Update Cart (${sheetQty})` : `Add to Cart · ${sheetQty} × ${selectedVariant?.title || offering.title || offering.name}`)
                : (initialSelectedQty > 0 ? `Update ${sheetQty} × ${offering.title || offering.name}` : `Add ${sheetQty} × ${offering.title || offering.name}`)}
            </span>
            <span>{formatMoney(displayTotal, offering.currency)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
