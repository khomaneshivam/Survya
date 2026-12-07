import React, { useState, useMemo } from 'react';
import {
  MapPin,
  ShieldCheck,
  Clock,
  ChevronRight,
  CheckCircle2,
  Star,
  Search,
  Truck
} from 'lucide-react';
import VisualAvailabilityCalendar from './VisualAvailabilityCalendar';
import { formatMoney } from './domainConfig';

export default function ExploreTab({
  slug,
  isPreview = false,
  experience = {},
  linkedProperty = null,
  storeConfig = null,
  offerings = [],
  domainCfg = {},
  checkIn,
  checkOut,
  quantity,
  adults,
  selectedOfferingId,
  selectedQuantities = {},
  isDarkCanvas = false,
  isMidToneCanvas = false,
  onChangeOfferingQty,
  onChangeDates,
  onChangeQuantity,
  onChangeAdults,
  onOpenOfferingSheet,
  onGoToOfferings
}) {
  const [storeSearch, setStoreSearch] = useState('');
  const theme = experience.theme || {};
  const primaryColor = theme.primaryColor || storeConfig?.brandColor || '#2F5219';
  const accentColor = theme.accentColor || '#15803D';
  const coverUrl = theme.coverImageUrl || storeConfig?.bannerUrl || linkedProperty?.coverImageUrl || offerings[0]?.primaryImageUrl || '';
  const logoUrl = theme.logoUrl || storeConfig?.logoUrl || linkedProperty?.logoUrl || '';
  const trustBadges = Array.isArray(theme.trustBadges) && theme.trustBadges.length > 0
    ? theme.trustBadges
    : (domainCfg.isStorefront
      ? ['Verified Store', storeConfig?.allowCod !== false ? 'COD & UPI Available' : 'Fast Online Checkout', 'GST Invoice']
      : ['Instant Confirmation', 'Best Direct Rate', 'WhatsApp Concierge']);

  const displayedOfferings = useMemo(() => {
    if (!domainCfg.isStorefront || !storeSearch.trim()) return offerings;
    const q = storeSearch.trim().toLowerCase();
    return offerings.filter((o) =>
      String(o.title || o.name || '').toLowerCase().includes(q) ||
      String(o.sku || '').toLowerCase().includes(q) ||
      String(o.brand || '').toLowerCase().includes(q) ||
      String(o.categoryName || '').toLowerCase().includes(q)
    );
  }, [offerings, storeSearch, domainCfg.isStorefront]);
  const facilities = Array.isArray(linkedProperty?.facilities) ? linkedProperty.facilities : [];
  const policies = Array.isArray(linkedProperty?.policies) ? linkedProperty.policies : [];
  const rawCity = String(linkedProperty?.city || '').trim();
  const rawState = String(linkedProperty?.state || '').trim();
  const locationLabel = linkedProperty?.locationLabel
    || (rawCity && rawState && rawCity.toLowerCase().includes(rawState.toLowerCase()) ? rawCity : [rawCity, rawState].filter(Boolean).join(', '))
    || linkedProperty?.address
    || theme.location
    || '';
  const headingTextColor = isDarkCanvas ? '#FFFFFF' : '#0F172A';
  const subtitleTextColor = isDarkCanvas ? 'rgba(255,255,255,0.95)' : '#334155';
  const greenHeaderScrimStyle = isDarkCanvas && isMidToneCanvas
    ? { background: 'rgba(6, 78, 59, 0.78)', borderRadius: '12px', padding: '9px 12px' }
    : {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingBottom: '20px' }}>
      {/* Hero Cover Banner */}
      <div style={{ position: 'relative', borderRadius: '18px', overflow: 'hidden', background: `linear-gradient(135deg, ${primaryColor} 0%, #0F172A 100%)`, minHeight: '190px', boxShadow: '0 8px 24px rgba(15,23,42,0.12)' }}>
        {coverUrl && (
          <img
            src={coverUrl}
            alt={experience.name || 'Experience cover'}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        )}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.38) 45%, rgba(0,0,0,0.86) 100%)' }} />

        <div style={{ position: 'relative', zIndex: 2, padding: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '190px', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(255,255,255,0.95)', backdropFilter: 'blur(6px)', padding: '4px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, color: '#0F172A' }}>
              <Star size={12} fill="#F59E0B" color="#F59E0B" />
              <span>{domainCfg.isStorefront ? 'Official Online Store' : 'Official Direct Concierge'}</span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px' }}>
            {logoUrl && (
              <img
                src={logoUrl}
                alt="Logo"
                style={{ width: '48px', height: '48px', borderRadius: '12px', objectFit: 'cover', border: '2px solid rgba(255,255,255,0.9)', background: '#FFFFFF', flexShrink: 0 }}
              />
            )}
            <div style={{ minWidth: 0, color: '#FFFFFF' }}>
              <h1 style={{ margin: 0, fontSize: '18.5px', fontWeight: 800, lineHeight: 1.2, color: '#FFFFFF', textShadow: '0 2px 6px rgba(0,0,0,0.55)' }}>
                {experience.name || linkedProperty?.name || 'Welcome'}
              </h1>
              {locationLabel && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px', fontSize: '12px', fontWeight: 600, color: 'rgba(255,255,255,0.94)', textShadow: '0 1px 4px rgba(0,0,0,0.45)' }}>
                  <MapPin size={12} style={{ color: '#FFFFFF', flexShrink: 0 }} />
                  <span>{locationLabel}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Trust Badge Horizontal Strip */}
      <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
        {trustBadges.map((badge, idx) => (
          <div
            key={`${badge}_${idx}`}
            style={{
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 11px',
              borderRadius: '999px',
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#1E293B',
              boxShadow: '0 1px 3px rgba(15,23,42,0.04)'
            }}
          >
            <ShieldCheck size={13} color={accentColor} />
            <span>{badge}</span>
          </div>
        ))}
      </div>

      {/* Free Shipping Progress Strip & Product Search for Storefronts */}
      {domainCfg.isStorefront && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {storeConfig?.freeShippingThreshold !== null && storeConfig?.freeShippingThreshold !== undefined && (
            <div style={{
              padding: '9px 12px',
              borderRadius: '12px',
              background: '#ECFDF5',
              border: '1px solid #A7F3D0',
              color: '#065F46',
              fontSize: '12px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <Truck size={15} style={{ flexShrink: 0 }} />
              <span>Free shipping on orders above {formatMoney(storeConfig.freeShippingThreshold, storeConfig.currency || 'INR')}</span>
            </div>
          )}
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: '12px', top: '11px', color: '#94A3B8' }} />
            <input
              type="text"
              value={storeSearch}
              onChange={(e) => setStoreSearch(e.target.value)}
              placeholder="Search products, brands, or SKUs..."
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                fontSize: '13px',
                boxSizing: 'border-box',
                outline: 'none'
              }}
            />
          </div>
        </div>
      )}

      {/* Visual Availability Calendar + Steppers */}
      {domainCfg.calendarMode !== 'NONE' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', gap: '8px', ...greenHeaderScrimStyle }}>
            <h2 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800, color: headingTextColor }}>
              {domainCfg.calendarMode === 'RANGE' ? 'Check Live Availability' : 'Choose Date & Quantity'}
            </h2>
            {linkedProperty?.checkInTime && (
              <span style={{ fontSize: '11px', fontWeight: 600, color: subtitleTextColor, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Clock size={11} style={{ color: subtitleTextColor }} /> In {linkedProperty.checkInTime} · Out {linkedProperty.checkOutTime}
              </span>
            )}
          </div>
          <VisualAvailabilityCalendar
            slug={slug}
            isPreview={isPreview}
            mode={domainCfg.calendarMode}
            selectedOfferingId={selectedOfferingId}
            checkIn={checkIn}
            checkOut={checkOut}
            quantity={quantity}
            adults={adults}
            showGuestStepper={domainCfg.showGuestStepper}
            quantityLabel={domainCfg.quantityLabel}
            guestLabel={domainCfg.guestLabel}
            primaryColor={primaryColor}
            onChangeDates={onChangeDates}
            onChangeQuantity={onChangeQuantity}
            onChangeAdults={onChangeAdults}
          />
        </div>
      )}

      {/* Popular Offerings Strip */}
      {displayedOfferings.length > 0 && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', gap: '8px', ...greenHeaderScrimStyle }}>
            <h2 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800, color: headingTextColor }}>
              {domainCfg.isStorefront ? 'Featured Products' : `Popular ${domainCfg.offeringsTabLabel}`}
            </h2>
            <button
              type="button"
              onClick={onGoToOfferings}
              style={{
                border: isDarkCanvas ? '1px solid rgba(255,255,255,0.3)' : 'none',
                borderRadius: '999px',
                padding: isDarkCanvas ? '3px 9px' : '0',
                background: isDarkCanvas ? 'rgba(255,255,255,0.16)' : 'transparent',
                color: isDarkCanvas ? '#FFFFFF' : primaryColor,
                fontSize: '12.5px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '2px',
                cursor: 'pointer'
              }}
            >
              <span>View All ({offerings.length})</span>
              <ChevronRight size={14} />
            </button>
          </div>

          <div style={{ display: 'flex', gap: '12px', overflowX: 'auto', paddingBottom: '6px', scrollSnapType: 'x mandatory' }}>
            {displayedOfferings.slice(0, 8).map((item) => {
              const price = Number(item.price ?? item.basePrice ?? item.base_rate ?? 0);
              const imgUrl = item.primaryImageUrl || item.images?.[0]?.url || item.images?.[0] || '';
              const itemQty = Number(selectedQuantities[String(item.id)] || 0);
              return (
                <div
                  key={item.id}
                  onClick={() => onOpenOfferingSheet(item)}
                  style={{
                    flex: '0 0 210px',
                    scrollSnapAlign: 'start',
                    textAlign: 'left',
                    background: '#FFFFFF',
                    borderRadius: '14px',
                    border: (itemQty > 0 || String(selectedOfferingId) === String(item.id)) ? `2px solid ${primaryColor}` : '1px solid #E2E8F0',
                    overflow: 'hidden',
                    padding: 0,
                    cursor: 'pointer',
                    boxShadow: '0 2px 10px rgba(15,23,42,0.05)'
                  }}
                >
                  <div style={{ height: '115px', background: '#F1F5F9', position: 'relative' }}>
                    {imgUrl && (
                      <img src={imgUrl} alt={item.title || item.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    )}
                    {itemQty > 0 && (
                      <span style={{ position: 'absolute', top: '6px', right: '6px', fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: primaryColor, color: '#FFFFFF' }}>
                        ×{itemQty} added
                      </span>
                    )}
                  </div>
                  <div style={{ padding: '10px' }}>
                    <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.title || item.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px', gap: '6px' }}>
                      <div style={{ fontSize: '12px', color: '#475569' }}>
                        <strong style={{ color: primaryColor }}>{formatMoney(price, item.currency)}</strong> / {domainCfg.unitSingular}
                      </div>
                      {onChangeOfferingQty && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onChangeOfferingQty(item, itemQty + 1);
                          }}
                          style={{
                            border: 'none',
                            borderRadius: '7px',
                            padding: '4px 8px',
                            background: `${primaryColor}15`,
                            color: primaryColor,
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          {itemQty > 0 ? '+1' : '+ Add'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Facilities & Business Highlights Grid */}
      {(facilities.length > 0 || policies.length > 0) && (
        <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '14px' }}>
          <h2 style={{ margin: '0 0 10px 0', fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
            Highlights &amp; Policies
          </h2>
          {facilities.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginBottom: policies.length > 0 ? '12px' : 0 }}>
              {facilities.slice(0, 8).map((f, idx) => (
                <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#334155' }}>
                  <CheckCircle2 size={13} color={primaryColor} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                </div>
              ))}
            </div>
          )}
          {policies.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: facilities.length > 0 ? '10px' : 0, borderTop: facilities.length > 0 ? '1px solid #F1F5F9' : 'none' }}>
              {policies.slice(0, 3).map((p, idx) => (
                <div key={idx} style={{ fontSize: '11.5px', color: '#475569', lineHeight: 1.4 }}>
                  <strong style={{ color: '#0F172A' }}>{p.title}:</strong> {p.content}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
