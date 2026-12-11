import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button as MuiButton, TextField, Select as MuiSelect, MenuItem, FormControl, InputLabel, Stack, Typography } from '@mui/material';
import { useAuth } from '../context/AuthContext';
import apiClient from '../utils/apiClient';
import { formatContactIdentifier } from '../utils/apiAuth';
import { queryKeys } from '../state/queryKeys';
import { useAppStore } from '../state/useAppStore';
import { Can } from '../components/auth/Can';
import { DataTable, HelpTip, uiToast } from '../components/ui';
import { Chip as MuiChip } from '@mui/material';
import {
  Receipt,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertCircle,
  CreditCard,
  DollarSign,
  Download,
  ExternalLink,
  RefreshCw,
  X,
  Check,
  Calendar,
  Building,
  Phone,
  User,
  Layers,
  ArrowUpDown,
  ShoppingBag,
  BedDouble,
  Stethoscope,
  FileText
} from 'lucide-react';

export default function BookingsOrdersPage() {
  const { user, token } = useAuth();
  const queryClient = useQueryClient();
  const openDrawer = useAppStore((s) => s.openDrawer);
  const tenantId = user?.tenant_id || 1;

  // Data state
  const [totalCount, setTotalCount] = useState(0);
  const [domainProfile, setDomainProfile] = useState(null);
  const [locations, setLocations] = useState([]);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [fulfillmentFilter, setFulfillmentFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [serviceDateFilter, setServiceDateFilter] = useState('');

  // Modals & Active Actions
  const [offlineModalTxn, setOfflineModalTxn] = useState(null);
  const [offlineAmount, setOfflineAmount] = useState('');
  const [offlineMethod, setOfflineMethod] = useState('CASH');
  const [offlineNotes, setOfflineNotes] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState(null);

  // 1. Fetch Master Locations & Domain Profile
  useEffect(() => {
    async function fetchMasters() {
      try {
        const [locData, profData] = await Promise.all([
          apiClient.get('/api/v1/masters/master_locations').catch(() => null),
          apiClient.get('/api/v1/masters/master_domain_profiles').catch(() => null)
        ]);
        if (locData?.success) setLocations(locData.data || []);
        if (profData?.success && profData.data?.length > 0) {
          const activeProf = profData.data.find(p => p.is_active) || profData.data[0];
          setDomainProfile(activeProf);
        }
      } catch (e) {
        console.warn('Failed to load masters:', e);
      }
    }
    fetchMasters();
  }, [token]);

  // 2. Fetch Transactions via TanStack Query
  const txnFilters = useMemo(() => ({
    search: search || undefined,
    transaction_type: typeFilter || undefined,
    fulfillment_status: fulfillmentFilter || undefined,
    payment_status: paymentFilter || undefined,
    location_id: locationFilter || undefined,
    service_date: serviceDateFilter || undefined,
    limit: 50
  }), [search, typeFilter, fulfillmentFilter, paymentFilter, locationFilter, serviceDateFilter]);

  const { data: txnRes, isLoading: loading, refetch: fetchTransactions } = useQuery({
    queryKey: queryKeys.transactions(tenantId, txnFilters),
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/transactions', { params: txnFilters });
      setTotalCount(res?.total || 0);
      return res;
    },
    staleTime: 20_000
  });

  const transactions = txnRes?.data || [];

  // Dynamic Terminology
  const terminology = domainProfile?.terminology_json
    ? (typeof domainProfile.terminology_json === 'string'
      ? JSON.parse(domainProfile.terminology_json)
      : domainProfile.terminology_json)
    : {};

  const pageTitle = terminology.orders
    ? terminology.orders
    : (terminology.bookings
      ? terminology.bookings
      : (terminology.appointments ? terminology.appointments : 'Orders & Bookings'));

  // Update Status Action
  const handleUpdateStatus = useCallback(async (txnId, newStatus) => {
    try {
      setActionLoading(true);
      const data = await apiClient.patch(`/api/v1/transactions/${txnId}/status`, { fulfillmentStatus: newStatus });
      if (data.success) {
        setFeedbackMsg(`Status updated to ${newStatus}`);
        queryClient.invalidateQueries({ queryKey: queryKeys.transactions(tenantId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(tenantId) });
      }
    } catch (e) {
      uiToast('Error updating status: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
      setTimeout(() => setFeedbackMsg(null), 3000);
    }
  }, [queryClient, tenantId]);

  // Submit Offline Payment
  const handleRecordOfflinePayment = async (e) => {
    e.preventDefault();
    if (!offlineModalTxn || !offlineAmount) return;

    try {
      setActionLoading(true);
      const data = await apiClient.post(`/api/v1/transactions/${offlineModalTxn.id}/record-offline-payment`, {
        amount: Number(offlineAmount),
        paymentMethod: offlineMethod,
        notes: offlineNotes
      });
      if (data.success) {
        setFeedbackMsg(`Payment of ₹${Number(offlineAmount).toLocaleString('en-IN')} recorded!`);
        setOfflineModalTxn(null);
        setOfflineAmount('');
        setOfflineNotes('');
        queryClient.invalidateQueries({ queryKey: queryKeys.transactions(tenantId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(tenantId) });
      }
    } catch (err) {
      uiToast('Error recording payment: ' + err.message, 'error');
    } finally {
      setActionLoading(false);
      setTimeout(() => setFeedbackMsg(null), 3000);
    }
  };

  // Re-send Payment Link
  const handleSendPaymentLink = useCallback(async (txnId) => {
    try {
      const data = await apiClient.post(`/api/v1/transactions/${txnId}/send-payment-link`, {});
      if (data.success) {
        setFeedbackMsg(data.message || 'Payment link dispatched!');
      }
    } catch (e) {
      uiToast('Error: ' + e.message, 'error');
    } finally {
      setTimeout(() => setFeedbackMsg(null), 3000);
    }
  }, []);

  // CSV Export
  const handleExportCsv = () => {
    if (!transactions.length) return;
    const headers = [
      'Reference Code',
      'Type',
      'Customer Name',
      'Customer Phone',
      'Service Date',
      'Branch/Location',
      'Grand Total (INR)',
      'Amount Paid (INR)',
      'Balance Due (INR)',
      'Payment Status',
      'Fulfillment Status',
      'Created At'
    ];

    const rows = transactions.map(t => [
      t.reference_code,
      t.transaction_type,
      `"${(t.customer_name || '').replace(/"/g, '""')}"`,
      t.customer_phone,
      t.service_date || '',
      `"${(t.location_name || '').replace(/"/g, '""')}"`,
      t.grand_total,
      t.amount_paid,
      t.balance_due,
      t.payment_status,
      t.fulfillment_status,
      t.created_at
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `transactions-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const transactionColumns = useMemo(() => [
    {
      key: 'reference_code',
      header: 'Reference',
      sortable: true,
      render: (v, txn) => {
        let meta = txn.metadata_json;
        if (typeof meta === 'string') {
          try { meta = JSON.parse(meta); } catch { meta = null; }
        }
        return (
          <div>
            <span style={{ fontFamily: 'var(--font-mono, monospace)', fontWeight: 700, color: '#171719' }}>
              {v}
            </span>
            {meta?.enquiry_ref && meta.enquiry_ref !== v && (
              <div style={{ fontSize: '0.68rem', color: '#2F5219', fontWeight: 600 }}>
                Linked: {meta.enquiry_ref}
              </div>
            )}
            <div style={{ fontSize: '0.725rem', color: '#96969C' }}>
              {new Date(txn.created_at).toLocaleDateString('en-IN')}
            </div>
          </div>
        );
      }
    },
    {
      key: 'customer_name',
      header: 'Customer',
      sortable: true,
      render: (v, txn) => (
        <div>
          <div style={{ fontWeight: 600, color: '#171719' }}>
            {v || 'Guest'}
          </div>
          {/^inapp_/i.test(String(txn.customer_phone || '')) ? (
            <span style={{ fontSize: '0.75rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Phone size={11} /> {formatContactIdentifier(txn.customer_phone)}
            </span>
          ) : (
            <a
              href={`https://wa.me/${txn.customer_phone}`}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: '0.75rem', color: '#059669', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '3px' }}
            >
              <Phone size={11} /> {formatContactIdentifier(txn.customer_phone)}
            </a>
          )}
        </div>
      )
    },
    {
      key: 'transaction_type',
      header: 'Type & Branch',
      sortable: true,
      render: (v, txn) => (
        <div>
          <span style={{
            display: 'inline-block',
            fontSize: '0.7rem',
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: '4px',
            background: v === 'BOOKING' ? '#EDE9FE' : (v === 'APPOINTMENT' ? '#E0F2FE' : '#FEF3C7'),
            color: v === 'BOOKING' ? '#6D28D9' : (v === 'APPOINTMENT' ? '#0369A1' : '#B45309')
          }}>
            {v}
          </span>
          <div style={{ fontSize: '0.75rem', color: '#67676B', marginTop: '2px' }}>
            {txn.location_name || 'Main Location'}
          </div>
        </div>
      )
    },
    {
      key: 'service_date',
      header: 'Service Date',
      sortable: true,
      render: (v, txn) => (
        v ? (
          <div style={{ fontWeight: 600 }}>
            {v}
            {txn.service_end_date && <span style={{ color: '#67676B' }}> to {txn.service_end_date}</span>}
          </div>
        ) : (
          <span style={{ color: '#96969C' }}>Immediate</span>
        )
      )
    },
    {
      key: 'grand_total',
      header: 'Total & Balance',
      align: 'right',
      sortable: true,
      render: (v, txn) => (
        <div>
          <div className="tabular-nums" style={{ fontWeight: 800, color: '#171719' }}>
            ₹{Number(v).toLocaleString('en-IN')}
          </div>
          {txn.balance_due > 0 ? (
            <div className="tabular-nums" style={{ fontSize: '0.74rem', color: '#B45309', fontWeight: 600 }}>
              Due: ₹{Number(txn.balance_due).toLocaleString('en-IN')}
            </div>
          ) : (
            <div style={{ fontSize: '0.74rem', color: '#059669', fontWeight: 600 }}>
              Paid in Full
            </div>
          )}
        </div>
      )
    },
    {
      key: 'payment_status',
      header: 'Payment',
      align: 'center',
      sortable: true,
      render: (v) => {
        const isPaid = v === 'PAID';
        const isPartPaid = v === 'PARTIALLY_PAID';
        return (
          <MuiChip
            label={v}
            size="small"
            color={isPaid ? 'success' : (isPartPaid ? 'warning' : 'error')}
            variant="outlined"
          />
        );
      }
    },
    {
      key: 'fulfillment_status',
      header: 'Fulfillment',
      align: 'center',
      render: (v, txn) => {
        const isCompleted = v === 'COMPLETED' || v === 'CHECKED_OUT';
        const isConfirmed = v === 'CONFIRMED';
        return (
          <select
            value={v}
            disabled={actionLoading}
            onChange={e => handleUpdateStatus(txn.id, e.target.value)}
            style={{
              padding: '4px 8px',
              borderRadius: '6px',
              fontSize: '0.75rem',
              fontWeight: 700,
              border: '1px solid #D4D4D9',
              background: isCompleted ? '#EDF4E6' : (isConfirmed ? '#EFF6FF' : '#FFFFFF'),
              color: isCompleted ? '#2F5219' : (isConfirmed ? '#1D4ED8' : '#3A3A3E')
            }}
          >
            <option value="PENDING">Pending</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="CHECKED_OUT">Checked Out</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        );
      }
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (_, txn) => {
        const isPaid = txn.payment_status === 'PAID';
        return (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
            {!isPaid && (
              <button
                type="button"
                onClick={() => {
                  setOfflineModalTxn(txn);
                  setOfflineAmount(String(txn.balance_due || txn.grand_total));
                }}
                className="btn btn-secondary"
                style={{ padding: '4px 8px', fontSize: '0.725rem', gap: '4px' }}
                title="Record Offline Payment (Cash / UPI / POS)"
              >
                <CreditCard size={12} /> Pay
              </button>
            )}
            <a
              href={`/api/v1/public/receipt/${txn.reference_code}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary"
              style={{ padding: '4px 8px', fontSize: '0.725rem', gap: '4px', textDecoration: 'none' }}
              title="Printable GST Receipt / Voucher"
            >
              <ExternalLink size={12} /> Receipt
            </a>
            {!isPaid && (
              <button
                type="button"
                onClick={() => handleSendPaymentLink(txn.id)}
                className="btn btn-secondary"
                style={{ padding: '4px 8px', fontSize: '0.725rem' }}
                title="Resend payment link to customer"
              >
                Link
              </button>
            )}
          </div>
        );
      }
    }
  ], [actionLoading, handleUpdateStatus, handleSendPaymentLink]);

  return (
    <div className="page-container" style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Top Banner Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              background: '#EDF4E6',
              color: '#2F5219',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Receipt size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#171719', margin: 0 }}>
                  {pageTitle}
                </h1>
                <HelpTip text="Universal Multi-Sector Orders, Bookings, Quotations & Payment Reconciliation" />
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={fetchTransactions}
            className="btn btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>

          <Can action="export" resource="order">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!transactions.length}
              className="btn btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
            >
              <Download size={15} />
              <span>Export CSV</span>
            </button>
          </Can>
        </div>
      </div>

      {feedbackMsg && (
        <div style={{
          background: '#EDF4E6',
          border: '1px solid #C3D1AC',
          color: '#2F5219',
          padding: '10px 16px',
          borderRadius: '8px',
          marginBottom: '16px',
          fontWeight: 600,
          fontSize: '0.875rem',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <CheckCircle2 size={16} />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Fast Filter Bar */}
      <div style={{
        background: '#FFFFFF',
        border: '1px solid #E5E5E8',
        borderRadius: '12px',
        padding: '16px',
        marginBottom: '20px',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: '12px',
        alignItems: 'center'
      }}>
        {/* Search */}
        <div style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: '#96969C' }} />
          <input
            type="text"
            placeholder="Search ref, phone, name..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              width: '100%',
              padding: '8px 10px 8px 32px',
              borderRadius: '8px',
              border: '1px solid #D4D4D9',
              fontSize: '0.825rem'
            }}
          />
        </div>

        {/* Type Filter */}
        <select
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D4D4D9', fontSize: '0.825rem' }}
        >
          <option value="">All Types</option>
          <option value="ORDER">Orders (Unit Stock)</option>
          <option value="BOOKING">Bookings (Dates)</option>
          <option value="APPOINTMENT">Appointments (Slots)</option>
          <option value="QUOTE">Quotes & Proposals</option>
        </select>

        {/* Fulfillment Status */}
        <select
          value={fulfillmentFilter}
          onChange={e => setFulfillmentFilter(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D4D4D9', fontSize: '0.825rem' }}
        >
          <option value="">All Fulfillment</option>
          <option value="PENDING">Pending</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>

        {/* Payment Status */}
        <select
          value={paymentFilter}
          onChange={e => setPaymentFilter(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D4D4D9', fontSize: '0.825rem' }}
        >
          <option value="">All Payment</option>
          <option value="PAID">Paid in Full</option>
          <option value="PARTIALLY_PAID">Partially Paid</option>
          <option value="PAY_AT_DESK">Pay at Desk</option>
          <option value="COD_PENDING">COD Pending</option>
          <option value="LINK_SENT">Link Sent</option>
          <option value="UNPAID">Unpaid</option>
        </select>

        {/* Location Filter */}
        <select
          value={locationFilter}
          onChange={e => setLocationFilter(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D4D4D9', fontSize: '0.825rem' }}
        >
          <option value="">All Branches</option>
          {locations.map(loc => (
            <option key={loc.id} value={loc.id}>{loc.name}</option>
          ))}
        </select>

        {/* Service Date */}
        <input
          type="date"
          value={serviceDateFilter}
          onChange={e => setServiceDateFilter(e.target.value)}
          title="Filter by service/booking date"
          style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D4D4D9', fontSize: '0.825rem' }}
        />
      </div>

      {/* Main Transactions Table */}
      <div style={{
        background: '#FFFFFF',
        border: '1px solid #E5E5E8',
        borderRadius: '12px',
        overflow: 'hidden',
        boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
      }}>
        <DataTable
          columns={transactionColumns}
          data={transactions}
          density="compact"
          pageSize={10}
          loading={loading && transactions.length === 0}
          onRowClick={(row) => openDrawer({ type: 'orderBooking', entityId: row.id, payload: { record: row } })}
          emptyMessage="No transactions found matching active filters."
        />
      </div>

      <Dialog
        open={Boolean(offlineModalTxn)}
        onClose={() => !actionLoading && setOfflineModalTxn(null)}
        maxWidth="xs"
        fullWidth
      >
        <form onSubmit={handleRecordOfflinePayment}>
          <DialogTitle sx={{ fontWeight: 700, fontSize: '16px' }}>Record Offline Payment</DialogTitle>
          <DialogContent dividers>
            <Stack spacing={2}>
              {offlineModalTxn && (
                <Typography variant="caption" color="text.secondary">
                  Invoice: <strong>{offlineModalTxn.reference_code}</strong> · {offlineModalTxn.customer_name || offlineModalTxn.customer_phone}
                </Typography>
              )}
              <TextField
                label="Amount Received (₹)"
                type="number"
                size="small"
                inputProps={{ step: '0.01' }}
                required
                value={offlineAmount}
                onChange={(e) => setOfflineAmount(e.target.value)}
                fullWidth
              />
              <FormControl size="small" fullWidth>
                <InputLabel id="offline-pay-method">Payment Method</InputLabel>
                <MuiSelect
                  labelId="offline-pay-method"
                  label="Payment Method"
                  value={offlineMethod}
                  onChange={(e) => setOfflineMethod(e.target.value)}
                >
                  <MenuItem value="CASH">Cash (Front Desk / Driver)</MenuItem>
                  <MenuItem value="UPI">Direct UPI (Merchant QR)</MenuItem>
                  <MenuItem value="CARD_POS">Card POS</MenuItem>
                  <MenuItem value="BANK_TRANSFER">Bank NEFT / RTGS</MenuItem>
                </MuiSelect>
              </FormControl>
              <TextField
                label="Staff Notes (Optional)"
                size="small"
                placeholder="e.g. Received at reception"
                value={offlineNotes}
                onChange={(e) => setOfflineNotes(e.target.value)}
                fullWidth
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2 }}>
            <MuiButton variant="outlined" color="inherit" onClick={() => setOfflineModalTxn(null)} disabled={actionLoading}>
              Cancel
            </MuiButton>
            <MuiButton type="submit" variant="contained" disabled={actionLoading}>
              {actionLoading ? 'Recording...' : 'Confirm Receipt'}
            </MuiButton>
          </DialogActions>
        </form>
      </Dialog>
    </div>
  );
}

