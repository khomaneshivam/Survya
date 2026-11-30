import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Compact horizontal page-level navigation tabs with non-color underline indicator,
 * overflow scrollability controls, and automatic active-tab reveal.
 */
export default function Tabs({ tabs, activeTab, onChange, ariaLabel = 'Section navigation' }) {
  const listRef = useRef(null);
  const [scrollState, setScrollState] = useState({ canLeft: false, canRight: false });

  const updateScrollHints = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setScrollState((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }
    );
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    updateScrollHints();
    el.addEventListener('scroll', updateScrollHints, { passive: true });
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScrollHints);
      ro.observe(el);
    } else {
      window.addEventListener('resize', updateScrollHints);
    }
    return () => {
      el.removeEventListener('scroll', updateScrollHints);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', updateScrollHints);
    };
  }, [tabs, updateScrollHints]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const selectedBtn = el.querySelector('[aria-selected="true"]');
    if (selectedBtn && typeof selectedBtn.scrollIntoView === 'function') {
      selectedBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    updateScrollHints();
  }, [activeTab, updateScrollHints]);

  function scrollByDirection(dir) {
    const el = listRef.current;
    if (!el) return;
    const delta = Math.max(180, Math.round(el.clientWidth * 0.55));
    el.scrollBy({ left: dir * delta, behavior: 'smooth' });
  }

  function handleKeyDown(e, index) {
    if (!tabs || tabs.length === 0) return;
    let nextIndex = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    if (e.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') nextIndex = 0;
    if (e.key === 'End') nextIndex = tabs.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      const buttons = listRef.current?.querySelectorAll('[role="tab"]');
      buttons?.[nextIndex]?.focus();
      onChange(tabs[nextIndex].id);
    }
  }

  return (
    <div className="sarvya-tabs-shell">
      {scrollState.canLeft && (
        <button
          type="button"
          className="sarvya-tab-scroll-btn is-left"
          onClick={() => scrollByDirection(-1)}
          aria-label="Scroll tabs left"
          title="Scroll tabs left"
        >
          <ChevronLeft size={15} />
        </button>
      )}
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        focusgroup="tablist nomemory"
        className={`sarvya-tablist${scrollState.canLeft ? ' has-more-start' : ''}${scrollState.canRight ? ' has-more-end' : ''}`}
      >
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className={`sarvya-tab ${selected ? 'is-active' : ''}`}
              onClick={() => onChange(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
            >
              {Icon && (React.isValidElement(Icon) ? Icon : (typeof Icon === 'function' || typeof Icon === 'object') && Icon ? <Icon size={15} /> : null)}
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count !== null && (
                <span className={selected ? 'sarvya-badge sarvya-badge-blue' : 'sarvya-badge sarvya-badge-neutral'}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {scrollState.canRight && (
        <button
          type="button"
          className="sarvya-tab-scroll-btn is-right"
          onClick={() => scrollByDirection(1)}
          aria-label="Scroll tabs right"
          title="Scroll tabs right"
        >
          <ChevronRight size={15} />
        </button>
      )}
    </div>
  );
}

