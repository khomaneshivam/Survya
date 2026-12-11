import React, { useState, useEffect, useCallback } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography
} from '@mui/material';
import { ArrowLeft, Play, RefreshCw, RotateCcw } from 'lucide-react';
import { apiRequest } from '../../utils/apiClient';
import { formatIndianDate } from '../../utils/indianTime';
import OnboardingSetupWizard from './OnboardingSetupWizard';

export default function CustomerDetailView({
  customerId,
  token,
  providerStatus,
  onBack,
  flashSuccess,
  flashError
}) {
  const [detail, setDetail] = useState(null);
  const [history, setHistory] = useState(null);
  const [activeSetupId, setActiveSetupId] = useState(null);
  const [rollbackImpact, setRollbackImpact] = useState(null);
  const [rollbackDialogOpen, setRollbackDialogOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const [detRes, histRes] = await Promise.all([
        apiRequest(`/api/v1/admin/customers/${customerId}`, { token }),
        apiRequest(`/api/v1/admin/customers/${customerId}/setup/history`, { token })
      ]);
      setDetail(detRes.data);
      setHistory(histRes.data);
      if (detRes.data?.activeSetupSession?.id) {
        setActiveSetupId(detRes.data.activeSetupSession.id);
      }
    } catch (err) {
      flashError?.(err.message);
    }
  }, [customerId, token, flashError]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadDetail();
    });
    return () => { active = false; };
  }, [loadDetail]);

  const handleStartOrResumeSetup = async (forceNew = false) => {
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup`, {
        method: 'POST',
        token,
        body: {
          domain: detail?.primaryDomain || 'RETAIL_ECOM',
          forceNew
        }
      });
      setActiveSetupId(res.data?.session?.id);
      flashSuccess?.(forceNew ? 'Started fresh onboarding setup session.' : 'Opened customer business setup.');
      loadDetail();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleOpenRollbackModal = async () => {
    const sid = activeSetupId || history?.sessions?.[0]?.id;
    if (!sid) {
      flashError?.('No setup session found to assess rollback.');
      return;
    }
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${sid}/rollback/impact`, { token });
      setRollbackImpact({ setupId: sid, ...res.data });
      setRollbackDialogOpen(true);
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const handleConfirmRollback = async () => {
    if (!rollbackImpact?.setupId) return;
    try {
      const res = await apiRequest(`/api/v1/admin/customers/${customerId}/setup/${rollbackImpact.setupId}/rollback`, {
        method: 'POST',
        token,
        body: {}
      });
      setRollbackDialogOpen(false);
      flashSuccess?.(`Controlled rollback completed (${res.data?.reversedCount || 0} changes reversed).`);
      loadDetail();
    } catch (err) {
      flashError?.(err.message);
    }
  };

  const isConfigured = detail?.onboardingStatus && detail.onboardingStatus !== 'NOT_STARTED';
  const waStatus = detail?.whatsappStatus;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper elevation={0} sx={{ p: 2, border: '1px solid #E2E8F0', borderRadius: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'center' }} spacing={1.5}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Button size="small" variant="outlined" startIcon={<ArrowLeft size={14} />} onClick={onBack}>Customers</Button>
            <Box>
              <Typography variant="h6" fontWeight={700}>{detail?.businessName || `Customer #${customerId}`}</Typography>
              <Typography variant="caption" color="text.secondary">
                Tenant #{customerId} · Domain: {detail?.primaryDomain} · Plan: {detail?.planCode} · Onboarding: {detail?.onboardingStatus}
              </Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap">
            <Button size="small" variant="outlined" startIcon={<RefreshCw size={14} />} onClick={loadDetail}>Refresh</Button>
            {(activeSetupId || history?.sessions?.length > 0) && (
              <Button size="small" color="error" variant="outlined" startIcon={<RotateCcw size={14} />} onClick={handleOpenRollbackModal}>
                Rollback Setup
              </Button>
            )}
            <Button size="small" variant="contained" startIcon={<Play size={14} />} onClick={() => handleStartOrResumeSetup(false)}>
              {isConfigured ? 'Manage business setup' : 'Setup business'}
            </Button>
          </Stack>
        </Stack>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} mt={2} flexWrap="wrap">
          <Chip size="small" label={`Products: ${detail?.businessSummary?.productCount || 0}`} variant="outlined" />
          <Chip size="small" label={`Rooms: ${detail?.businessSummary?.roomTypeCount || 0}`} variant="outlined" />
          <Chip size="small" label={`Draft Experiences: ${detail?.businessSummary?.draftExperienceCount || 0}`} variant="outlined" />
          <Chip size="small" label={`Published Experiences: ${detail?.businessSummary?.publishedExperienceCount || 0}`} color="success" variant="outlined" />
          <Chip
            size="small"
            label={`WhatsApp: ${waStatus?.label || 'Not configured'}`}
            color={waStatus?.status === 'CONNECTED' ? 'success' : 'warning'}
          />
        </Stack>
      </Paper>

      {activeSetupId && (
        <OnboardingSetupWizard
          customerId={customerId}
          customerName={detail?.businessName}
          setupId={activeSetupId}
          token={token}
          providerStatus={providerStatus}
          onUpdated={loadDetail}
          flashSuccess={flashSuccess}
          flashError={flashError}
        />
      )}

      {/* Setup & Import History */}
      <Paper elevation={0} sx={{ p: 2, border: '1px solid #E2E8F0', borderRadius: 2 }}>
        <Typography variant="subtitle2" fontWeight={700} mb={1}>Customer Setup & Audit History</Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Setup ID</TableCell>
              <TableCell>Domain</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Readiness</TableCell>
              <TableCell>Updated</TableCell>
              <TableCell>Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {(history?.sessions || []).map((s) => (
              <TableRow key={s.id}>
                <TableCell>#{s.id}</TableCell>
                <TableCell>{s.business_domain}</TableCell>
                <TableCell><Chip size="small" label={s.status} /></TableCell>
                <TableCell>{s.readiness_state} ({s.readiness_score || 0}%)</TableCell>
                <TableCell>{formatIndianDate(s.updated_at)}</TableCell>
                <TableCell>
                  <Button size="small" onClick={() => setActiveSetupId(s.id)}>Open Session</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={rollbackDialogOpen} onClose={() => setRollbackDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Controlled Setup Rollback — Tenant #{customerId}</DialogTitle>
        <DialogContent>
          {rollbackImpact && !rollbackImpact.canRollbackSafely ? (
            <Alert severity="error" sx={{ mt: 1 }}>
              Unsafe rollback blocked cleanly: {(rollbackImpact.operationalConflicts || []).map((c) => c.message).join(' ')}
            </Alert>
          ) : (
            <Typography variant="body2" sx={{ mt: 1 }}>
              Ready to reverse <strong>{rollbackImpact?.reversibleChangesCount || 0}</strong> reversible onboarding record(s) safely in reverse chronological order.
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRollbackDialogOpen(false)}>Close</Button>
          {rollbackImpact?.canRollbackSafely && (
            <Button variant="contained" color="error" onClick={handleConfirmRollback}>Execute Controlled Rollback</Button>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  );
}
