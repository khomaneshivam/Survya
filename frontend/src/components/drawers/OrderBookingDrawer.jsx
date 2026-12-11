import React, { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Chip,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Typography,
  Stack,
  Divider,
  Skeleton
} from '@mui/material';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Drawer from '../ui/Drawer';
import { uiToast } from '../ui/FeedbackProvider';
import { Can } from '../auth/Can';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAppStore } from '../../state/useAppStore';
import { useAuth } from '../../context/AuthContext';

export default function OrderBookingDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user } = useAuth();
  const openDrawer = useAppStore((s) => s.openDrawer);
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const orderId = drawer?.entityId;
  const isEcom = drawer?.payload?.source === 'ecom';

  const [status, setStatus] = useState('');
  const [offlineAmount, setOfflineAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');

  const { data: detail, isLoading } = useQuery({
    queryKey: isEcom
      ? queryKeys.ecomOrderDetail(tenantId, orderId)
      : queryKeys.transactionDetail(tenantId, orderId),
    queryFn: () =>
      isEcom
        ? apiClient.unwrap(`/api/v1/ecom/orders/${encodeURIComponent(orderId)}`)
        : apiClient.unwrap(`/api/v1/transactions/${encodeURIComponent(orderId)}`),
    enabled: Boolean(orderId),
    staleTime: 20_000
  });

  const record = detail?.order || detail || drawer?.payload?.record || null;
  const items = detail?.items || record?.items || [];

  useEffect(() => {
    if (!record) return;
    setStatus(isEcom ? (record.fulfillment_status || record.stage || record.order_status || 'PENDING') : (record.fulfillment_status || 'PENDING'));
    const bal = record.balance_due ?? record.grand_total ?? record.total_amount ?? 0;
    if (Number(bal) > 0) setOfflineAmount(String(bal));
  }, [record?.id, record?.fulfillment_status, record?.order_status, isEcom]);

  const statusMutation = useMutation({
    mutationFn: (nextStatus) =>
      isEcom
        ? apiClient.patch(`/api/v1/ecom/orders/${encodeURIComponent(orderId)}/stage`, { stage: nextStatus })
        : apiClient.patch(`/api/v1/transactions/${encodeURIComponent(orderId)}/status`, { fulfillmentStatus: nextStatus }),
    onSuccess: () => {
      uiToast('✓ Status updated', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.ecomOrders(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.transactionDetail(tenantId, orderId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.ecomOrderDetail(tenantId, orderId) });
    }
  });

  const paymentMutation = useMutation({
    mutationFn: ({ amount, method }) =>
      isEcom
        ? apiClient.post(`/api/v1/ecom/orders/${encodeURIComponent(orderId)}/capture-payment`, { amount, paymentMethod: method })
        : apiClient.post(`/api/v1/transactions/${encodeURIComponent(orderId)}/record-offline-payment`, { amount, paymentMethod: method }),
    onSuccess: () => {
      uiToast('✓ Payment recorded', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.ecomOrders(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.transactionDetail(tenantId, orderId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.ecomOrderDetail(tenantId, orderId) });
    }
  });

  const invoiceUrl = isEcom
    ? `/api/v1/ecom/orders/${encodeURIComponent(orderId)}/invoice/html`
    : (record?.reference_code ? `/api/v1/public/pay/${record.reference_code}` : null);

  return (
    <Drawer
      open
      onClose={onClose}
      width="680px"
      stackIndex={stackIndex}
      title={record?.reference_code || record?.order_number || `Order #${orderId}`}
      subtitle={record?.customer_name ? `${record.customer_name} · ${record.customer_phone || ''}` : ''}
      headerActions={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {record?.customer_phone && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<PersonOutlineIcon fontSize="small" />}
              onClick={() => openDrawer({ type: 'contact', payload: { phone: record.customer_phone } })}
            >
              Customer
            </Button>
          )}
          <Chip
            size="small"
            label={record?.payment_status || 'PENDING'}
            color={record?.payment_status === 'PAID' ? 'success' : 'warning'}
          />
        </Box>
      }
      footer={
        <>
          {invoiceUrl && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<OpenInNewIcon fontSize="small" />}
              onClick={() => window.open(invoiceUrl, '_blank', 'noopener,noreferrer')}
              sx={{ mr: 'auto' }}
            >
              Receipt / Invoice
            </Button>
          )}
          <Button variant="outlined" color="inherit" onClick={onClose}>
            Close
          </Button>
          <Can action="update" resource="order">
            <Button
              variant="contained"
              disabled={!status || statusMutation.isPending}
              onClick={() => statusMutation.mutate(status)}
            >
              {statusMutation.isPending ? 'Updating...' : 'Save Status'}
            </Button>
          </Can>
        </>
      }
    >
      {isLoading && !record ? (
        <Stack spacing={1.5}>
          <Skeleton variant="rounded" height={64} />
          <Skeleton variant="rounded" height={160} />
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
            <FormControl size="small" fullWidth>
              <InputLabel>Fulfillment Stage</InputLabel>
              <Select label="Fulfillment Stage" value={status} onChange={(e) => setStatus(e.target.value)}>
                {(isEcom
                  ? ['NEW', 'CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED']
                  : ['PENDING', 'CONFIRMED', 'IN_PROGRESS', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED', 'NO_SHOW']
                ).map((st) => (
                  <MenuItem key={st} value={st}>{st}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <Box sx={{ p: 1.25, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#F8FAFC' }}>
              <Typography variant="caption" color="text.secondary">Grand Total</Typography>
              <Typography variant="h6" sx={{ fontWeight: 800 }}>
                ₹{Number(record?.grand_total ?? record?.total_amount ?? 0).toLocaleString('en-IN')}
              </Typography>
            </Box>
          </Box>

          <Divider />

          <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
            Line Items ({items.length})
          </Typography>
          <Stack spacing={1}>
            {items.map((it, idx) => (
              <Box
                key={it.id || idx}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  p: 1.25,
                  borderRadius: 2,
                  border: '1px solid #E2E8F0'
                }}
              >
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {it.item_title || it.title || it.product_name || 'Item'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Qty: {it.quantity || 1} × ₹{Number(it.unit_price || 0).toLocaleString('en-IN')}
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  ₹{Number(it.total_price ?? it.line_total ?? 0).toLocaleString('en-IN')}
                </Typography>
              </Box>
            ))}
          </Stack>

          <Can action="update" resource="order">
            {record?.payment_status !== 'PAID' && (
              <>
                <Divider />
                <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
                  Record Payment
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 1, alignItems: 'center' }}>
                  <TextField
                    size="small"
                    type="number"
                    label="Amount (₹)"
                    value={offlineAmount}
                    onChange={(e) => setOfflineAmount(e.target.value)}
                  />
                  <Select size="small" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    <MenuItem value="CASH">Cash</MenuItem>
                    <MenuItem value="UPI">UPI</MenuItem>
                    <MenuItem value="BANK_TRANSFER">Bank Transfer</MenuItem>
                    <MenuItem value="CARD">Card POS</MenuItem>
                  </Select>
                  <Button
                    variant="outlined"
                    disabled={!offlineAmount || Number(offlineAmount) <= 0 || paymentMutation.isPending}
                    onClick={() => paymentMutation.mutate({ amount: Number(offlineAmount), method: paymentMethod })}
                  >
                    Record
                  </Button>
                </Box>
              </>
            )}
          </Can>
        </Stack>
      )}
    </Drawer>
  );
}
