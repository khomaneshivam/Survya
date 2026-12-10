import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import {
  Snackbar,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button
} from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';

const FeedbackContext = createContext(null);

const activeBridge = {
  toast: null,
  confirm: null,
  alertDialog: null
};

function inferSeverity(message, explicit) {
  if (explicit) return explicit;
  const text = String(message || '').toLowerCase();
  if (
    text.includes('failed') ||
    text.includes('error') ||
    text.includes('unable') ||
    text.includes('invalid') ||
    text.includes('cannot') ||
    text.includes('blocked') ||
    text.includes('missing') ||
    text.includes('larger than') ||
    text.includes('please ')
  ) {
    return 'error';
  }
  if (text.startsWith('✓') || text.includes('created') || text.includes('saved') || text.includes('updated') || text.includes('copied') || text.includes('cancelled')) {
    return 'success';
  }
  return 'info';
}

export function uiToast(message, severity) {
  if (typeof activeBridge.toast === 'function') {
    activeBridge.toast(message, severity);
    return;
  }
  console.info('[uiToast]', message);
}

export function uiConfirm(options) {
  const normalized = typeof options === 'string' ? { message: options } : (options || {});
  if (typeof activeBridge.confirm === 'function') {
    return activeBridge.confirm(normalized);
  }
  return Promise.resolve(false);
}

export function uiAlertDialog(options) {
  const normalized = typeof options === 'string' ? { message: options } : (options || {});
  if (typeof activeBridge.alertDialog === 'function') {
    return activeBridge.alertDialog(normalized);
  }
  uiToast(normalized.message || '', normalized.severity || 'info');
  return Promise.resolve();
}

export function FeedbackProvider({ children }) {
  const [snack, setSnack] = useState({
    open: false,
    message: '',
    severity: 'info',
    key: 0
  });

  const [dialogState, setDialogState] = useState({
    open: false,
    mode: 'confirm', // 'confirm' | 'alert'
    title: 'Confirm action',
    message: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    tone: 'primary'
  });
  const resolverRef = useRef(null);

  const toast = useCallback((message, severity) => {
    const clean = String(message || '').replace(/^✓\s*/, '').trim();
    if (!clean) return;
    setSnack({
      open: true,
      message: clean,
      severity: inferSeverity(message, severity),
      key: Date.now() + Math.random()
    });
  }, []);

  const confirm = useCallback((options = {}) => {
    const opts = typeof options === 'string' ? { message: options } : options;
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setDialogState({
        open: true,
        mode: 'confirm',
        title: opts.title || 'Confirm action',
        message: opts.message || 'Are you sure you want to continue?',
        confirmLabel: opts.confirmLabel || 'Confirm',
        cancelLabel: opts.cancelLabel || 'Cancel',
        tone: opts.tone || (/delete|remove|cancel|purge|erasure|terminate|unpublish|archive/i.test(String(opts.message || opts.title || '')) ? 'error' : 'primary')
      });
    });
  }, []);

  const alertDialog = useCallback((options = {}) => {
    const opts = typeof options === 'string' ? { message: options } : options;
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setDialogState({
        open: true,
        mode: 'alert',
        title: opts.title || 'Notice',
        message: opts.message || '',
        confirmLabel: opts.confirmLabel || 'Close',
        cancelLabel: '',
        tone: opts.tone || 'primary'
      });
    });
  }, []);

  useEffect(() => {
    activeBridge.toast = toast;
    activeBridge.confirm = confirm;
    activeBridge.alertDialog = alertDialog;
    return () => {
      if (activeBridge.toast === toast) activeBridge.toast = null;
      if (activeBridge.confirm === confirm) activeBridge.confirm = null;
      if (activeBridge.alertDialog === alertDialog) activeBridge.alertDialog = null;
    };
  }, [toast, confirm, alertDialog]);

  const handleCloseDialog = (result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setDialogState((prev) => ({ ...prev, open: false }));
    if (typeof resolve === 'function') {
      resolve(Boolean(result));
    }
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm, alertDialog }}>
      {children}

      <Snackbar
        key={snack.key}
        open={snack.open}
        autoHideDuration={4200}
        onClose={(_, reason) => {
          if (reason === 'clickaway') return;
          setSnack((prev) => ({ ...prev, open: false }));
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        sx={{ zIndex: 1500 }}
      >
        <Alert
          onClose={() => setSnack((prev) => ({ ...prev, open: false }))}
          severity={snack.severity}
          variant="filled"
          sx={{
            width: '100%',
            maxWidth: 440,
            borderRadius: '10px',
            fontWeight: 600,
            fontSize: '13px',
            whiteSpace: 'pre-line',
            boxShadow: '0 10px 24px rgba(15, 23, 42, 0.18)'
          }}
        >
          {snack.message}
        </Alert>
      </Snackbar>

      <Dialog
        open={dialogState.open}
        onClose={() => handleCloseDialog(dialogState.mode === 'alert')}
        maxWidth="xs"
        fullWidth
        sx={{ zIndex: 1550 }}
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.25, fontSize: '16px', fontWeight: 700, pb: 1 }}>
          {dialogState.tone === 'error' ? (
            <WarningAmberRoundedIcon color="error" fontSize="small" />
          ) : (
            <InfoOutlinedIcon color="secondary" fontSize="small" />
          )}
          <span>{dialogState.title}</span>
        </DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ color: 'text.secondary', fontSize: '13.5px', lineHeight: 1.55, whiteSpace: 'pre-line' }}>
            {dialogState.message}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
          {dialogState.mode === 'confirm' && (
            <Button variant="outlined" color="inherit" onClick={() => handleCloseDialog(false)}>
              {dialogState.cancelLabel || 'Cancel'}
            </Button>
          )}
          <Button
            variant="contained"
            color={dialogState.tone === 'error' ? 'error' : 'primary'}
            onClick={() => handleCloseDialog(true)}
            autoFocus
          >
            {dialogState.confirmLabel || 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (ctx) return ctx;
  return {
    toast: uiToast,
    confirm: uiConfirm,
    alertDialog: uiAlertDialog
  };
}
