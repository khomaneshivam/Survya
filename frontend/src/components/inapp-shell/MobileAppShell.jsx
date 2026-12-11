import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Compass,
  Images,
  Grid,
  CalendarCheck2,
  MessageCircle,
  ShoppingCart,
  Store,
  PackageCheck,
  ArrowRight,
  CheckCircle2,
  X
} from 'lucide-react';
import { resolveDomainShellConfig, formatMoney, isDarkColor, isMidToneColor } from './domainConfig';
import ExploreTab from './ExploreTab';
import GalleryTab from './GalleryTab';
import OfferingsTab from './OfferingsTab';
import StoreCartTab from './StoreCartTab';
import MyActivityTab from './MyActivityTab';
import ConciergeChatTab from './ConciergeChatTab';
import OfferingDetailBottomSheet from './OfferingDetailBottomSheet';
import CheckoutBottomSheet from './CheckoutBottomSheet';

function toLocalYmd(baseDate = new Date()) {
  const y = baseDate.getFullYear();
  const m = String(baseDate.getMonth() + 1).padStart(2, '0');
  const day = String(baseDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function MobileAppShell({
  slug = '',
  isPreview = false,
  demoMode = false,
  experience = {},
  linkedProperty = null,
  storeConfig = null,
  offerings = [],
  ratePlans = [],
  addOns = [],
  galleryPhotos = [],
  sessionToken = null,
  stateData = {},
  attribution = null,
  initialItemRef = '',
  onSwitchChannel,
  onSessionTokenUpdate
}) {
  const theme = experience.theme || {};
  const primaryColor = theme.primaryColor || '#2F5219';
  const secondaryColor = theme.secondaryColor || '#F8FAFC';
  const isDarkCanvas = isDarkColor(secondaryColor);
  const isMidToneCanvas = isMidToneColor(secondaryColor);

  const domainCfg = useMemo(
    () => resolveDomainShellConfig(experience, offerings),
    [experience, offerings]
  );

  const [activeTab, setActiveTab] = useState('explore'); // 'explore' | 'gallery' | 'offerings' | 'activity' | 'chat'
  const [liveGalleryPhotos, setLiveGalleryPhotos] = useState(() => (Array.isArray(galleryPhotos) ? galleryPhotos : []));
  const [activeNegotiation, setActiveNegotiation] = useState(null);

  useEffect(() => {
    setLiveGalleryPhotos(Array.isArray(galleryPhotos) ? galleryPhotos : []);
  }, [galleryPhotos]);

  // Refresh unified gallery live when switching to Gallery tab (reflects #inventory/#catalog edits without republish)
  useEffect(() => {
    if (activeTab !== 'gallery' || isPreview || !slug) return undefined;
    let active = true;
    fetch(`/api/v1/public/x/${slug}/gallery`)
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.success && Array.isArray(data.galleryPhotos)) {
          setLiveGalleryPhotos(data.galleryPhotos);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [activeTab, isPreview, slug]);

  const todayStr = useMemo(() => toLocalYmd(new Date()), []);

  // Free date selection from today onwards (no hardcoded 2-day preset; ignore stale past state dates)
  const defaultDates = useMemo(() => {
    const rawIn = String(stateData?.check_in_date || stateData?.check_in || '').slice(0, 10);
    const rawOut = String(stateData?.check_out_date || stateData?.check_out || '').slice(0, 10);
    const validIn = /^\d{4}-\d{2}-\d{2}$/.test(rawIn) && rawIn >= todayStr ? rawIn : '';
    const validOut = validIn && /^\d{4}-\d{2}-\d{2}$/.test(rawOut) && rawOut >= validIn ? rawOut : '';
    return {
      checkIn: validIn,
      checkOut: validOut
    };
  }, [stateData?.check_in_date, stateData?.check_out_date, todayStr]);

  const [checkIn, setCheckIn] = useState(defaultDates.checkIn);
  const [checkOut, setCheckOut] = useState(defaultDates.checkOut);
  const [quantity, setQuantity] = useState(Math.max(1, Number(stateData?.quantity || stateData?.rooms || 1)));
  const [adults, setAdults] = useState(Math.max(1, Number(stateData?.number_of_guests || stateData?.adults || 2)));

  const [selectedItems, setSelectedItems] = useState(() => {
    if (stateData?.selectedItemId && offerings.length > 0) {
      const found = offerings.find((o) => String(o.id) === String(stateData.selectedItemId));
      if (found) {
        return [{
          offering: found,
          quantity: Math.max(1, Number(stateData?.quantity || stateData?.rooms || 1)),
          ratePlanId: ratePlans[0]?.id || null,
          mealPlan: ratePlans[0]?.meal_plan || null
        }];
      }
    }
    return [];
  });
  const selectedOffering = selectedItems[0]?.offering || null;
  const totalSelectedUnits = useMemo(
    () => selectedItems.reduce((sum, entry) => sum + Math.max(1, Number(entry.quantity || 1)), 0),
    [selectedItems]
  );
  const selectedQuantities = useMemo(() => {
    const map = {};
    selectedItems.forEach((entry) => {
      const k = String(entry.offering.id);
      map[k] = (map[k] || 0) + Math.max(1, Number(entry.quantity || 1));
    });
    return map;
  }, [selectedItems]);
  const [selectedRatePlanId, setSelectedRatePlanId] = useState(ratePlans[0]?.id || null);
  const [selectedMealPlan, setSelectedMealPlan] = useState(ratePlans[0]?.meal_plan || null);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState([]);
  const [liveQuote, setLiveQuote] = useState(null);

  // Slide-up bottom sheets & confirmation banner
  const [sheetOffering, setSheetOffering] = useState(null);
  const [deepLinkVariantRef, setDeepLinkVariantRef] = useState('');
  const deepLinkAppliedRef = useRef(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // GBP Product / Room deep link (/x/:slug?item=<id_or_sku>) -> open Rooms/Catalog & matching item sheet once loaded
  useEffect(() => {
    if (deepLinkAppliedRef.current) return;
    const ref = String(initialItemRef || '').trim();
    if (!ref || !Array.isArray(offerings) || offerings.length === 0) return;

    const cleanNumericRef = ref.replace(/^room_/i, '');
    const lowerRef = ref.toLowerCase();
    let matchedVariant = '';
    const found = offerings.find((o) => {
      if (
        String(o.id ?? '').toLowerCase() === lowerRef ||
        String(o.roomTypeId ?? '').toLowerCase() === lowerRef ||
        String(o.room_type_id ?? '').toLowerCase() === lowerRef ||
        String(o.sku ?? '').toLowerCase() === lowerRef ||
        (cleanNumericRef && String(o.roomTypeId ?? o.room_type_id ?? '') === cleanNumericRef)
      ) {
        return true;
      }
      const vars = Array.isArray(o.variants) ? o.variants : [];
      const hitVar = vars.find(
        (v) =>
          String(v.sku ?? '').toLowerCase() === lowerRef ||
          String(v.variantSku ?? '').toLowerCase() === lowerRef ||
          String(v.id ?? '').toLowerCase() === lowerRef ||
          String(v.variantId ?? '').toLowerCase() === lowerRef
      );
      if (hitVar) {
        matchedVariant = String(hitVar.sku || hitVar.id || hitVar.variantId || '');
        return true;
      }
      return false;
    });

    if (found) {
      deepLinkAppliedRef.current = true;
      setActiveTab('offerings');
      setDeepLinkVariantRef(matchedVariant);
      setSheetOffering(found);
    }
  }, [initialItemRef, offerings]);
  const [bookingBanner, setBookingBanner] = useState(null);
  const [activityRefreshNonce, setActivityRefreshNonce] = useState(0);

  useEffect(() => {
    if (selectedItems.length === 0 && stateData?.selectedItemId && offerings.length > 0) {
      const found = offerings.find((o) => String(o.id) === String(stateData.selectedItemId));
      if (found) {
        setSelectedItems([{
          offering: found,
          quantity: Math.max(1, Number(stateData?.quantity || stateData?.rooms || 1)),
          ratePlanId: selectedRatePlanId,
          mealPlan: selectedMealPlan
        }]);
      }
    }
  }, [stateData?.selectedItemId, offerings.length]);

  const handleSetOfferingQty = (item, nextQty, extras = {}) => {
    if (!item) return;
    const qtyNum = Math.max(0, Math.min(99, Number(nextQty || 0)));
    const keyMatches = (entry) => String(entry.offering.id) === String(item.id) &&
      String(entry.offering.variantId || '') === String(item.variantId || '');
    setSelectedItems((prev) => {
      const idx = prev.findIndex(keyMatches);
      if (qtyNum === 0) {
        if (idx === -1) return prev;
        return prev.filter((_, i) => i !== idx);
      }
      if (idx >= 0) {
        return prev.map((e, i) => (i === idx
          ? {
              ...e,
              offering: { ...e.offering, ...item },
              quantity: qtyNum,
              ratePlanId: extras.ratePlanId !== undefined ? extras.ratePlanId : e.ratePlanId,
              mealPlan: extras.mealPlan !== undefined ? extras.mealPlan : e.mealPlan
            }
          : e));
      }
      return [
        ...prev,
        {
          offering: item,
          quantity: qtyNum,
          ratePlanId: extras.ratePlanId !== undefined ? extras.ratePlanId : selectedRatePlanId,
          mealPlan: extras.mealPlan !== undefined ? extras.mealPlan : selectedMealPlan
        }
      ];
    });
  };

  // Keep sticky quote bar synced live whenever dates/selected items/plan/add-ons update
  useEffect(() => {
    if (selectedItems.length === 0 || !slug) {
      setLiveQuote(null);
      return undefined;
    }
    const itemsPayload = selectedItems.map((entry) => ({
      offeringId: entry.offering.id,
      itemId: entry.offering.id,
      catalogItemId: entry.offering.id,
      variantId: entry.offering.variantId || undefined,
      variantSku: entry.offering.variantSku || undefined,
      roomTypeId: entry.offering.roomTypeId || entry.offering.room_type_id || undefined,
      title: entry.offering.title || entry.offering.name,
      quantity: entry.quantity,
      ratePlanId: entry.ratePlanId || selectedRatePlanId || undefined,
      mealPlan: entry.mealPlan || selectedMealPlan || undefined
    }));

    if (isPreview) {
      const nights = domainCfg.calendarMode === 'RANGE' && checkIn && checkOut && checkOut > checkIn
        ? Math.max(1, Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000))
        : 1;
      const itemsSub = selectedItems.reduce((sum, entry) => {
        const base = Number(entry.offering.price ?? entry.offering.basePrice ?? 0);
        return sum + base * (domainCfg.calendarMode === 'RANGE' ? nights : 1) * entry.quantity;
      }, 0);
      const addonsSub = addOns
        .filter((a) => selectedAddOnIds.includes(a.id))
        .reduce((sum, a) => sum + Number(a.price || 0), 0);
      const sub = itemsSub + addonsSub;
      const gstPct = Number(selectedItems[0]?.offering?.gstPercent ?? selectedItems[0]?.offering?.taxRate ?? (domainCfg.isStorefront ? 0 : 12));
      const gst = Math.round(((sub * gstPct) / 100) * 100) / 100;
      setLiveQuote({
        nights,
        totalQuantity: totalSelectedUnits,
        itemsSubtotal: itemsSub,
        addonsSubtotal: addonsSub,
        netSubtotal: sub,
        gstPercent: gstPct,
        totalGst: gst,
        grandTotal: Math.round((sub + gst) * 100) / 100,
        currency: selectedItems[0]?.offering?.currency || 'INR'
      });
      return undefined;
    }

    let active = true;
    fetch(`/api/v1/public/x/${slug}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offeringId: selectedItems[0].offering.id,
        itemId: selectedItems[0].offering.id,
        variantId: selectedItems[0].offering.variantId || undefined,
        roomTypeId: selectedItems[0].offering.roomTypeId || selectedItems[0].offering.room_type_id || undefined,
        items: itemsPayload,
        checkIn: checkIn || undefined,
        checkOut: checkOut || undefined,
        quantity: totalSelectedUnits,
        adults,
        ratePlanId: selectedRatePlanId || undefined,
        mealPlan: selectedMealPlan || undefined,
        addOns: selectedAddOnIds.map((id) => ({ addonId: id, id, quantity: 1 })),
        negotiationId: activeNegotiation?.negotiationId || undefined
      })
    })
      .then((r) => r.json())
      .then((res) => {
        if (active && res?.success && res.quote) {
          setLiveQuote(res.quote);
        }
      })
      .catch(() => {});

    return () => { active = false; };
  }, [
    JSON.stringify(selectedItems.map((e) => [e.offering.id, e.offering.variantId || null, e.quantity, e.ratePlanId])),
    slug,
    isPreview,
    checkIn,
    checkOut,
    adults,
    selectedRatePlanId,
    selectedMealPlan,
    JSON.stringify(selectedAddOnIds),
    activeNegotiation?.negotiationId
  ]);

  const handleApplySheetSelection = ({ offering, quantity: nextQty = 1, ratePlanId: rpId, mealPlan: mp, addOnIds: aIds }) => {
    setSelectedRatePlanId(rpId);
    setSelectedMealPlan(mp);
    setSelectedAddOnIds(aIds || []);
    handleSetOfferingQty(offering, nextQty, { ratePlanId: rpId, mealPlan: mp });
  };

  const handleQuickSelectOffering = (item) => {
    const existingQty = selectedQuantities[String(item.id)] || 0;
    handleSetOfferingQty(item, existingQty > 0 ? existingQty : 1);
  };

  const handleBookingCompleted = (result) => {
    setCheckoutOpen(false);
    setSelectedItems([]);
    setSelectedAddOnIds([]);
    if (result?.sessionToken) {
      onSessionTokenUpdate?.(result.sessionToken);
    }
    setActivityRefreshNonce((n) => n + 1);
    setBookingBanner({
      referenceCode: result?.referenceCode || 'CONFIRMED',
      receiptUrl: result?.receiptUrl || null
    });
    setActiveTab('activity');
  };

  const nightsCount = liveQuote?.nights || (
    checkIn && checkOut && checkOut > checkIn
      ? Math.max(1, Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000))
      : 1
  );

  const showStickyQuote = Boolean(
    selectedItems.length > 0 &&
    activeTab !== 'cart' &&
    (activeTab === 'explore' || activeTab === 'gallery' || activeTab === 'offerings')
  );
  const quoteTotal = liveQuote?.grandTotal ?? selectedItems.reduce(
    (sum, entry) => sum + Number(entry.offering.price ?? entry.offering.basePrice ?? 0) * entry.quantity,
    0
  );
  const stickyTitleSummary = selectedItems.length > 1
    ? `${selectedItems.length} ${domainCfg.itemPluralLabel || (domainCfg.domain === 'HOSPITALITY' ? 'room types' : 'items')} (${totalSelectedUnits} ${domainCfg.quantityLabel})`
    : selectedOffering
      ? `${selectedOffering.title || selectedOffering.name}${selectedItems[0].quantity > 1 ? ` ×${selectedItems[0].quantity}` : ''}`
      : '';

  const tabs = domainCfg.isStorefront
    ? [
        { id: 'explore', label: domainCfg.exploreTabLabel || 'Shop', icon: Store },
        { id: 'offerings', label: domainCfg.offeringsTabLabel || 'Categories', icon: Grid },
        { id: 'cart', label: totalSelectedUnits > 0 ? `Cart (${totalSelectedUnits})` : 'Cart', icon: ShoppingCart },
        { id: 'activity', label: domainCfg.activityTabLabel || 'My Orders', icon: PackageCheck },
        { id: 'chat', label: 'Chat', icon: MessageCircle }
      ]
    : [
        { id: 'explore', label: 'Explore', icon: Compass },
        { id: 'gallery', label: 'Gallery', icon: Images },
        { id: 'offerings', label: domainCfg.offeringsTabLabel || 'Offerings', icon: Grid },
        { id: 'activity', label: domainCfg.activityTabLabel || 'My Activity', icon: CalendarCheck2 },
        { id: 'chat', label: 'Chat', icon: MessageCircle }
      ];

  return (
    <div style={{ minHeight: isPreview ? '100%' : '100dvh', height: isPreview ? '100%' : undefined, width: '100%', background: '#E2E8F0', display: 'flex', justifyContent: 'center', overflowX: 'hidden', transform: isPreview ? 'translateZ(0)' : undefined }}>
      <div
        style={{
          width: '100%',
          maxWidth: '430px',
          minHeight: isPreview ? '100%' : '100dvh',
          height: isPreview ? '100%' : undefined,
          background: secondaryColor,
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          boxShadow: '0 0 36px rgba(15,23,42,0.14)',
          overflowX: 'hidden',
          overflowY: isPreview ? 'auto' : undefined
        }}
      >
        {/* Top Mobile Shell Bar */}
        <header style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: 'rgba(255,255,255,0.94)',
          backdropFilter: 'blur(8px)',
          borderBottom: '1px solid #E2E8F0',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            {(theme.logoUrl || linkedProperty?.logoUrl) && (
              <img
                src={theme.logoUrl || linkedProperty?.logoUrl}
                alt="Brand logo"
                style={{ width: '28px', height: '28px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0 }}
              />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {experience.name || 'Concierge'}
              </div>
              {demoMode && (
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#D97706' }}>DEMO PREVIEW MODE</div>
              )}
            </div>
          </div>

          {onSwitchChannel && (
            <button
              type="button"
              onClick={() => onSwitchChannel('WHATSAPP')}
              style={{
                flexShrink: 0,
                padding: '5px 10px',
                borderRadius: '999px',
                border: '1px solid #BBF7D0',
                background: '#F0FDF4',
                color: '#166534',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              WhatsApp ↗
            </button>
          )}
        </header>

        {/* Booking Confirmation Toast */}
        {bookingBanner && (
          <div style={{ margin: '10px 14px 0 14px', padding: '10px 12px', borderRadius: '12px', background: '#DCFCE7', border: '1px solid #86EFAC', color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '12.5px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
              <span>
                Confirmed <strong>{bookingBanner.referenceCode}</strong>! Details synced cleanly.
              </span>
            </div>
            <button
              type="button"
              aria-label="Dismiss confirmation"
              onClick={() => setBookingBanner(null)}
              style={{ border: 'none', background: 'transparent', color: '#166534', cursor: 'pointer', padding: '2px' }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Scrollable Tab Viewport */}
        <main
          style={{
            flex: 1,
            padding: '14px',
            paddingBottom: showStickyQuote ? '146px' : '84px',
            boxSizing: 'border-box'
          }}
        >
          {activeTab === 'explore' && (
            <ExploreTab
              slug={slug}
              isPreview={isPreview}
              experience={experience}
              linkedProperty={linkedProperty}
              storeConfig={storeConfig}
              offerings={offerings}
              domainCfg={domainCfg}
              checkIn={checkIn}
              checkOut={checkOut}
              quantity={totalSelectedUnits || quantity}
              adults={adults}
              selectedOfferingId={selectedOffering?.id || null}
              selectedQuantities={selectedQuantities}
              isDarkCanvas={isDarkCanvas}
              isMidToneCanvas={isMidToneCanvas}
              onChangeOfferingQty={handleSetOfferingQty}
              onChangeDates={({ checkIn: ci, checkOut: co }) => {
                setCheckIn(ci);
                setCheckOut(co);
              }}
              onChangeQuantity={setQuantity}
              onChangeAdults={setAdults}
              onOpenOfferingSheet={(item) => setSheetOffering(item)}
              onGoToOfferings={() => setActiveTab('offerings')}
            />
          )}

          {activeTab === 'gallery' && (
            <GalleryTab
              experience={experience}
              linkedProperty={linkedProperty}
              offerings={offerings}
              galleryPhotos={liveGalleryPhotos}
              domainCfg={domainCfg}
              isDarkCanvas={isDarkCanvas}
              isMidToneCanvas={isMidToneCanvas}
              onOpenOfferingSheet={(item) => setSheetOffering(item)}
              onGoToOfferings={() => setActiveTab('offerings')}
            />
          )}

          {activeTab === 'offerings' && (
            <OfferingsTab
              experience={experience}
              offerings={offerings}
              domainCfg={domainCfg}
              selectedOfferingId={selectedOffering?.id || null}
              selectedQuantities={selectedQuantities}
              onOpenOfferingSheet={(item) => setSheetOffering(item)}
              onChangeOfferingQty={handleSetOfferingQty}
              onQuickSelectOffering={handleQuickSelectOffering}
            />
          )}

          {activeTab === 'cart' && domainCfg.isStorefront && (
            <StoreCartTab
              slug={slug}
              isPreview={isPreview}
              sessionToken={sessionToken}
              experience={experience}
              storeConfig={storeConfig}
              stateData={stateData}
              attribution={attribution}
              selectedItems={selectedItems}
              onChangeItemQty={handleSetOfferingQty}
              onGoToCatalog={() => setActiveTab('offerings')}
              onOrderCompleted={handleBookingCompleted}
            />
          )}

          {activeTab === 'activity' && (
            <MyActivityTab
              slug={slug}
              sessionToken={sessionToken}
              experience={experience}
              linkedProperty={linkedProperty}
              domainCfg={domainCfg}
              refreshNonce={activityRefreshNonce}
              onGoToChat={() => setActiveTab('chat')}
            />
          )}

          {activeTab === 'chat' && (
            <ConciergeChatTab
              experience={experience}
              sessionToken={sessionToken}
              slug={slug}
              primaryColor={primaryColor}
              businessPhone={linkedProperty?.phone || null}
            />
          )}
        </main>

        {/* Sticky Floating Quote Bar (above Bottom Nav) */}
        {showStickyQuote && (
          <div
            style={{
              position: 'fixed',
              bottom: '64px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'calc(100% - 24px)',
              maxWidth: '406px',
              zIndex: 40,
              background: '#0F172A',
              color: '#FFFFFF',
              borderRadius: '14px',
              padding: '10px 12px',
              boxShadow: '0 8px 24px rgba(15,23,42,0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              boxSizing: 'border-box'
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.78)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {stickyTitleSummary} ·{' '}
                {domainCfg.calendarMode === 'RANGE'
                  ? (checkIn && checkOut
                      ? `${nightsCount} ${nightsCount === 1 ? domainCfg.unitSingular : domainCfg.unitPlural}`
                      : (checkIn ? `From ${checkIn} (pick check-out)` : 'Select dates'))
                  : (checkIn ? checkIn : `${totalSelectedUnits} ${domainCfg.quantityLabel}`)}
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800 }}>
                {formatMoney(quoteTotal, selectedOffering?.currency)} <span style={{ fontSize: '10.5px', fontWeight: 500, color: '#94A3B8' }}>incl. GST</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => (domainCfg.isStorefront ? setActiveTab('cart') : setCheckoutOpen(true))}
              style={{
                flexShrink: 0,
                padding: '9px 14px',
                borderRadius: '10px',
                border: 'none',
                background: primaryColor,
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <span>{domainCfg.isStorefront ? 'View Cart' : 'Review & Book'}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        )}

        {/* Sticky 5-Tab Bottom Navigation Bar */}
        <nav
          aria-label="Mobile experience navigation"
          style={{
            position: 'fixed',
            bottom: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: '100%',
            maxWidth: '430px',
            height: '58px',
            zIndex: 45,
            background: '#FFFFFF',
            borderTop: '1px solid #E2E8F0',
            display: 'grid',
            gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
            boxSizing: 'border-box'
          }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '2px',
                  cursor: 'pointer',
                  color: active ? primaryColor : '#64748B',
                  fontWeight: active ? 800 : 600,
                  fontSize: '10.5px',
                  lineHeight: 1.1,
                  padding: '4px 2px',
                  minWidth: 0
                }}
              >
                <Icon size={17} strokeWidth={active ? 2.4 : 1.9} />
                <span
                  style={{
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: '100%'
                  }}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Slide-Up Offering Details / Rate Plan / Add-On Sheet */}
        <OfferingDetailBottomSheet
          isOpen={Boolean(sheetOffering)}
          offering={sheetOffering}
          initialVariantRef={deepLinkVariantRef}
          experience={experience}
          ratePlans={ratePlans}
          addOns={addOns}
          slug={slug}
          isPreview={isPreview}
          sessionToken={sessionToken}
          onSessionTokenUpdate={onSessionTokenUpdate}
          domainCfg={domainCfg}
          checkIn={checkIn}
          checkOut={checkOut}
          todayStr={todayStr}
          onChangeDates={({ checkIn: ci, checkOut: co }) => {
            if (ci !== undefined) setCheckIn(ci);
            if (co !== undefined) setCheckOut(co);
          }}
          quantity={sheetOffering ? (selectedQuantities[String(sheetOffering.id)] || 1) : 1}
          initialSelectedQty={sheetOffering ? (selectedQuantities[String(sheetOffering.id)] || 0) : 0}
          adults={adults}
          selectedRatePlanId={selectedRatePlanId}
          selectedAddOnIds={selectedAddOnIds}
          activeNegotiation={activeNegotiation}
          onNegotiationApplied={(neg) => setActiveNegotiation(neg)}
          onClose={() => { setSheetOffering(null); setDeepLinkVariantRef(''); }}
          onApplySelection={handleApplySheetSelection}
        />

        {/* Slide-Up Checkout Confirmation Sheet */}
        <CheckoutBottomSheet
          isOpen={checkoutOpen}
          experience={experience}
          slug={slug}
          isPreview={isPreview}
          sessionToken={sessionToken}
          stateData={stateData}
          attribution={attribution}
          selectedOffering={selectedOffering}
          selectedItems={selectedItems}
          onChangeItemQty={(offeringObj, nextQty) => handleSetOfferingQty(offeringObj, nextQty)}
          quote={liveQuote}
          domainCfg={domainCfg}
          checkIn={checkIn}
          checkOut={checkOut}
          todayStr={todayStr}
          onChangeDates={({ checkIn: ci, checkOut: co }) => {
            if (ci !== undefined) setCheckIn(ci);
            if (co !== undefined) setCheckOut(co);
          }}
          quantity={totalSelectedUnits || quantity}
          adults={adults}
          ratePlanId={selectedRatePlanId}
          mealPlan={selectedMealPlan}
          addOnIds={selectedAddOnIds}
          onClose={() => setCheckoutOpen(false)}
          onBookingCompleted={handleBookingCompleted}
        />
      </div>
    </div>
  );
}
