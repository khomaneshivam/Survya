import React, { useState, useEffect, useMemo } from 'react';
import {
  Compass,
  Grid,
  CalendarCheck2,
  MessageCircle,
  ArrowRight,
  CheckCircle2,
  X
} from 'lucide-react';
import { resolveDomainShellConfig, formatMoney } from './domainConfig';
import ExploreTab from './ExploreTab';
import OfferingsTab from './OfferingsTab';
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
  offerings = [],
  ratePlans = [],
  addOns = [],
  sessionToken = null,
  stateData = {},
  onSwitchChannel,
  onSessionTokenUpdate
}) {
  const theme = experience.theme || {};
  const primaryColor = theme.primaryColor || '#2F5219';
  const secondaryColor = theme.secondaryColor || '#F8FAFC';

  const domainCfg = useMemo(
    () => resolveDomainShellConfig(experience, offerings),
    [experience, offerings]
  );

  const [activeTab, setActiveTab] = useState('explore'); // 'explore' | 'offerings' | 'activity' | 'chat'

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

  const [selectedOffering, setSelectedOffering] = useState(() => {
    if (stateData?.selectedItemId && offerings.length > 0) {
      return offerings.find((o) => String(o.id) === String(stateData.selectedItemId)) || null;
    }
    return null;
  });
  const [selectedRatePlanId, setSelectedRatePlanId] = useState(ratePlans[0]?.id || null);
  const [selectedMealPlan, setSelectedMealPlan] = useState(ratePlans[0]?.meal_plan || null);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState([]);
  const [liveQuote, setLiveQuote] = useState(null);

  // Slide-up bottom sheets & confirmation banner
  const [sheetOffering, setSheetOffering] = useState(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [bookingBanner, setBookingBanner] = useState(null);
  const [activityRefreshNonce, setActivityRefreshNonce] = useState(0);

  useEffect(() => {
    if (!selectedOffering && stateData?.selectedItemId && offerings.length > 0) {
      const found = offerings.find((o) => String(o.id) === String(stateData.selectedItemId));
      if (found) setSelectedOffering(found);
    }
  }, [stateData?.selectedItemId, offerings.length]);

  // Keep sticky quote bar synced live whenever dates/qty/offering/plan/add-ons update
  useEffect(() => {
    if (!selectedOffering || !slug) {
      setLiveQuote(null);
      return undefined;
    }
    if (isPreview) {
      const base = Number(selectedOffering.price ?? selectedOffering.basePrice ?? 0);
      const nights = checkIn && checkOut && checkOut > checkIn
        ? Math.max(1, Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000))
        : 1;
      const addonsSub = addOns
        .filter((a) => selectedAddOnIds.includes(a.id))
        .reduce((sum, a) => sum + Number(a.price || 0), 0);
      const sub = base * nights * quantity + addonsSub;
      const gstPct = Number(selectedOffering.taxRate || 12);
      const gst = Math.round(((sub * gstPct) / 100) * 100) / 100;
      setLiveQuote({
        nights,
        itemsSubtotal: base * nights * quantity,
        addonsSubtotal: addonsSub,
        netSubtotal: sub,
        gstPercent: gstPct,
        totalGst: gst,
        grandTotal: Math.round((sub + gst) * 100) / 100,
        currency: selectedOffering.currency || 'INR'
      });
      return undefined;
    }

    let active = true;
    fetch(`/api/v1/public/x/${slug}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offeringId: selectedOffering.id,
        roomTypeId: selectedOffering.roomTypeId || selectedOffering.room_type_id || undefined,
        checkIn: checkIn || undefined,
        checkOut: checkOut || undefined,
        quantity,
        adults,
        ratePlanId: selectedRatePlanId || undefined,
        mealPlan: selectedMealPlan || undefined,
        addOns: selectedAddOnIds.map((id) => ({ addonId: id, id, quantity: 1 }))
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
    selectedOffering?.id,
    slug,
    isPreview,
    checkIn,
    checkOut,
    quantity,
    adults,
    selectedRatePlanId,
    selectedMealPlan,
    JSON.stringify(selectedAddOnIds)
  ]);

  const handleApplySheetSelection = ({ offering, ratePlanId: rpId, mealPlan: mp, addOnIds: aIds, quote: q }) => {
    setSelectedOffering(offering);
    setSelectedRatePlanId(rpId);
    setSelectedMealPlan(mp);
    setSelectedAddOnIds(aIds || []);
    if (q) setLiveQuote(q);
  };

  const handleQuickSelectOffering = (item) => {
    setSelectedOffering(item);
    setActiveTab('offerings');
  };

  const handleBookingCompleted = (result) => {
    setCheckoutOpen(false);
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

  const showStickyQuote = Boolean(selectedOffering && (activeTab === 'explore' || activeTab === 'offerings'));
  const quoteTotal = liveQuote?.grandTotal ?? Number(selectedOffering?.price ?? selectedOffering?.basePrice ?? 0);

  const tabs = [
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'offerings', label: domainCfg.offeringsTabLabel || 'Offerings', icon: Grid },
    { id: 'activity', label: domainCfg.activityTabLabel || 'My Activity', icon: CalendarCheck2 },
    { id: 'chat', label: 'Chat', icon: MessageCircle }
  ];

  return (
    <div style={{ minHeight: '100dvh', width: '100%', background: '#E2E8F0', display: 'flex', justifyContent: 'center', overflowX: 'hidden' }}>
      <div
        style={{
          width: '100%',
          maxWidth: '430px',
          minHeight: '100dvh',
          background: secondaryColor,
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          boxShadow: '0 0 36px rgba(15,23,42,0.14)',
          overflowX: 'hidden'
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
              offerings={offerings}
              domainCfg={domainCfg}
              checkIn={checkIn}
              checkOut={checkOut}
              quantity={quantity}
              adults={adults}
              selectedOfferingId={selectedOffering?.id || null}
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

          {activeTab === 'offerings' && (
            <OfferingsTab
              experience={experience}
              offerings={offerings}
              domainCfg={domainCfg}
              selectedOfferingId={selectedOffering?.id || null}
              onOpenOfferingSheet={(item) => setSheetOffering(item)}
              onQuickSelectOffering={handleQuickSelectOffering}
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
                {selectedOffering.title || selectedOffering.name} ·{' '}
                {domainCfg.calendarMode === 'RANGE'
                  ? (checkIn && checkOut
                      ? `${nightsCount} ${nightsCount === 1 ? domainCfg.unitSingular : domainCfg.unitPlural}`
                      : (checkIn ? `From ${checkIn} (pick check-out)` : 'Select dates'))
                  : (checkIn ? checkIn : `${quantity} ${domainCfg.quantityLabel}`)}
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800 }}>
                {formatMoney(quoteTotal, selectedOffering.currency)} <span style={{ fontSize: '10.5px', fontWeight: 500, color: '#94A3B8' }}>incl. GST</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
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
              <span>Review &amp; Book</span>
              <ArrowRight size={14} />
            </button>
          </div>
        )}

        {/* Sticky 4-Tab Bottom Navigation Bar */}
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
            gridTemplateColumns: 'repeat(4, 1fr)',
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
                  gap: '3px',
                  cursor: 'pointer',
                  color: active ? primaryColor : '#64748B',
                  fontWeight: active ? 800 : 600,
                  fontSize: '11px',
                  padding: 0
                }}
              >
                <Icon size={18} strokeWidth={active ? 2.4 : 1.9} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Slide-Up Offering Details / Rate Plan / Add-On Sheet */}
        <OfferingDetailBottomSheet
          isOpen={Boolean(sheetOffering)}
          offering={sheetOffering}
          experience={experience}
          ratePlans={ratePlans}
          addOns={addOns}
          slug={slug}
          isPreview={isPreview}
          domainCfg={domainCfg}
          checkIn={checkIn}
          checkOut={checkOut}
          todayStr={todayStr}
          onChangeDates={({ checkIn: ci, checkOut: co }) => {
            if (ci !== undefined) setCheckIn(ci);
            if (co !== undefined) setCheckOut(co);
          }}
          quantity={quantity}
          adults={adults}
          selectedRatePlanId={selectedRatePlanId}
          selectedAddOnIds={selectedAddOnIds}
          onClose={() => setSheetOffering(null)}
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
          selectedOffering={selectedOffering}
          quote={liveQuote}
          domainCfg={domainCfg}
          checkIn={checkIn}
          checkOut={checkOut}
          todayStr={todayStr}
          onChangeDates={({ checkIn: ci, checkOut: co }) => {
            if (ci !== undefined) setCheckIn(ci);
            if (co !== undefined) setCheckOut(co);
          }}
          quantity={quantity}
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
