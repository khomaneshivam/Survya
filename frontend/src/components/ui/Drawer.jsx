import React from 'react';
import {
  Drawer as MuiDrawer,
  Box,
  IconButton,
  Typography,
  Divider
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

/**
 * Slide-over MUI Drawer wrapper for CRM records, edit forms, and inspectors.
 */
export default function Drawer({
  isOpen,
  open,
  onClose,
  eyebrow,
  title,
  subtitle,
  headerActions,
  footer,
  width = '480px',
  anchor = 'right',
  stackIndex = 0,
  children
}) {
  const show = Boolean(isOpen !== undefined ? isOpen : open);

  return (
    <MuiDrawer
      anchor={anchor}
      open={show}
      onClose={onClose}
      aria-label={title || 'Details panel'}
      sx={{ zIndex: (theme) => theme.zIndex.drawer + stackIndex * 20 }}
      slotProps={{
        paper: {
          sx: {
            width: { xs: '100vw', sm: width },
            maxWidth: '100vw',
            display: 'flex',
            flexDirection: 'column',
            bgcolor: 'background.paper',
            borderLeft: '1px solid #E2E8F0'
          }
        }
      }}
    >
      <Box
        sx={{
          px: 2.5,
          py: 1.75,
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
          flexShrink: 0
        }}
      >
        <Box className="enterprise-drawer-copy" sx={{ minWidth: 0 }}>
          {eyebrow && <span className="enterprise-eyebrow">{eyebrow}</span>}
          <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700, fontSize: '15.5px', color: 'text.primary' }}>
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.25 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
          {headerActions}
          {onClose && (
            <IconButton size="small" onClick={onClose} aria-label="Close panel">
              <CloseIcon fontSize="small" />
            </IconButton>
          )}
        </Box>
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto', p: 2.5 }}>
        {children}
      </Box>

      {footer && (
        <>
          <Divider />
          <Box
            sx={{
              px: 2.5,
              py: 1.5,
              bgcolor: '#F8FAFC',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: 1,
              flexShrink: 0
            }}
          >
            {footer}
          </Box>
        </>
      )}
    </MuiDrawer>
  );
}
