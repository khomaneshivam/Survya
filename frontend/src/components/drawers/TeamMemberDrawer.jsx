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
  Typography,
  Stack,
  Divider,
  Autocomplete
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Drawer from '../ui/Drawer';
import { uiToast } from '../ui/FeedbackProvider';
import { Can } from '../auth/Can';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAuth } from '../../context/AuthContext';

export default function TeamMemberDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const member = drawer?.payload?.member || {};
  const userId = drawer?.entityId || member?.id;

  const initAttrs = member?.attributes || {};
  const [role, setRole] = useState(
    () => String(member?.canonicalRole || member?.workspaceRole || member?.workspace_role || 'AGENT').toUpperCase()
  );
  const [department, setDepartment] = useState(() => initAttrs.department || '');
  const [maxDiscountPct, setMaxDiscountPct] = useState(() => String(initAttrs.max_discount_pct ?? 10));
  const [maxRefundAmount, setMaxRefundAmount] = useState(() => String(initAttrs.max_refund_amount ?? 0));
  const [canExportData, setCanExportData] = useState(() => Boolean(initAttrs.can_export_data));
  const [canSendBroadcast, setCanSendBroadcast] = useState(() => Boolean(initAttrs.can_send_broadcast));
  const [assignedEntityIds, setAssignedEntityIds] = useState(() =>
    Array.isArray(initAttrs.assigned_entity_ids) ? initAttrs.assigned_entity_ids.map(Number) : []
  );

  const { data: entitiesData = [] } = useQuery({
    queryKey: ['survya', 'entities', String(tenantId)],
    queryFn: async () => {
      const json = await apiClient.get('/api/v1/entities');
      return json.entities || json.data || [];
    },
    staleTime: 60_000
  });

  const mutation = useMutation({
    mutationFn: (body) => apiClient.put(`/api/v1/team/${encodeURIComponent(userId)}/attributes`, body),
    onSuccess: () => {
      uiToast('✓ Team member access updated', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.teamMembers(tenantId) });
      queryClient.invalidateQueries({ queryKey: ['survya', 'auth', 'permissions'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.auditLogs(tenantId) });
      onClose?.();
    }
  });

  const handleSave = (e) => {
    e?.preventDefault();
    mutation.mutate({
      role,
      attributes: {
        department: department.trim(),
        assigned_entity_ids: assignedEntityIds,
        max_discount_pct: Number(maxDiscountPct) || 0,
        max_refund_amount: Number(maxRefundAmount) || 0,
        can_export_data: Boolean(canExportData),
        can_send_broadcast: Boolean(canSendBroadcast)
      }
    });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="520px"
      stackIndex={stackIndex}
      title={member?.name || 'Member Access'}
      subtitle={member?.email || String(userId || '')}
      headerActions={
        <Chip
          label={role}
          size="small"
          color={role === 'TENANT_ADMIN' ? 'primary' : role === 'MANAGER' ? 'secondary' : 'default'}
        />
      }
      footer={
        <>
          <Button variant="outlined" color="inherit" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Can action="manage" resource="team">
            <Button variant="contained" onClick={handleSave} disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving...' : 'Save Access'}
            </Button>
          </Can>
        </>
      }
    >
      <Stack component="form" onSubmit={handleSave} spacing={2.25}>
        <FormControl fullWidth size="small">
          <InputLabel id="abac-member-role-label">Workspace Role</InputLabel>
          <Select
            labelId="abac-member-role-label"
            label="Workspace Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <MenuItem value="TENANT_ADMIN">TENANT_ADMIN (Full Workspace)</MenuItem>
            <MenuItem value="MANAGER">MANAGER (Assigned Scope)</MenuItem>
            <MenuItem value="AGENT">AGENT (Assigned Leads & Capped Discounts)</MenuItem>
            <MenuItem value="VIEWER">VIEWER (Read-Only)</MenuItem>
          </Select>
        </FormControl>

        <TextField
          label="Department"
          size="small"
          placeholder="e.g. reservations, retail, support"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          fullWidth
        />

        <Autocomplete
          multiple
          options={entitiesData}
          getOptionLabel={(opt) => `${opt.name} (#${opt.id})`}
          value={entitiesData.filter((ent) => assignedEntityIds.includes(Number(ent.id)))}
          onChange={(_, selected) => setAssignedEntityIds(selected.map((s) => Number(s.id)))}
          renderInput={(params) => (
            <TextField
              {...params}
              size="small"
              label="Assigned Properties / Stores"
              placeholder="Leave empty for all tenant entities"
            />
          )}
        />

        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <TextField
            label="Max Discount Cap (%)"
            type="number"
            size="small"
            inputProps={{ min: 0, max: 100 }}
            value={maxDiscountPct}
            onChange={(e) => setMaxDiscountPct(e.target.value)}
            fullWidth
          />
          <TextField
            label="Max Refund Cap (₹)"
            type="number"
            size="small"
            inputProps={{ min: 0 }}
            value={maxRefundAmount}
            onChange={(e) => setMaxRefundAmount(e.target.value)}
            fullWidth
          />
        </Box>

        <Divider />

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
            Operational Capabilities
          </Typography>
          <FormControlLabel
            control={<Switch checked={canExportData} onChange={(e) => setCanExportData(e.target.checked)} size="small" />}
            label="Allow Data Exports (CSV / Excel)"
          />
          <FormControlLabel
            control={<Switch checked={canSendBroadcast} onChange={(e) => setCanSendBroadcast(e.target.checked)} size="small" />}
            label="Allow WhatsApp Broadcasts"
          />
        </Box>
      </Stack>
    </Drawer>
  );
}
