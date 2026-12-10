import React, { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Switch,
  FormControlLabel,
  IconButton,
  Typography,
  Stack,
  Divider
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Drawer from '../ui/Drawer';
import { uiToast, uiConfirm } from '../ui/FeedbackProvider';
import { Can } from '../auth/Can';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAuth } from '../../context/AuthContext';

const RESOURCES = ['*', 'enquiry', 'inbox', 'booking', 'order', 'product', 'room', 'catalog', 'hospitality', 'contact', 'quote', 'discount', 'export', 'flow', 'campaign', 'settings', 'team', 'billing', 'abac_policy', 'secret', 'tenant', 'audit_log'];
const ACTIONS = ['*', 'read', 'create', 'update', 'delete', 'approve_discount', 'export', 'broadcast', 'manage'];
const PATH_SUGGESTIONS = [
  { label: 'Subject Role', value: 'subject.role' },
  { label: 'Subject User ID', value: 'subject.user_id' },
  { label: 'Subject Department', value: 'subject.department' },
  { label: 'Subject Max Discount %', value: 'subject.max_discount_pct' },
  { label: 'Subject Export Flag', value: 'subject.can_export_data' },
  { label: 'Subject Broadcast Flag', value: 'subject.can_send_broadcast' },
  { label: 'Resource Entity ID', value: 'resource.entity_id' },
  { label: 'Resource Assigned To', value: 'resource.assigned_to' },
  { label: 'Resource Discount %', value: 'resource.discount_pct' },
  { label: 'Resource Tenant ID', value: 'resource.tenant_id' },
  { label: 'Environment Action', value: 'environment.action' }
];
const OPERATORS = ['eq', 'neq', 'in', 'not_in', 'contains', 'lte', 'gte', 'exists'];

function parseInitialConditions(conds) {
  let obj = conds || {};
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch { obj = {}; }
  }
  if (Array.isArray(obj.any)) {
    return { logic: 'any', rules: obj.any.map(normalizeRuleRow) };
  }
  if (Array.isArray(obj.all)) {
    return { logic: 'all', rules: obj.all.map(normalizeRuleRow) };
  }
  if (obj.path && obj.op) {
    return { logic: 'all', rules: [normalizeRuleRow(obj)] };
  }
  return { logic: 'all', rules: [{ path: 'subject.role', op: 'eq', value: 'AGENT', useContextRef: false }] };
}

function normalizeRuleRow(r) {
  const isRef = r.valueFrom !== undefined;
  const rawVal = isRef ? r.valueFrom : r.value;
  return {
    path: r.path || 'subject.role',
    op: r.op || 'eq',
    value: Array.isArray(rawVal) ? rawVal.join(', ') : (rawVal === undefined || rawVal === null ? '' : String(rawVal)),
    useContextRef: isRef
  };
}

function serializeValue(raw, op) {
  const str = String(raw ?? '').trim();
  if (op === 'in' || op === 'not_in') {
    return str.split(',').map((s) => s.trim()).filter(Boolean).map((v) => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : v));
  }
  if (str === 'true') return true;
  if (str === 'false') return false;
  if (str === '' || str === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(str)) return Number(str);
  return str;
}

