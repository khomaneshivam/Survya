import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

// Native modal dialog supplies focus containment, background inertness and stacking.
export default function Drawer({
  isOpen, open, onClose, title, subtitle, headerActions, footer,
  width = '520px', eyebrow = 'Record details', closeOnBackdrop = true, children
}) {
  const show = Boolean(isOpen !== undefined ? isOpen : open);
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const panel = dialogRef.current;
    if (!show || !panel) return;
    const previous = document.activeElement;
    if (!panel.open) panel.showModal();
    panel.querySelector('[data-drawer-close]')?.focus();
    return () => {
      if (panel.open) panel.close();
      if (previous instanceof HTMLElement && previous.isConnected &&
        (document.activeElement === document.body || panel.contains(document.activeElement))) {
        previous.focus({preventScroll:true});
      }
    };
  }, [show]);

  if (!show) return null;

  const onBackdrop = (event) => {
    if (!closeOnBackdrop || event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) onClose?.();
  };

  return (
    <dialog ref={dialogRef} className="sarvya-drawer-panel enterprise-drawer" style={{'--drawer-width':width}}
      aria-labelledby={titleId} aria-describedby={subtitle ? descriptionId : undefined}
      onCancel={event => {event.preventDefault(); onClose?.();}} onClick={onBackdrop}>
      <header className="sarvya-dialog-header enterprise-drawer-header">
        <div className="enterprise-drawer-copy">
          {eyebrow && <span className="enterprise-eyebrow">{eyebrow}</span>}
          <h2 id={titleId}>{title || 'Details'}</h2>
          {subtitle && <p id={descriptionId}>{subtitle}</p>}
        </div>
        <div className="enterprise-drawer-header-actions">
          {headerActions}
          {onClose && <button type="button" className="enterprise-row-open" data-drawer-close onClick={onClose} aria-label="Close panel">
            <X size={20} aria-hidden="true"/>
          </button>}
        </div>
      </header>
      <div className="sarvya-dialog-body enterprise-drawer-body">{children}</div>
      {footer && <footer className="sarvya-dialog-footer enterprise-drawer-footer">{footer}</footer>}
    </dialog>
  );
}
