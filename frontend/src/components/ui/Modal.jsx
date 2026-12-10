import React from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Box,
  Typography
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

/**
 * Accessible Material UI Dialog wrapper keeping backward-compatible props.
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
  const resolvedMaxWidth = maxWidth ? false : (size === 'xl' ? 'lg' : size === 'lg' ? 'md' : 'sm');

  return (
    <Dialog
      open={show}
      onClose={(_, reason) => {
        if (!closeOnBackdrop && reason === 'backdropClick') return;
        if (onClose) onClose();
      }}
      className={`sarvya-dialog ${size === 'xl' ? 'sarvya-dialog-xl' : `sarvya-dialog-${size}`}`}
      maxWidth={resolvedMaxWidth}
      fullWidth
      aria-labelledby="sarvya-dialog-title"
      slotProps={maxWidth ? { paper: { sx: { maxWidth: `min(${maxWidth}, calc(100vw - 32px))` } } } : undefined}
    >
      <DialogTitle
        id="sarvya-dialog-title"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
          px: 2.5,
          py: 1.75
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
          {Icon && (
            <Box
              sx={{
                width: 34,
                height: 34,
                borderRadius: '8px',
                bgcolor: '#EAF4FB',
                border: '1px solid #C4DCF0',
                color: '#1F629C',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              {React.isValidElement(Icon)
                ? Icon
                : (typeof Icon === 'function' || typeof Icon === 'object') && Icon
                  ? <Icon size={17} />
                  : null}
            </Box>
          )}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" component="div" sx={{ fontWeight: 700, fontSize: '15.5px', lineHeight: 1.3 }}>
              {title}
            </Typography>
            {subtitle && (
              <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.25 }}>
                {subtitle}
              </Typography>
            )}
          </Box>
        </Box>

        {onClose && (
          <IconButton size="small" onClick={onClose} aria-label="Close dialog">
            <CloseIcon fontSize="small" />
          </IconButton>
        )}
      </DialogTitle>

      <DialogContent dividers sx={{ px: 2.5, py: 2 }}>
        {children}
      </DialogContent>

      {footer && (
        <DialogActions sx={{ px: 2.5, py: 1.5, gap: 1 }}>
          {footer}
        </DialogActions>
      )}
    </Dialog>
  );
}
