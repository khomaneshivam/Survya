import React, { useState, useRef, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, X, Image as ImageIcon } from 'lucide-react';

/**
 * Shared swipeable multi-image carousel + full-screen lightbox component
 * Used on /x/:slug offering cards (CatalogExplorerScreen) & detail screens (ItemDetailScreen).
 */
export default function PhotoCarouselLightbox({
  images = [],
  altFallback = 'Offering photo',
  height = '180px',
  borderRadius = '12px',
  enableLightbox = true,
  overlayBadge = null,
  soldOut = false
}) {
  const normalizedImages = (Array.isArray(images) ? images : [])
    .map((im) => (typeof im === 'string' ? { url: im } : im))
    .filter((im) => im && (im.url || im.media_url || im.image_url))
    .map((im) => ({
      url: im.url || im.media_url || im.image_url,
      caption: im.caption || im.alt || altFallback
    }));

  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const touchStartX = useRef(null);

  useEffect(() => {
    if (activeIdx >= normalizedImages.length) {
      setActiveIdx(0);
    }
  }, [normalizedImages.length, activeIdx]);

  useEffect(() => {
    if (!lightboxOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      else if (e.key === 'ArrowLeft' && normalizedImages.length > 1) {
        setActiveIdx((prev) => (prev > 0 ? prev - 1 : normalizedImages.length - 1));
      } else if (e.key === 'ArrowRight' && normalizedImages.length > 1) {
        setActiveIdx((prev) => (prev < normalizedImages.length - 1 ? prev + 1 : 0));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, normalizedImages.length]);

  const current = normalizedImages[activeIdx] || normalizedImages[0] || null;

  const goPrev = (e) => {
    if (e) e.stopPropagation();
    if (normalizedImages.length <= 1) return;
    setActiveIdx((prev) => (prev > 0 ? prev - 1 : normalizedImages.length - 1));
  };

  const goNext = (e) => {
    if (e) e.stopPropagation();
    if (normalizedImages.length <= 1) return;
    setActiveIdx((prev) => (prev < normalizedImages.length - 1 ? prev + 1 : 0));
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null || normalizedImages.length <= 1) return;
    const endX = e.changedTouches?.[0]?.clientX ?? null;
    if (endX === null) return;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) > 32) {
      e.stopPropagation();
      if (delta > 0) goPrev();
      else goNext();
    }
  };

  return (
    <>
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        style={{
          width: '100%',
          height,
          borderRadius,
          overflow: 'hidden',
          position: 'relative',
          backgroundColor: '#f1f5f9',
          userSelect: 'none'
        }}
      >
        {current?.url ? (
          <img
            src={current.url}
            alt={current.caption || altFallback}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }}>
            <ImageIcon size={32} />
          </div>
        )}

        {/* Prev / Next Navigation Arrows */}
        {normalizedImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous photo"
              style={{
                position: 'absolute',
                left: '8px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                backgroundColor: 'rgba(15, 23, 42, 0.58)',
                color: '#ffffff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                backdropFilter: 'blur(4px)',
                zIndex: 2
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next photo"
              style={{
                position: 'absolute',
                right: '8px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                backgroundColor: 'rgba(15, 23, 42, 0.58)',
                color: '#ffffff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                backdropFilter: 'blur(4px)',
                zIndex: 2
              }}
            >
              <ChevronRight size={16} />
            </button>
          </>
        )}

        {/* Top-right Zoom Lightbox Button */}
        {enableLightbox && current?.url && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(true);
            }}
            aria-label="Open full-screen photo gallery"
            style={{
              position: 'absolute',
              top: '8px',
              right: '8px',
              backgroundColor: 'rgba(15, 23, 42, 0.62)',
              color: '#ffffff',
              border: 'none',
              padding: '4px 8px',
              borderRadius: '10px',
              backdropFilter: 'blur(4px)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              zIndex: 2
            }}
          >
            <Maximize2 size={11} />
            <span>{normalizedImages.length > 1 ? `${activeIdx + 1}/${normalizedImages.length}` : 'Zoom'}</span>
          </button>
        )}

        {overlayBadge}

        {/* Carousel Indicator Dots */}
        {normalizedImages.length > 1 && (
          <div
            style={{
              position: 'absolute',
              bottom: '8px',
              left: 0,
              right: 0,
              display: 'flex',
              justifyContent: 'center',
              gap: '5px',
              zIndex: 2
            }}
          >
            {normalizedImages.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`View photo ${idx + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIdx(idx);
                }}
                style={{
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  width: idx === activeIdx ? '16px' : '6px',
                  height: '6px',
                  borderRadius: '3px',
                  backgroundColor: idx === activeIdx ? '#ffffff' : 'rgba(255,255,255,0.45)',
                  transition: 'all 0.2s ease'
                }}
              />
            ))}
          </div>
        )}

        {soldOut && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 700,
              letterSpacing: '0.05em',
              zIndex: 3
            }}
          >
            SOLD OUT FOR TODAY
          </div>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightboxOpen && current?.url && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(0,0,0,0.92)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <button
            type="button"
            aria-label="Close lightbox"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(false);
            }}
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              backgroundColor: 'rgba(255,255,255,0.2)',
              border: 'none',
              borderRadius: '50%',
              width: '38px',
              height: '38px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              cursor: 'pointer'
            }}
          >
            <X size={20} />
          </button>

          {normalizedImages.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous lightbox photo"
                onClick={goPrev}
                style={{
                  position: 'absolute',
                  left: '16px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  backgroundColor: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '40px',
                  height: '40px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ffffff',
                  cursor: 'pointer'
                }}
              >
                <ChevronLeft size={22} />
              </button>
              <button
                type="button"
                aria-label="Next lightbox photo"
                onClick={goNext}
                style={{
                  position: 'absolute',
                  right: '16px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  backgroundColor: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '40px',
                  height: '40px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ffffff',
                  cursor: 'pointer'
                }}
              >
                <ChevronRight size={22} />
              </button>
            </>
          )}

          <img
            src={current.url}
            alt={current.caption || altFallback}
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '94vw',
              maxHeight: '78vh',
              objectFit: 'contain',
              borderRadius: '8px'
            }}
          />

          <p style={{ color: '#e2e8f0', fontSize: '13px', marginTop: '12px', textAlign: 'center' }}>
            {current.caption || altFallback} ({activeIdx + 1} / {normalizedImages.length})
          </p>
        </div>
      )}
    </>
  );
}
