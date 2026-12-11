import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import { Building2, Plus, RefreshCw, Search } from 'lucide-react';
import { apiRequest } from '../../utils/apiClient';
import { formatIndianDate } from '../../utils/indianTime';
import CustomerDetailView from './CustomerDetailView';

const DOMAINS = ['RETAIL_ECOM', 'HOSPITALITY', 'RESTAURANT_FOOD', 'SALON_WELLNESS', 'CLINIC_HEALTH', 'REAL_ESTATE', 'EDUCATION_COACHING', 'B2B_WHOLESALE'];

export default function AdminCustomersTab({ token, flashSuccess, flashError }) {
  const [customers, setCustomers] = useState([]);
  const [providerStatus, setProviderStatus] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    businessName: '',
    ownerName: '',
    ownerEmail: '',
    ownerPhone: '',
    password: '',
    domain: 'RETAIL_ECOM',
    planCode: 'STARTER'
  });

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, provRes] = await Promise.all([
        apiRequest('/api/v1/admin/customers', { token, params: { search } }),
        apiRequest('/api/v1/admin/customers/provider-status', { token })
      ]);
      setCustomers(listRes.data?.customers || []);
      setProviderStatus(provRes.data || null);
    } catch (err) {
      flashError?.(err.message);
    } finally {
      setLoading(false);
    }
  }, [token, search, flashError]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadDirectory();
    });
    return () => { active = false; };
  }, [loadDirectory]);

  const handleCreateCustomer = async () => {
    try {
      const res = await apiRequest('/api/v1/admin/customers', {
        method: 'POST',
        token,
        body: newCustomer
      });
      setCreateOpen(false);
      setNewCustomer({
        businessName: '',
        ownerName: '',
        ownerEmail: '',
        ownerPhone: '',
        password: '',
        domain: 'RETAIL_ECOM',
        planCode: 'STARTER'
      });
      flashSuccess?.(`Customer '${res.data?.businessName}' created on Tenant #${res.data?.tenantId}.`);
      await loadDirectory();
      if (res.data?.tenantId) setSelectedCustomerId(res.data.tenantId);
    } catch (err) {
      flashError?.(err.message);
    }
  };

  if (selectedCustomerId) {
    return (
      <CustomerDetailView
        customerId={selectedCustomerId}
        token={token}
        providerStatus={providerStatus}
        onBack={() => { setSelectedCustomerId(null); loadDirectory(); }}
        flashSuccess={flashSuccess}
        flashError={flashError}
      />
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper elevation={0} sx={{ p: 2, border: '1px solid #E2E8F0', borderRadius: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1.5} mb={2}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Building2 size={18} />
            <Typography variant="h6" fontWeight={700}>Customers & Onboarding</Typography>
          </Stack>
          <Stack direction="row" spacing={1}>
            <TextField
              size="small"
              placeholder="Search business or slug..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              InputProps={{ startAdornment: <Search size={14} style={{ marginRight: 6 }} /> }}
            />
            <Button size="small" variant="outlined" startIcon={<RefreshCw size={14} />} onClick={loadDirectory} disabled={loading}>
              Refresh
            </Button>
            <Button size="small" variant="contained" startIcon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>
              New Customer
            </Button>
          </Stack>
        </Stack>

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Customer</TableCell>
              <TableCell>Tenant</TableCell>
              <TableCell>Domain</TableCell>
              <TableCell>WhatsApp Channel</TableCell>
              <TableCell>Onboarding Status</TableCell>
              <TableCell>Updated</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {customers.map((c) => (
              <TableRow key={c.tenantId} hover>
                <TableCell>
                  <Typography variant="body2" fontWeight={700}>{c.businessName}</Typography>
                  <Typography variant="caption" color="text.secondary">{c.slug}</Typography>
                </TableCell>
                <TableCell>#{c.tenantId}</TableCell>
                <TableCell><Chip size="small" label={c.primaryDomain} variant="outlined" /></TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={c.whatsappStatus?.label || 'Not configured'}
                    color={c.whatsappStatus?.status === 'CONNECTED' ? 'success' : 'default'}
                  />
                </TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={c.onboardingStatus || 'NOT_STARTED'}
                    color={c.onboardingStatus === 'PUBLISHED' ? 'success' : c.onboardingStatus === 'NOT_STARTED' ? 'default' : 'warning'}
                  />
                </TableCell>
                <TableCell>{formatIndianDate(c.onboardingUpdatedAt || c.createdAt)}</TableCell>
                <TableCell align="right">
                  <Button size="small" variant="outlined" onClick={() => setSelectedCustomerId(c.tenantId)}>
                    {c.onboardingStatus === 'NOT_STARTED' ? 'Setup business' : 'Manage'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Create Customer Account</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField size="small" label="Business Name" required value={newCustomer.businessName} onChange={(e) => setNewCustomer({ ...newCustomer, businessName: e.target.value })} />
            <TextField size="small" label="Owner Name" required value={newCustomer.ownerName} onChange={(e) => setNewCustomer({ ...newCustomer, ownerName: e.target.value })} />
            <TextField size="small" label="Owner Email" type="email" required value={newCustomer.ownerEmail} onChange={(e) => setNewCustomer({ ...newCustomer, ownerEmail: e.target.value })} />
            <TextField size="small" label="Owner Phone (E.164)" value={newCustomer.ownerPhone} onChange={(e) => setNewCustomer({ ...newCustomer, ownerPhone: e.target.value })} />
            <TextField size="small" label="Initial Password" type="password" required value={newCustomer.password} onChange={(e) => setNewCustomer({ ...newCustomer, password: e.target.value })} />
            <FormControl size="small">
              <InputLabel>Primary Domain</InputLabel>
              <Select label="Primary Domain" value={newCustomer.domain} onChange={(e) => setNewCustomer({ ...newCustomer, domain: e.target.value })}>
                {DOMAINS.map((d) => <MenuItem key={d} value={d}>{d}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Plan</InputLabel>
              <Select label="Plan" value={newCustomer.planCode} onChange={(e) => setNewCustomer({ ...newCustomer, planCode: e.target.value })}>
                <MenuItem value="STARTER">STARTER</MenuItem>
                <MenuItem value="GROWTH">GROWTH</MenuItem>
                <MenuItem value="ENTERPRISE">ENTERPRISE</MenuItem>
              </Select>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleCreateCustomer}>Create Customer</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
