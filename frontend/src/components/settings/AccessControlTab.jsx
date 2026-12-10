import React, { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Tabs,
  Tab,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Stack,
  Alert,
  Typography,
  Paper,
  IconButton,
  Tooltip
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useMutation, useQuery } from '@tanstack/react-query';
import DataTable from '../ui/DataTable';
import { Can } from '../auth/Can';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAppStore } from '../../state/useAppStore';
import { useAuth } from '../../context/AuthContext';

export default function AccessControlTab({ onInviteMember }) {
  const { user } = useAuth();
  const tenantId = user?.tenant_id || 1;
  const openDrawer = useAppStore((s) => s.openDrawer);
  const [subTab, setSubTab] = useState(0);

  // Audit filter state
  const [auditDecisionFilter, setAuditDecisionFilter] = useState('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  // Simulator state
  const [simSubjectUserId, setSimSubjectUserId] = useState('');
  const [simRole, setSimRole] = useState('AGENT');
  const [simAction, setSimAction] = useState('approve_discount');
  const [simResource, setSimResource] = useState('discount');
  const [simDiscountPct, setSimDiscountPct] = useState('15');
  const [simEntityId, setSimEntityId] = useState('');
  const [simAssignedTo, setSimAssignedTo] = useState('');

  const { data: teamMembers = [], isLoading: loadingTeam } = useQuery({
    queryKey: queryKeys.teamMembers(tenantId),
    queryFn: async () => {
      const json = await apiClient.get('/api/v1/workspace/users');
      return json.data || [];
    },
    staleTime: 30_000
  });

  const { data: policies = [], isLoading: loadingPolicies } = useQuery({
    queryKey: queryKeys.abacPolicies(tenantId),
    queryFn: async () => {
      const json = await apiClient.get('/api/v1/abac/policies');
      return json.data || [];
    },
    enabled: subTab === 1 || subTab === 2,
    staleTime: 30_000
  });

  const { data: auditRes, isLoading: loadingAudit, refetch: refetchAudit } = useQuery({
    queryKey: queryKeys.auditLogs(tenantId, { decision: auditDecisionFilter, search: auditSearch }),
    queryFn: () =>
      apiClient.get('/api/v1/workspace/audit-logs', {
        params: {
          limit: 100,
          search: auditSearch || undefined
        }
      }),
    enabled: subTab === 3,
    staleTime: 15_000
  });

  const simMutation = useMutation({
    mutationFn: (payload) => apiClient.post('/api/v1/abac/simulate', payload)
  });

  const filteredAuditLogs = (auditRes?.data || []).filter((log) => {
    if (auditDecisionFilter === 'DENY') return String(log.decision || '').toUpperCase() === 'DENY';
    return true;
  });

  const teamColumns = [
    {
      key: 'name',
      header: 'Member',
      sortable: true,
      render: (v, m) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{v}</Typography>
          <Typography variant="caption" color="text.secondary">{m.email}</Typography>
        </Box>
      )
    },
    {
      key: 'canonicalRole',
      header: 'Role',
      sortable: true,
      render: (_, m) => {
        const r = m.canonicalRole || m.workspaceRole || 'AGENT';
        return <Chip size="small" label={r} color={r === 'TENANT_ADMIN' ? 'primary' : r === 'MANAGER' ? 'secondary' : 'default'} variant="outlined" />;
      }
    },
    {
      key: 'attributes',
      header: 'Department & Scope',
      render: (attrs) => {
        const dept = attrs?.department || '—';
        const cnt = Array.isArray(attrs?.assigned_entity_ids) ? attrs.assigned_entity_ids.length : 0;
        return `${dept} · ${cnt > 0 ? `${cnt} entities` : 'All'}`;
      }
    },
    {
      key: 'caps',
      header: 'Max Discount',
      align: 'right',
      render: (_, m) => `${m.attributes?.max_discount_pct ?? (m.canonicalRole === 'TENANT_ADMIN' ? 100 : 0)}%`
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (_, m) => (
        <Can action="manage" resource="team">
          <Tooltip title="Edit Access Attributes">
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                openDrawer({ type: 'teamMember', entityId: m.id, payload: { member: m } });
              }}
              aria-label={`Edit ${m.name}`}
            >
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Can>
      )
    }
  ];

  const policyColumns = [
    {
      key: 'name',
      header: 'Policy',
      sortable: true,
      render: (v, p) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{v}</Typography>
          {p.is_system_default && <Chip size="small" label="System Default" sx={{ mt: 0.25, height: 18, fontSize: '10px' }} />}
        </Box>
      )
    },
    {
      key: 'effect',
      header: 'Effect',
      render: (v) => <Chip size="small" label={v} color={v === 'DENY' ? 'error' : 'success'} />
    },
    {
      key: 'resource',
      header: 'Resource / Action',
      render: (v, p) => <Typography variant="caption" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{v} : {p.action}</Typography>
    },
    {
      key: 'priority',
      header: 'Priority',
      align: 'right',
      sortable: true
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (_, p) => (
        <Can action="update" resource="abac_policy">
          <Tooltip title={p.is_system_default ? 'Create override based on rule' : 'Edit policy'}>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                openDrawer({ type: 'policy', entityId: p.id, mode: p.is_system_default ? 'create' : 'edit', payload: { policy: p } });
              }}
              aria-label={`Edit ${p.name}`}
            >
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Can>
      )
    }
  ];

  const auditColumns = [
    {
      key: 'created_at',
      header: 'Timestamp',
      render: (v) => (v ? String(v).replace('T', ' ').slice(0, 19) : '—')
    },
    {
      key: 'user_name',
      header: 'Actor',
      render: (v, row) => v || row.user_email || row.user_id || 'System'
    },
    {
      key: 'action',
      header: 'Action',
      render: (v) => <Typography variant="caption" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{v}</Typography>
    },
    {
      key: 'resource',
      header: 'Resource',
      render: (v, row) => `${v || row.entity_type || '—'}${row.resource_id || row.entity_id ? ` #${row.resource_id || row.entity_id}` : ''}`
    },
    {
      key: 'decision',
      header: 'Decision',
      render: (v) => {
        const d = String(v || 'INFO').toUpperCase();
        return <Chip size="small" label={d} color={d === 'DENY' ? 'error' : d === 'ALLOW' ? 'success' : 'default'} variant="outlined" />;
      }
    }
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
        <Tabs value={subTab} onChange={(_, v) => setSubTab(v)} variant="scrollable" scrollButtons="auto">
          <Tab label="Team Attributes" />
          <Tab label="ABAC Policies" />
          <Tab label="Policy Simulator" />
          <Tab label="Audit Log" />
        </Tabs>

        {subTab === 0 && typeof onInviteMember === 'function' && (
          <Can action="create" resource="team">
            <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={onInviteMember}>
              Add Member
            </Button>
          </Can>
        )}

        {subTab === 1 && (
          <Can action="create" resource="abac_policy">
            <Button
              variant="contained"
              size="small"
              startIcon={<AddIcon />}
              onClick={() => openDrawer({ type: 'policy', mode: 'create' })}
            >
              New Policy
            </Button>
          </Can>
        )}
      </Box>

      {subTab === 0 && (
        <DataTable
          columns={teamColumns}
          data={teamMembers}
          loading={loadingTeam}
          emptyTitle="No workspace members found"
          onRowClick={(m) => openDrawer({ type: 'teamMember', entityId: m.id, payload: { member: m } })}
        />
      )}

      {subTab === 1 && (
        <DataTable
          columns={policyColumns}
          data={policies}
          loading={loadingPolicies}
          emptyTitle="No ABAC policies configured"
          onRowClick={(p) =>
            openDrawer({
              type: 'policy',
              entityId: p.id,
              mode: p.is_system_default ? 'create' : 'edit',
              payload: { policy: p }
            })
          }
        />
      )}

      {subTab === 2 && (
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 1fr' }, gap: 1.5 }}>
              <FormControl size="small" fullWidth>
                <InputLabel>Subject User</InputLabel>
                <Select
                  label="Subject User"
                  value={simSubjectUserId}
                  onChange={(e) => setSimSubjectUserId(e.target.value)}
                >
                  <MenuItem value="">Simulate by Role</MenuItem>
                  {teamMembers.map((m) => (
                    <MenuItem key={m.id} value={m.id}>{m.name} ({m.canonicalRole || m.workspaceRole})</MenuItem>
                  ))}
                </Select>
              </FormControl>

              {!simSubjectUserId && (
                <FormControl size="small" fullWidth>
                  <InputLabel>Subject Role</InputLabel>
                  <Select label="Subject Role" value={simRole} onChange={(e) => setSimRole(e.target.value)}>
                    <MenuItem value="TENANT_ADMIN">TENANT_ADMIN</MenuItem>
                    <MenuItem value="MANAGER">MANAGER</MenuItem>
                    <MenuItem value="AGENT">AGENT</MenuItem>
                    <MenuItem value="VIEWER">VIEWER</MenuItem>
                  </Select>
                </FormControl>
              )}

              <FormControl size="small" fullWidth>
                <InputLabel>Action</InputLabel>
                <Select label="Action" value={simAction} onChange={(e) => setSimAction(e.target.value)}>
                  {['read', 'create', 'update', 'delete', 'approve_discount', 'export', 'broadcast', 'manage'].map((a) => (
                    <MenuItem key={a} value={a}>{a}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl size="small" fullWidth>
                <InputLabel>Resource</InputLabel>
                <Select label="Resource" value={simResource} onChange={(e) => setSimResource(e.target.value)}>
                  {['enquiry', 'inbox', 'booking', 'order', 'discount', 'product', 'room', 'flow', 'campaign', 'settings', 'team', 'billing', 'abac_policy', 'tenant'].map((r) => (
                    <MenuItem key={r} value={r}>{r}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              <TextField
                label="Resource Discount %"
                type="number"
                size="small"
                value={simDiscountPct}
                onChange={(e) => setSimDiscountPct(e.target.value)}
              />

              <TextField
                label="Resource Entity ID (optional)"
                type="number"
                size="small"
                value={simEntityId}
                onChange={(e) => setSimEntityId(e.target.value)}
              />

              <TextField
                label="Assigned User ID (optional)"
                size="small"
                value={simAssignedTo}
                onChange={(e) => setSimAssignedTo(e.target.value)}
              />
            </Box>

            <Box>
              <Button
                variant="contained"
                startIcon={<PlayArrowRoundedIcon />}
                disabled={simMutation.isPending}
                onClick={() =>
                  simMutation.mutate({
                    subjectUserId: simSubjectUserId || undefined,
                    subjectRole: simSubjectUserId ? undefined : simRole,
                    action: simAction,
                    resource: simResource,
                    resourceData: {
                      tenant_id: tenantId,
                      discount_pct: simDiscountPct ? Number(simDiscountPct) : undefined,
                      entity_id: simEntityId ? Number(simEntityId) : undefined,
                      assigned_to: simAssignedTo.trim() || undefined
                    }
                  })
                }
              >
                {simMutation.isPending ? 'Evaluating...' : 'Run Simulation'}
              </Button>
            </Box>

            {simMutation.data?.data && (
              <Box sx={{ pt: 1 }}>
                <Alert severity={simMutation.data.data.allowed ? 'success' : 'error'}>
                  <strong>{simMutation.data.data.decision}</strong> — {simMutation.data.data.reason}
                </Alert>
                <Stack spacing={0.75} sx={{ mt: 1.5 }}>
                  {(simMutation.data.data.trace || []).map((t, i) => (
                    <Box
                      key={i}
                      sx={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        px: 1.5,
                        py: 0.75,
                        borderRadius: 1.5,
                        border: '1px solid #E2E8F0',
                        bgcolor: t.matched ? (t.effect === 'DENY' ? '#FEF2F2' : '#EDF4E6') : '#F8FAFC'
                      }}
                    >
                      <Typography variant="caption" sx={{ fontWeight: 600 }}>
                        [{t.priority}] {t.name} ({t.effect})
                      </Typography>
                      <Chip size="small" label={t.matched ? 'MATCHED' : 'SKIPPED'} variant="outlined" />
                    </Box>
                  ))}
                </Stack>
              </Box>
            )}
          </Stack>
        </Paper>
      )}

      {subTab === 3 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <TextField
              size="small"
              placeholder="Search actor, action, resource..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              sx={{ minWidth: 240 }}
            />
            <Select
              size="small"
              value={auditDecisionFilter}
              onChange={(e) => setAuditDecisionFilter(e.target.value)}
            >
              <MenuItem value="ALL">All Events</MenuItem>
              <MenuItem value="DENY">DENY Decisions Only</MenuItem>
            </Select>
            <Button size="small" variant="outlined" startIcon={<RefreshIcon />} onClick={() => refetchAudit()}>
              Refresh
            </Button>
          </Box>
          <DataTable
            columns={auditColumns}
            data={filteredAuditLogs}
            loading={loadingAudit}
            emptyTitle="No matching audit events"
          />
        </Box>
      )}
    </Box>
  );
}