export default function PolicyDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const existing = drawer?.payload?.policy || null;
  const isNew = !existing?.id || drawer?.mode === 'create' || existing?.is_system_default;

  const initialCond = parseInitialConditions(existing?.conditions_json);
  const [name, setName] = useState(() => existing?.name ? (existing.is_system_default ? `${existing.name} (Override)` : existing.name) : '');
  const [description, setDescription] = useState(() => existing?.description || '');
  const [priority, setPriority] = useState(() => String(existing?.priority ?? 25));
  const [effect, setEffect] = useState(() => existing?.effect || 'DENY');
  const [resource, setResource] = useState(() => existing?.resource || '*');
  const [action, setAction] = useState(() => existing?.action || '*');
  const [isActive, setIsActive] = useState(() => existing?.is_active !== false);
  const [logic, setLogic] = useState(() => initialCond.logic);
  const [rules, setRules] = useState(() => initialCond.rules);

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      isNew
        ? apiClient.post('/api/v1/abac/policies', payload)
        : apiClient.put(`/api/v1/abac/policies/${existing.id}`, payload),
    onSuccess: () => {
      uiToast(isNew ? '✓ ABAC policy created' : '✓ ABAC policy updated', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.abacPolicies(tenantId) });
      queryClient.invalidateQueries({ queryKey: ['survya', 'auth', 'permissions'] });
      onClose?.();
    }
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiClient.del(`/api/v1/abac/policies/${existing.id}`),
    onSuccess: () => {
      uiToast('✓ Policy deleted', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.abacPolicies(tenantId) });
      queryClient.invalidateQueries({ queryKey: ['survya', 'auth', 'permissions'] });
      onClose?.();
    }
  });

  const handleSave = (e) => {
    e?.preventDefault();
    const compiledRules = rules
      .filter((r) => r.path && r.op)
      .map((r) =>
        r.useContextRef
          ? { path: r.path.trim(), op: r.op, valueFrom: String(r.value || '').trim() }
          : { path: r.path.trim(), op: r.op, value: serializeValue(r.value, r.op) }
      );
    saveMutation.mutate({
      name: name.trim(),
      description: description.trim(),
      priority: Number(priority) || 45,
      effect,
      resource,
      action,
      is_active: Boolean(isActive),
      conditions_json: compiledRules.length > 0 ? { [logic]: compiledRules } : {}
    });
  };

  const handleDelete = async () => {
    const ok = await uiConfirm({
      title: 'Delete ABAC policy?',
      message: `Remove "${existing.name}"? This immediately updates permission enforcement.`,
      confirmLabel: 'Delete'
    });
    if (ok) deleteMutation.mutate();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="680px"
      stackIndex={stackIndex}
      title={isNew ? 'New ABAC Policy' : existing?.name || 'ABAC Policy'}
      headerActions={<Chip label={effect} size="small" color={effect === 'DENY' ? 'error' : 'success'} />}
      footer={
        <>
          {!isNew && (
            <Can action="delete" resource="abac_policy">
              <Button color="error" onClick={handleDelete} disabled={deleteMutation.isPending} sx={{ mr: 'auto' }}>
                Delete
              </Button>
            </Can>
          )}
          <Button variant="outlined" color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Can action={isNew ? 'create' : 'update'} resource="abac_policy">
            <Button variant="contained" onClick={handleSave} disabled={saveMutation.isPending || !name.trim()}>
              {saveMutation.isPending ? 'Saving...' : 'Save Policy'}
            </Button>
          </Can>
        </>
      }
    >
      <Stack component="form" onSubmit={handleSave} spacing={2}>
        <TextField
          label="Policy Name"
          size="small"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Restrict Refunds Above Cap"
          fullWidth
        />

        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 1.5 }}>
          <FormControl size="small" fullWidth>
            <InputLabel>Effect</InputLabel>
            <Select label="Effect" value={effect} onChange={(e) => setEffect(e.target.value)}>
              <MenuItem value="ALLOW">ALLOW</MenuItem>
              <MenuItem value="DENY">DENY</MenuItem>
            </Select>
          </FormControl>

          <FormControl size="small" fullWidth>
            <InputLabel>Resource</InputLabel>
            <Select label="Resource" value={resource} onChange={(e) => setResource(e.target.value)}>
              {RESOURCES.map((r) => <MenuItem key={r} value={r}>{r}</MenuItem>)}
            </Select>
          </FormControl>

          <FormControl size="small" fullWidth>
            <InputLabel>Action</InputLabel>
            <Select label="Action" value={action} onChange={(e) => setAction(e.target.value)}>
              {ACTIONS.map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
            </Select>
          </FormControl>

          <TextField
            label="Priority"
            type="number"
            size="small"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            fullWidth
          />
        </Box>

        <TextField
          label="Description"
          size="small"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          fullWidth
        />

        <FormControlLabel
          control={<Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} size="small" />}
          label="Policy Active"
        />

        <Divider />

        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Conditions ({logic === 'all' ? 'ALL must match' : 'ANY must match'})
          </Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Select size="small" value={logic} onChange={(e) => setLogic(e.target.value)} sx={{ minWidth: 110 }}>
              <MenuItem value="all">Match ALL</MenuItem>
              <MenuItem value="any">Match ANY</MenuItem>
            </Select>
            <Button
              size="small"
              variant="outlined"
              startIcon={<AddIcon />}
              onClick={() => setRules((prev) => [...prev, { path: 'subject.role', op: 'eq', value: '', useContextRef: false }])}
            >
              Add Rule
            </Button>
          </Box>
        </Box>

        <Stack spacing={1.25}>
          {rules.map((r, idx) => (
            <Box
              key={idx}
              sx={{
                display: 'grid',
                gridTemplateColumns: '1.5fr 1fr 1.6fr auto auto',
                gap: 1,
                alignItems: 'center',
                p: 1.25,
                borderRadius: 2,
                border: '1px solid #E2E8F0',
                bgcolor: '#F8FAFC'
              }}
            >
              <Select
                size="small"
                value={PATH_SUGGESTIONS.some((p) => p.value === r.path) ? r.path : 'subject.role'}
                onChange={(e) => setRules((prev) => prev.map((it, i) => (i === idx ? { ...it, path: e.target.value } : it)))}
              >
                {PATH_SUGGESTIONS.map((p) => (
                  <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>
                ))}
              </Select>

              <Select
                size="small"
                value={r.op}
                onChange={(e) => setRules((prev) => prev.map((it, i) => (i === idx ? { ...it, op: e.target.value } : it)))}
              >
                {OPERATORS.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
              </Select>

              <TextField
                size="small"
                placeholder={r.useContextRef ? 'subject.user_id' : 'value / a,b'}
                value={r.value}
                onChange={(e) => setRules((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)))}
              />

              <Chip
                size="small"
                label={r.useContextRef ? 'Ref' : 'Val'}
                color={r.useContextRef ? 'primary' : 'default'}
                variant="outlined"
                onClick={() => setRules((prev) => prev.map((it, i) => (i === idx ? { ...it, useContextRef: !it.useContextRef } : it)))}
                title="Toggle comparing against literal value vs. context path (valueFrom)"
              />

              <IconButton
                size="small"
                color="error"
                onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                aria-label="Remove condition"
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Box>
          ))}
        </Stack>
      </Stack>
    </Drawer>
  );
}
