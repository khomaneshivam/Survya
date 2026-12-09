import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * Native accessible dialog wrapper backed by HTML <dialog>.showModal().
 */
export default function Modal({
  isOpen,
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  size = 'md',
  maxWidth = null,
  footer,
  children,
  closeOnBackdrop = true
}) {
  const show = Boolean(isOpen !== undefined ? isOpen : open);
  const dialogRef = useRef(null);
  const titleId = useId();
  const subtitleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (show && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        // Fallback if already open in edge React strict mode cycles
      }
    } else if (!show && dialog.open) {
      dialog.close();
    }
  }, [show]);

  function handleCancel(e) {
    e.preventDefault();
    if (onClose) onClose();
  }

  function handleBackdropClick(e) {
    if (!closeOnBackdrop || !onClose || !dialogRef.current) return;
    // Only close if click is directly on the dialog backdrop (outside its bounding box)
    if (e.target !== dialogRef.current) return;
    const rect = dialogRef.current.getBoundingClientRect();
    const isInDialog = (
      rect.top <= e.clientY &&
      e.clientY <= rect.top + rect.height &&
      rect.left <= e.clientX &&
      e.clientX <= rect.left + rect.width
    );
    if (!isInDialog) {
      onClose();
    }
  }

  if (!show) {
    return null;
  }

  const sizeClass =
    size === 'xl'
      ? 'sarvya-dialog sarvya-dialog-xl'
      : size === 'lg'
        ? 'sarvya-dialog sarvya-dialog-lg'
        : 'sarvya-dialog';

  return (
    <dialog
      ref={dialogRef}
      className={sizeClass}
      style={maxWidth ? { maxWidth: `min(${maxWidth}, calc(100vw - 32px))` } : undefined}
      closedby={closeOnBackdrop ? 'any' : 'closerequest'}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      aria-labelledby={titleId}
      aria-describedby={subtitle ? subtitleId : undefined}
    >
      <div className="sarvya-dialog-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          {Icon && (
            <div style={{
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              background: 'var(--sarvya-blue-soft)',
              border: '1px solid var(--sarvya-blue-border)',
              color: 'var(--sarvya-blue)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              {React.isValidElement(Icon) ? Icon : (typeof Icon === 'function' || typeof Icon === 'object') && Icon ? <Icon size={17} /> : null}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <h3
              id={titleId}
              style={{ fontSize: '15.5px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}
            >
              {title}
            </h3>
            {subtitle && (
              <div id={subtitleId} style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm"
          onClick={onClose}
          aria-label="Close dialog"
          style={{ padding: '6px' }}
        >
          <X size={17} />
        </button>
      </div>

      <div className="sarvya-dialog-body">
        {children}
      </div>

      {footer && (
        <div className="sarvya-dialog-footer">
          {footer}
        </div>
      )}
    </dialog>
  );
}

