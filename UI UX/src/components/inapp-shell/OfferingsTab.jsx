import React, { useState, useMemo } from 'react';
import { Search, Share2, SlidersHorizontal, Check, Minus, Plus } from 'lucide-react';
import PhotoCarouselLightbox from '../inapp-runtime/PhotoCarouselLightbox';
import { formatMoney } from './domainConfig';

export default function OfferingsTab({
  experience = {},
  offerings = [],
  domainCfg = {},
  selectedOfferingId = null,
  selectedQuantities = {},
  onOpenOfferingSheet,
  onChangeOfferingQty,
  onQuickSelectOffering
}) {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState('ALL');
  const [copiedId, setCopiedId] = useState(null);

  const primaryColor = experience.theme?.primaryColor || '#2F5219';

  const { categories, categoryCounts } = useMemo(() => {
    const counts = {};
    const order = [];
    offerings.forEach((o) => {
      if (o.categoryName) {
        if (!counts[o.categoryName]) {
          counts[o.categoryName] = 0;
          order.push(o.categoryName);
        }
        counts[o.categoryName] += 1;
      }
    });
    return { categories: ['ALL', ...order], categoryCounts: counts };
  }, [offerings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return offerings.filter((o) => {
      if (activeCat !== 'ALL' && o.categoryName !== activeCat) return false;
      if (!q) return true;
      return (
        String(o.title || o.name || '').toLowerCase().includes(q) ||
        String(o.shortDescription || o.description || '').toLowerCase().includes(q)
      );
    });
  }, [offerings, search, activeCat]);

  const handleShare = async (e, item) => {
    e.stopPropagation();
    const title = item.title || item.name || experience.name || 'Offering';
    const price = formatMoney(item.price ?? item.basePrice ?? item.base_rate ?? 0, item.currency);
    const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/x/${experience.slug}` : '';
    const shareText = `${title} (${price} / ${domainCfg.unitSingular}) at ${experience.name || 'Concierge'} — ${shareUrl}`;

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title, text: shareText, url: shareUrl });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        setCopiedId(item.id);
        setTimeout(() => setCopiedId(null), 2000);
      }
    } catch (_) {
      try {
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
      } catch (_) {}
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '20px' }}>
      {/* Search & Category Pills */}
      <div style={{ position: 'relative' }}>
        <Search size={15} style={{ position: 'absolute', left: '12px', top: '11px', color: '#94A3B8' }} />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${(domainCfg.offeringsTabLabel || 'offerings').toLowerCase()}...`}
          style={{
            width: '100%',
            padding: '9px 12px 9px 36px',
            borderRadius: '12px',
            border: '1px solid #E2E8F0',
            background: '#FFFFFF',
            fontSize: '13.5px',
            boxSizing: 'border-box',
            outline: 'none'
          }}
        />
      </div>

      {categories.length > 1 && (
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCat(cat)}
              style={{
                flexShrink: 0,
                padding: '5px 12px',
                borderRadius: '999px',
                border: activeCat === cat ? `1px solid ${primaryColor}` : '1px solid #E2E8F0',
                background: activeCat === cat ? `${primaryColor}14` : '#FFFFFF',
                color: activeCat === cat ? primaryColor : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {cat === 'ALL' ? `All (${offerings.length})` : `${cat} (${categoryCounts[cat] || 0})`}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '28px 18px', textAlign: 'center', color: '#64748B', fontSize: '13px', border: '1px solid #E2E8F0' }}>
          {domainCfg.emptyOfferingsText}
        </div>
      ) : (
        filtered.map((item) => {
          const itemQty = Number(selectedQuantities[String(item.id)] || 0);
          const isSelected = itemQty > 0 || String(selectedOfferingId) === String(item.id);
          const price = Number(item.price ?? item.basePrice ?? item.base_rate ?? 0);
          const images = Array.isArray(item.images) && item.images.length > 0
            ? item.images
            : (item.primaryImageUrl ? [{ url: item.primaryImageUrl, caption: item.title || item.name }] : []);

          return (
            <div
              key={item.id}
              onClick={() => onOpenOfferingSheet(item)}
              style={{
                background: '#FFFFFF',
                borderRadius: '16px',
                border: isSelected ? `2px solid ${primaryColor}` : '1px solid #E2E8F0',
                overflow: 'hidden',
                boxShadow: '0 3px 12px rgba(15,23,42,0.05)',
                cursor: 'pointer'
              }}
            >
              <PhotoCarouselLightbox
                images={images}
                altFallback={item.title || item.name}
                height="185px"
                borderRadius="0px"
                soldOut={Boolean(item.isSoldOutToday)}
                overlayBadge={itemQty > 0 ? `${itemQty} Selected` : null}
              />

              <div style={{ padding: '12px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>
                      {item.title || item.name}
                    </h3>
                    {domainCfg.isStorefront && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                        {Array.isArray(item.variants) && item.variants.length > 0 && (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#EFF6FF', color: '#1D4ED8' }}>
                            {item.variants.length} {item.variants.length === 1 ? 'variant' : 'variants'}
                          </span>
                        )}
                        {item.stockQty !== undefined && (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: Number(item.stockQty) > 0 ? '#ECFDF5' : '#FEF2F2', color: Number(item.stockQty) > 0 ? '#065F46' : '#DC2626' }}>
                            {Number(item.stockQty) > 0 ? `${item.stockQty} in stock` : 'Out of stock'}
                          </span>
                        )}
                      </div>
                    )}
                    {(() => {
                      const desc =
                        item.shortDescription ||
                        item.short_description ||
                        item.description ||
                        [item.bed_type, item.view_type, item.max_occupancy ? `Up to ${item.max_occupancy} guests` : null]
                          .filter(Boolean)
                          .join(' • ');
                      return desc ? (
                        <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: '#475569', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {desc}
                        </p>
                      ) : null;
                    })()}
                  </div>

                  <button
                    type="button"
                    aria-label="Share offering"
                    onClick={(e) => handleShare(e, item)}
                    style={{
                      flexShrink: 0,
                      width: '34px',
                      height: '34px',
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      background: copiedId === item.id ? '#DCFCE7' : '#F8FAFC',
                      color: copiedId === item.id ? '#166534' : '#334155',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer'
                    }}
                  >
                    {copiedId === item.id ? <Check size={15} /> : <Share2 size={15} />}
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #F1F5F9' }}>
                  <div>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: primaryColor }}>
                      {formatMoney(price, item.currency)}
                      <span style={{ fontSize: '11.5px', fontWeight: 500, color: '#64748B' }}> / {domainCfg.unitSingular}</span>
                    </div>
                    {Number(item.gstPercent ?? item.taxRate ?? 0) > 0 && (
                      <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>+{Number(item.gstPercent ?? item.taxRate)}% GST applicable</div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => onOpenOfferingSheet(item)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '8px 11px',
                        borderRadius: '10px',
                        border: `1px solid ${primaryColor}40`,
                        background: `${primaryColor}0D`,
                        color: primaryColor,
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      <SlidersHorizontal size={13} />
                      <span>Customize</span>
                    </button>

                    {itemQty > 0 ? (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '4px 6px',
                          borderRadius: '10px',
                          background: primaryColor,
                          color: '#FFFFFF'
                        }}
                      >
                        <button
                          type="button"
                          aria-label={`Decrease ${item.title || item.name}`}
                          onClick={() => (onChangeOfferingQty ? onChangeOfferingQty(item, itemQty - 1) : onQuickSelectOffering?.(item))}
                          style={{ width: '24px', height: '24px', borderRadius: '7px', border: 'none', background: 'rgba(255,255,255,0.2)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <Minus size={13} />
                        </button>
                        <strong style={{ fontSize: '12.5px', minWidth: '16px', textAlign: 'center' }}>{itemQty}</strong>
                        <button
                          type="button"
                          aria-label={`Increase ${item.title || item.name}`}
                          onClick={() => (onChangeOfferingQty ? onChangeOfferingQty(item, itemQty + 1) : onQuickSelectOffering?.(item))}
                          style={{ width: '24px', height: '24px', borderRadius: '7px', border: 'none', background: 'rgba(255,255,255,0.2)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (onChangeOfferingQty ? onChangeOfferingQty(item, 1) : onQuickSelectOffering?.(item))}
                        style={{
                          padding: '8px 13px',
                          borderRadius: '10px',
                          border: 'none',
                          background: primaryColor,
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Plus size={13} />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
