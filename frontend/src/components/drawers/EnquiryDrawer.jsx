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
  Tabs,
  Tab,
  Typography,
  Stack,
  Divider,
  Skeleton,
  Alert
} from '@mui/material';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Drawer from '../ui/Drawer';
import { uiToast } from '../ui/FeedbackProvider';
import { Can, useCan } from '../auth/Can';
import CustomerTimelineAndCrmPanel from '../crm/CustomerTimelineAndCrmPanel';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAppStore } from '../../state/useAppStore';
import { useAuth } from '../../context/AuthContext';

const STATUS_OPTIONS = ['NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED', 'NEGOTIATING', 'WON', 'LOST'];

export default function EnquiryDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user, token } = useAuth();
  const openDrawer = useAppStore((s) => s.openDrawer);
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const enquiryId = drawer?.entityId;

  const [tab, setTab] = useState(0);
  const [status, setStatus] = useState('NEW');
  const [assignedTo, setAssignedTo] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [adults, setAdults] = useState('2');
  const [children, setChildren] = useState('0');
  const [noteText, setNoteText] = useState('');
  const [quoteAmount, setQuoteAmount] = useState('');
  const [discountPct, setDiscountPct] = useState('0');

  const { data: detailRes, isLoading } = useQuery({
    queryKey: queryKeys.enquiryDetail(tenantId, enquiryId),
    queryFn: () => apiClient.get(`/api/v1/enquiries/${encodeURIComponent(enquiryId)}`),
    enabled: Boolean(enquiryId),
    staleTime: 20_000
  });

  const { data: quotesRes } = useQuery({
    queryKey: ['survya', 'enquiries', String(tenantId), 'quotes', String(enquiryId)],
    queryFn: () => apiClient.get(`/api/v1/enquiries/${encodeURIComponent(enquiryId)}/quotes`),
    enabled: Boolean(enquiryId),
    staleTime: 20_000
  });

  const { data: staffDir = [] } = useQuery({
    queryKey: ['survya', 'workspace', 'directory', String(tenantId)],
    queryFn: async () => {
      const json = await apiClient.get('/api/v1/workspace/directory');
      return json.data || [];
    },
    staleTime: 120_000
  });

  const enquiry = detailRes?.data || drawer?.payload?.enquiry || null;
  const quotes = quotesRes?.data || [];

  useEffect(() => {
    if (!enquiry) return;
    setStatus(enquiry.status || 'NEW');
    setAssignedTo(enquiry.assigned_to || '');
    setCheckIn(enquiry.check_in_date ? String(enquiry.check_in_date).slice(0, 10) : (enquiry.check_in || ''));
    setCheckOut(enquiry.check_out_date ? String(enquiry.check_out_date).slice(0, 10) : (enquiry.check_out || ''));
    setAdults(String(enquiry.adults_count ?? enquiry.adults ?? 2));
    setChildren(String(enquiry.children_count ?? enquiry.children ?? 0));
  }, [enquiry?.id, enquiry?.status, enquiry?.assigned_to]);

  const canDiscount = useCan('approve_discount', 'discount', {
    discount_pct: Number(discountPct) || 0,
    tenant_id: enquiry?.tenant_id ?? tenantId
  });

  const saveMutation = useMutation({
    mutationFn: (body) => apiClient.patch(`/api/v1/enquiries/${encodeURIComponent(enquiryId)}`, body),
    onSuccess: () => {
      uiToast('✓ Enquiry saved', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.enquiryDetail(tenantId, enquiryId) });
      queryClient.invalidateQueries({ queryKey: ['survya', 'enquiries', String(tenantId)] });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(tenantId) });
      onClose?.();
    }
  });

  const noteMutation = useMutation({
    mutationFn: (note) => apiClient.post(`/api/v1/enquiries/${encodeURIComponent(enquiryId)}/notes`, { note_text: note }),
    onSuccess: () => {
      uiToast('✓ Staff note added', 'success');
      setNoteText('');
      queryClient.invalidateQueries({ queryKey: queryKeys.enquiryDetail(tenantId, enquiryId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.contactDetail(tenantId, enquiry?.contact_id || enquiry?.phone_e164) });
    }
  });

  const quoteMutation = useMutation({
    mutationFn: (payload) => apiClient.post(`/api/v1/enquiries/${encodeURIComponent(enquiryId)}/quotes`, payload),
    onSuccess: () => {
      uiToast('✓ Quotation created', 'success');
      setQuoteAmount('');
      setDiscountPct('0');
      queryClient.invalidateQueries({ queryKey: ['survya', 'enquiries', String(tenantId), 'quotes', String(enquiryId)] });
      queryClient.invalidateQueries({ queryKey: queryKeys.enquiryDetail(tenantId, enquiryId) });
    }
  });

  const sendQuoteMutation = useMutation({
    mutationFn: (qId) => apiClient.post(`/api/v1/quotes/${encodeURIComponent(qId)}/send`, {}),
    onSuccess: () => {
      uiToast('✓ Quotation dispatched', 'success');
      queryClient.invalidateQueries({ queryKey: ['survya', 'enquiries', String(tenantId), 'quotes', String(enquiryId)] });
    }
  });

  const resourceData = enquiry
    ? {
        id: enquiry.id,
        tenant_id: enquiry.tenant_id ?? tenantId,
        assigned_to: enquiry.assigned_to || null
      }
    : undefined;

  return (
    <Drawer
      open
      onClose={onClose}
      width="680px"
      stackIndex={stackIndex}
      title={enquiry?.guest_name || 'Enquiry Details'}
      subtitle={enquiry?.phone_e164 || ''}
      headerActions={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {enquiry && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<PersonOutlineIcon fontSize="small" />}
              onClick={() =>
                openDrawer({
                  type: 'contact',
                  entityId: enquiry.contact_id || null,
                  payload: { phone: enquiry.phone_e164 }
                })
              }
            >
              Contact
            </Button>
          )}
          <Chip size="small" label={status} color={status === 'WON' ? 'success' : status === 'LOST' ? 'error' : 'primary'} />
        </Box>
      }
      footer={
        <>
          <Button variant="outlined" color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Can action="update" resource="enquiry" resourceData={resourceData}>
            <Button
              variant="contained"
              disabled={saveMutation.isPending || !enquiry}
              onClick={() =>
                saveMutation.mutate({
                  status,
                  assigned_to: assignedTo || null,
                  check_in_date: checkIn || null,
                  check_out_date: checkOut || null,
                  adults_count: Number(adults) || 2,
                  children_count: Number(children) || 0
                })
              }
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </Can>
        </>
      }
    >
      {isLoading && !enquiry ? (
        <Stack spacing={1.5}>
          <Skeleton variant="rounded" height={48} />
          <Skeleton variant="rounded" height={160} />
        </Stack>
      ) : (
        <Box>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: '1px solid #E2E8F0', mb: 2 }}>
            <Tab label="Details & Notes" />
            <Tab label={`Quotes (${quotes.length}) & Timeline`} />
          </Tabs>

          {tab === 0 && (
            <Stack spacing={2}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                <FormControl size="small" fullWidth>
                  <InputLabel>Stage</InputLabel>
                  <Select label="Stage" value={status} onChange={(e) => setStatus(e.target.value)}>
                    {STATUS_OPTIONS.map((st) => <MenuItem key={st} value={st}>{st}</MenuItem>)}
                  </Select>
                </FormControl>

                <FormControl size="small" fullWidth>
                  <InputLabel>Owner</InputLabel>
                  <Select label="Owner" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
                    <MenuItem value="">Unassigned</MenuItem>
                    {staffDir.map((st) => (
                      <MenuItem key={st.id} value={st.id}>{st.name}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>

              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.7fr 0.7fr', gap: 1.5 }}>
                <TextField label="Check-In" type="date" size="small" slotProps={{ inputLabel: { shrink: true } }} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
                <TextField label="Check-Out" type="date" size="small" slotProps={{ inputLabel: { shrink: true } }} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
                <TextField label="Adults" type="number" size="small" value={adults} onChange={(e) => setAdults(e.target.value)} />
                <TextField label="Children" type="number" size="small" value={children} onChange={(e) => setChildren(e.target.value)} />
              </Box>

              <Divider />

              <Can action="update" resource="enquiry" resourceData={resourceData}>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <TextField
                    size="small"
                    placeholder="Add internal staff note..."
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    fullWidth
                  />
                  <Button
                    variant="outlined"
                    disabled={!noteText.trim() || noteMutation.isPending}
                    onClick={() => noteMutation.mutate(noteText.trim())}
                  >
                    Add
                  </Button>
                </Box>
              </Can>
            </Stack>
          )}

          {tab === 1 && (
            <Stack spacing={2}>
              <Can action="create" resource="quote" resourceData={resourceData}>
                <Box sx={{ p: 1.5, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#F8FAFC' }}>
                  <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 1 }}>
                    Quick Quotation
                  </Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 0.8fr auto', gap: 1, alignItems: 'center' }}>
                    <TextField
                      size="small"
                      type="number"
                      label="Base Amount (₹)"
                      value={quoteAmount}
                      onChange={(e) => setQuoteAmount(e.target.value)}
                    />
                    <TextField
                      size="small"
                      type="number"
                      label="Discount %"
                      value={discountPct}
                      onChange={(e) => setDiscountPct(e.target.value)}
                    />
                    <Button
                      variant="contained"
                      size="small"
                      disabled={!quoteAmount || Number(quoteAmount) <= 0 || !canDiscount || quoteMutation.isPending}
                      onClick={() => {
                        const base = Number(quoteAmount) || 0;
                        const disc = (base * (Number(discountPct) || 0)) / 100;
                        quoteMutation.mutate({
                          base_amount: base,
                          discount_amount: disc,
                          discount_pct: Number(discountPct) || 0,
                          items: [{ title: enquiry?.room_type_name || 'Stay Package', unit_price: base, quantity: 1 }]
                        });
                      }}
                    >
                      Create
                    </Button>
                  </Box>
                  {!canDiscount && Number(discountPct) > 0 && (
                    <Alert severity="warning" sx={{ mt: 1, py: 0.25 }}>
                      Discount {discountPct}% exceeds your ABAC max_discount_pct allowance.
                    </Alert>
                  )}
                </Box>
              </Can>

              {quotes.length > 0 && (
                <Stack spacing={1}>
                  {quotes.map((q) => (
                    <Box
                      key={q.id}
                      sx={{
                        p: 1.25,
                        borderRadius: 2,
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {q.quote_number} (v{q.version_number || 1}) · ₹{Number(q.total_amount || 0).toLocaleString('en-IN')}
                        </Typography>
                        <Chip size="small" label={q.status} sx={{ mt: 0.5 }} />
                      </Box>
                      <Can action="update" resource="quote" resourceData={resourceData}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<SendOutlinedIcon fontSize="small" />}
                          disabled={sendQuoteMutation.isPending}
                          onClick={() => sendQuoteMutation.mutate(q.id)}
                        >
                          Send
                        </Button>
                      </Can>
                    </Box>
                  ))}
                </Stack>
              )}

              <Divider />

              <CustomerTimelineAndCrmPanel
                token={token}
                contactId={enquiry?.contact_id}
                phone={enquiry?.phone_e164}
                enquiryId={enquiryId}
                compact
              />
            </Stack>
          )}
        </Box>
      )}
    </Drawer>
  );
}
