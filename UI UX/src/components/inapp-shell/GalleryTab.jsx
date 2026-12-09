import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Images,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowRight,
  Sparkles,
  ImageOff
} from 'lucide-react';

const PROPERTY_GROUP = 'Property & Surroundings';

function getGroupPillLabel(group) {
  if (group === PROPERTY_GROUP) return 'Property';
  return group;
}

export default function GalleryTab({
  experience = {},
  linkedProperty = null,
  offerings = [],
  galleryPhotos = [],
  domainCfg = {},
  isDarkCanvas = false,
  isMidToneCanvas = false,
  onOpenOfferingSheet,
  onGoToOfferings
}) {
  const primaryColor = experience.theme?.primaryColor || '#2F5219';
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [lightboxIdx, setLightboxIdx] = useState(null);
  const [brokenIds, setBrokenIds] = useState(() => new Set());
  const [loadedIds, setLoadedIds] = useState(() => new Set());
  const touchStartX = useRef(null);

  // Merge backend feed with client-side fallback when previewing an unsaved studio draft
  const allPhotos = useMemo(() => {
    const out = [];
    const seen = new Set();

    const pushItem = (item) => {
      const cleanUrl = typeof item?.url === 'string' ? item.url.trim() : '';
      if (!cleanUrl || seen.has(cleanUrl)) return;
      seen.add(cleanUrl);
      out.push({
        id: String(item.id || `gal_${out.length + 1}`),
        url: cleanUrl,
        caption: item.caption || '',
        alt: item.alt || item.caption || 'Photo',
        group: item.group || PROPERTY_GROUP,
        category: item.category || item.group || PROPERTY_GROUP,
        type: item.type || 'PROPERTY',
        offeringId: item.offeringId !== undefined && item.offeringId !== null ? item.offeringId : null,
        isPrimary: Boolean(item.isPrimary)
      });
    };

    if (Array.isArray(galleryPhotos) && galleryPhotos.length > 0) {
      galleryPhotos.forEach(pushItem);
      return out.filter((p) => !brokenIds.has(p.id));
    }

    // Fallback synthesis for local studio drafts without backend gallery data
    const cover = experience.theme?.coverImageUrl || linkedProperty?.coverImageUrl;
    if (cover) {
      pushItem({
        id: 'preview_cover',
        url: cover,
        caption: experience.name || linkedProperty?.name || 'Featured View',
        group: PROPERTY_GROUP,
        type: 'PROPERTY',
        isPrimary: true
      });
    }

    (Array.isArray(offerings) ? offerings : []).forEach((off) => {
      const name = off.title || off.name || 'Offering';
      const imgs = Array.isArray(off.images) && off.images.length > 0
        ? off.images
        : (off.primaryImageUrl ? [{ url: off.primaryImageUrl, caption: name, isPrimary: true }] : []);
      imgs.forEach((im, idx) => {
        const u = typeof im === 'string' ? im : (im?.url || im?.image_url || im?.media_url);
        pushItem({
          id: `preview_off_${off.id}_${idx}`,
          url: u,
          caption: (typeof im === 'object' && im?.caption) || name,
          group: name,
          category: name,
          type: 'OFFERING',
          offeringId: off.id,
          isPrimary: Boolean(im?.isPrimary)
        });
      });
    });

    return out.filter((p) => !brokenIds.has(p.id));
  }, [galleryPhotos, experience, linkedProperty, offerings, brokenIds]);

  const groupOrder = useMemo(() => {
    const ordered = [];
    const seen = new Set();
    if (allPhotos.some((p) => p.group === PROPERTY_GROUP)) {
      ordered.push(PROPERTY_GROUP);
      seen.add(PROPERTY_GROUP);
    }
    allPhotos.forEach((p) => {
      if (p.group && !seen.has(p.group)) {
        seen.add(p.group);
        ordered.push(p.group);
      }
    });
    return ordered;
  }, [allPhotos]);

  useEffect(() => {
    if (selectedGroup !== 'ALL' && !groupOrder.includes(selectedGroup)) {
      setSelectedGroup('ALL');
    }
  }, [selectedGroup, groupOrder]);

  const filteredPhotos = useMemo(() => {
    if (selectedGroup === 'ALL') return allPhotos;
    return allPhotos.filter((p) => p.group === selectedGroup);
  }, [allPhotos, selectedGroup]);

  const activePhoto = lightboxIdx !== null ? (filteredPhotos[lightboxIdx] || null) : null;

  useEffect(() => {
    if (lightboxIdx === null) return undefined;
    if (filteredPhotos.length === 0) {
      setLightboxIdx(null);
      return undefined;
    }
    if (lightboxIdx >= filteredPhotos.length) {
      setLightboxIdx(0);
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      else if (e.key === 'ArrowLeft' && filteredPhotos.length > 1) {
        setLightboxIdx((prev) => (prev > 0 ? prev - 1 : filteredPhotos.length - 1));
      } else if (e.key === 'ArrowRight' && filteredPhotos.length > 1) {
        setLightboxIdx((prev) => (prev < filteredPhotos.length - 1 ? prev + 1 : 0));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIdx, filteredPhotos.length]);

  const goPrev = (e) => {
    if (e) e.stopPropagation();
    if (filteredPhotos.length <= 1) return;
    setLightboxIdx((prev) => (prev > 0 ? prev - 1 : filteredPhotos.length - 1));
  };

  const goNext = (e) => {
    if (e) e.stopPropagation();
    if (filteredPhotos.length <= 1) return;
    setLightboxIdx((prev) => (prev < filteredPhotos.length - 1 ? prev + 1 : 0));
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null || filteredPhotos.length <= 1) return;
    const endX = e.changedTouches?.[0]?.clientX ?? null;
    if (endX === null) return;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) > 35) {
      e.stopPropagation();
      if (delta > 0) goPrev();
      else goNext();
    }
  };

  const resolveLinkedOffering = (photo) => {
    if (!photo) return null;
    if (photo.offeringId !== null && photo.offeringId !== undefined) {
      const byId = offerings.find(
        (o) =>
          String(o.id) === String(photo.offeringId) ||
          String(o.roomTypeId) === String(photo.offeringId) ||
          String(o.room_type_id) === String(photo.offeringId)
      );
      if (byId) return byId;
    }
    if (photo.group && photo.group !== PROPERTY_GROUP) {
      const byName = offerings.find(
        (o) => String(o.title || o.name || '').trim().toLowerCase() === String(photo.group).trim().toLowerCase()
      );
      if (byName) return byName;
    }
    return null;
  };

  const matchedOffering = resolveLinkedOffering(activePhoto);

  const markBroken = (photoId) => {
    setBrokenIds((prev) => {
      const next = new Set(prev);
      next.add(photoId);
      return next;
    });
  };

  const markLoaded = (photoId) => {
    setLoadedIds((prev) => {
      if (prev.has(photoId)) return prev;
      const next = new Set(prev);
      next.add(photoId);
      return next;
    });
  };

  // Preload first 4 visible images so initial tiles render fast without blank stalls
  useEffect(() => {
    if (typeof window === 'undefined' || !Array.isArray(filteredPhotos)) return;
    filteredPhotos.slice(0, 4).forEach((p) => {
      if (!p?.url) return;
      const preloader = new window.Image();
      preloader.onload = () => markLoaded(p.id);
      preloader.src = p.url;
    });
  }, [filteredPhotos]);

  const headerTitleColor = isDarkCanvas ? '#FFFFFF' : '#0F172A';
  const headerSubtitleColor = isDarkCanvas ? 'rgba(255,255,255,0.95)' : '#334155';
  const greenHeaderScrimStyle = isDarkCanvas && isMidToneCanvas
    ? { background: 'rgba(6, 78, 59, 0.78)', borderRadius: '12px', padding: '10px 12px' }
    : {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '20px' }}>
      <style>{`@keyframes survyaGalleryShimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`}</style>

      {/* Header Summary */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', ...greenHeaderScrimStyle }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: headerTitleColor }}>
            Photo Gallery
          </h2>
          <p style={{ margin: '2px 0 0 0', fontSize: '12px', fontWeight: 500, color: headerSubtitleColor }}>
            {allPhotos.length > 0
              ? `${allPhotos.length} verified photo${allPhotos.length === 1 ? '' : 's'} across spaces & ${(domainCfg.offeringsTabLabel || 'offerings').toLowerCase()}`
              : 'Visual tour & highlights'}
          </p>
        </div>
      </div>

      {/* Category Filter Pills */}
      {allPhotos.length > 0 && (
        <div
          style={{
            display: 'flex',
            gap: '7px',
            overflowX: 'auto',
            paddingBottom: '4px',
            scrollbarWidth: 'none'
          }}
        >
          <button
            type="button"
            onClick={() => setSelectedGroup('ALL')}
            style={{
              flexShrink: 0,
              padding: '6px 12px',
              borderRadius: '999px',
              border: selectedGroup === 'ALL' ? `1.5px solid ${primaryColor}` : '1px solid #E2E8F0',
              background: selectedGroup === 'ALL' ? primaryColor : '#FFFFFF',
              color: selectedGroup === 'ALL' ? '#FFFFFF' : '#475569',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            All ({allPhotos.length})
          </button>

          {groupOrder.map((grp) => {
            const active = selectedGroup === grp;
            return (
              <button
                key={grp}
                type="button"
                onClick={() => setSelectedGroup(grp)}
                style={{
                  flexShrink: 0,
                  padding: '6px 12px',
                  borderRadius: '999px',
                  border: active ? `1.5px solid ${primaryColor}` : '1px solid #E2E8F0',
                  background: active ? `${primaryColor}16` : '#FFFFFF',
                  color: active ? primaryColor : '#475569',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                {getGroupPillLabel(grp)}
              </button>
            );
          })}
        </div>
      )}

      {/* Photo Grid / Empty State */}
      {filteredPhotos.length === 0 ? (
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px dashed #CBD5E1',
            padding: '34px 18px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '14px',
              background: `${primaryColor}12`,
              color: primaryColor,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {allPhotos.length > 0 ? <ImageOff size={22} /> : <Images size={22} />}
          </div>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
              No photos available yet
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: '#64748B', lineHeight: 1.45 }}>
              Photos uploaded in the workspace gallery will appear here automatically.
            </p>
          </div>
          {onGoToOfferings && (
            <button
              type="button"
              onClick={onGoToOfferings}
              style={{
                marginTop: '4px',
                padding: '8px 14px',
                borderRadius: '10px',
                border: 'none',
                background: primaryColor,
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <span>Browse {domainCfg.offeringsTabLabel || 'Offerings'}</span>
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '10px'
          }}
        >
          {filteredPhotos.map((photo, idx) => {
            const pillLabel = getGroupPillLabel(photo.group);
            const isLoaded = loadedIds.has(photo.id);
            return (
              <button
                key={photo.id}
                type="button"
                onClick={() => setLightboxIdx(idx)}
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '4 / 3',
                  borderRadius: '14px',
                  overflow: 'hidden',
                  border: '1px solid #E2E8F0',
                  padding: 0,
                  margin: 0,
                  background: '#E2E8F0',
                  cursor: 'pointer',
                  textAlign: 'left',
                  boxShadow: '0 2px 8px rgba(15,23,42,0.06)'
                }}
              >
                {!isLoaded && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(90deg, #E2E8F0 25%, #F8FAFC 50%, #E2E8F0 75%)',
                      backgroundSize: '200% 100%',
                      animation: 'survyaGalleryShimmer 1.35s infinite linear'
                    }}
                  />
                )}
                <img
                  src={photo.url}
                  alt={photo.alt || photo.caption || pillLabel}
                  loading={idx < 4 ? 'eager' : 'lazy'}
                  decoding="async"
                  onLoad={() => markLoaded(photo.id)}
                  onError={() => markBroken(photo.id)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                    opacity: isLoaded ? 1 : 0,
                    transition: 'opacity 0.25s ease'
                  }}
                />

                {/* Top Category Chip */}
                <span
                  style={{
                    position: 'absolute',
                    top: '7px',
                    left: '7px',
                    maxWidth: 'calc(100% - 14px)',
                    padding: '3px 7px',
                    borderRadius: '999px',
                    background: 'rgba(15, 23, 42, 0.68)',
                    backdropFilter: 'blur(4px)',
                    color: '#FFFFFF',
                    fontSize: '10px',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {pillLabel}
                </span>

                {/* Bottom Caption Overlay */}
                {photo.caption && (
                  <div
                    style={{
                      position: 'absolute',
                      insetInline: 0,
                      bottom: 0,
                      padding: '18px 8px 7px 8px',
                      background: 'linear-gradient(180deg, rgba(15,23,42,0) 0%, rgba(15,23,42,0.82) 100%)',
                      color: '#FFFFFF',
                      fontSize: '11px',
                      fontWeight: 600,
                      lineHeight: 1.25,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {photo.caption}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Fullscreen Swipeable Lightbox Viewer */}
      {activePhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo lightbox viewer"
          onClick={() => setLightboxIdx(null)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(2, 6, 23, 0.96)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            userSelect: 'none'
          }}
        >
          {/* Lightbox Top Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '14px 16px',
              color: '#FFFFFF'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  background: 'rgba(255,255,255,0.14)',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  whiteSpace: 'nowrap'
                }}
              >
                {lightboxIdx + 1} / {filteredPhotos.length}
              </span>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#E2E8F0',
                  background: 'rgba(255,255,255,0.1)',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {getGroupPillLabel(activePhoto.group)}
              </span>
            </div>

            <button
              type="button"
              aria-label="Close lightbox"
              onClick={() => setLightboxIdx(null)}
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(255,255,255,0.12)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <X size={20} />
            </button>
          </div>

          {/* Center Image Stage + Prev / Next Arrows */}
          <div
            style={{
              flex: 1,
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 14px',
              minHeight: 0
            }}
          >
            {filteredPhotos.length > 1 && (
              <button
                type="button"
                aria-label="Previous photo"
                onClick={goPrev}
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(15, 23, 42, 0.72)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  zIndex: 2
                }}
              >
                <ChevronLeft size={22} />
              </button>
            )}

            <img
              src={activePhoto.url}
              alt={activePhoto.alt || activePhoto.caption || 'Gallery preview'}
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '100%',
                maxHeight: '68dvh',
                objectFit: 'contain',
                borderRadius: '10px',
                display: 'block'
              }}
            />

            {filteredPhotos.length > 1 && (
              <button
                type="button"
                aria-label="Next photo"
                onClick={goNext}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(15, 23, 42, 0.72)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  zIndex: 2
                }}
              >
                <ChevronRight size={22} />
              </button>
            )}
          </div>

          {/* Bottom Caption + 1-Tap View Offering CTA */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              padding: '14px 16px 20px 16px',
              background: 'linear-gradient(180deg, rgba(2,6,23,0) 0%, rgba(2,6,23,0.92) 35%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px'
            }}
          >
            {activePhoto.caption && (
              <div style={{ color: '#F8FAFC', fontSize: '13.5px', fontWeight: 600, textAlign: 'center', maxWidth: '400px' }}>
                {activePhoto.caption}
              </div>
            )}

            {matchedOffering && onOpenOfferingSheet && (
              <button
                type="button"
                onClick={() => {
                  setLightboxIdx(null);
                  onOpenOfferingSheet(matchedOffering);
                }}
                style={{
                  width: '100%',
                  maxWidth: '340px',
                  padding: '11px 16px',
                  borderRadius: '12px',
                  border: 'none',
                  background: primaryColor,
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '7px',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.35)'
                }}
              >
                <Sparkles size={15} />
                <span>View {matchedOffering.title || matchedOffering.name}</span>
                <ArrowRight size={15} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
