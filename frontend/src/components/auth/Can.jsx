import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAppStore } from '../../state/useAppStore';

function resolvePath(obj, dotPath) {
  if (!dotPath || typeof dotPath !== 'string') return undefined;
  const parts = dotPath.split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === 'number' || typeof b === 'number') {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
  }
  return String(a) === String(b);
}

function evaluateSinglePredicate(pred, ctx) {
  if (!pred || typeof pred !== 'object') return true;
  const op = String(pred.op || 'eq').toLowerCase();
  const actual = resolvePath(ctx, pred.path);
  const expected = pred.valueFrom !== undefined ? resolvePath(ctx, pred.valueFrom) : pred.value;

  switch (op) {
    case 'exists': {
      const hasVal = actual !== undefined && actual !== null && actual !== '';
      return expected === false ? !hasVal : hasVal;
    }
    case 'eq':
      return valuesEqual(actual, expected);
    case 'neq':
      return !valuesEqual(actual, expected);
    case 'in': {
      if (Array.isArray(expected)) return expected.some((item) => valuesEqual(actual, item));
      if (Array.isArray(actual)) return actual.some((item) => valuesEqual(item, expected));
      return false;
    }
    case 'not_in': {
      if (Array.isArray(expected)) return !expected.some((item) => valuesEqual(actual, item));
      if (Array.isArray(actual)) return !actual.some((item) => valuesEqual(item, expected));
      return true;
    }
    case 'contains': {
      if (Array.isArray(actual)) return actual.some((item) => valuesEqual(item, expected));
      if (typeof actual === 'string' && expected != null) {
        return actual.toLowerCase().includes(String(expected).toLowerCase());
      }
      return false;
    }
    case 'lte': {
      const aNum = Number(actual);
      const eNum = Number(expected);
      return !Number.isNaN(aNum) && !Number.isNaN(eNum) && aNum <= eNum;
    }
    case 'gte': {
      const aNum = Number(actual);
      const eNum = Number(expected);
      return !Number.isNaN(aNum) && !Number.isNaN(eNum) && aNum >= eNum;
    }
    default:
      return false;
  }
}

export function evaluateClientConditionTree(node, ctx) {
  if (!node || (typeof node === 'object' && Object.keys(node).length === 0)) return true;
  if (Array.isArray(node.all)) return node.all.every((child) => evaluateClientConditionTree(child, ctx));
  if (Array.isArray(node.any)) return node.any.some((child) => evaluateClientConditionTree(child, ctx));
  if (node.path && node.op) return evaluateSinglePredicate(node, ctx);
  return false;
}

function normalizeFallbackRole(user, isPlatformAdmin, isWorkspaceAdmin) {
  if (isPlatformAdmin || String(user?.role || '').toUpperCase() === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (user?.canonical_role) return String(user.canonical_role).toUpperCase();
  if (isWorkspaceAdmin) return 'TENANT_ADMIN';
  const raw = String(user?.workspace_role || user?.role || '').toUpperCase();
  if (['MANAGER', 'STORE_MANAGER', 'INVENTORY_MANAGER', 'PURCHASING_MANAGER', 'ACCOUNTANT'].includes(raw)) {
    return 'MANAGER';
  }
  if (['READ_ONLY_VIEWER', 'VIEWER'].includes(raw)) return 'VIEWER';
  if (raw === 'USER') return 'LEGACY_STANDALONE';
  return 'AGENT';
}

export function evaluateClientAbac({ subject, action, resource, resourceData = {}, policies = [] }) {
  if (!subject) return false;
  const cleanAction = String(action || 'read').trim().toLowerCase();
  const cleanResource = String(resource || '').trim().toLowerCase();

  // Hard tenant boundary check
  if (
    subject.role !== 'SUPER_ADMIN' &&
    !subject.isPlatformAdmin &&
    resourceData?.tenant_id !== undefined &&
    resourceData?.tenant_id !== null &&
    Number(resourceData.tenant_id) !== Number(subject.tenant_id)
  ) {
    return false;
  }

  if (!Array.isArray(policies) || policies.length === 0) {
    if (subject.role === 'SUPER_ADMIN' || subject.role === 'TENANT_ADMIN') return true;
    if (subject.role === 'VIEWER') {
      return cleanAction === 'read' && ['dashboard', 'enquiry', 'booking', 'order', 'contact', 'product', 'room', 'report', 'catalog', 'hospitality'].includes(cleanResource);
    }
    return false;
  }

  const resCtx = {
    ...(resourceData && typeof resourceData === 'object' ? resourceData : {}),
    type: cleanResource
  };
  const envCtx = {
    action: cleanAction,
    resource: cleanResource,
    method: cleanAction === 'read' ? 'GET' : cleanAction === 'delete' ? 'DELETE' : 'POST'
  };
  const ctx = { subject, resource: resCtx, environment: envCtx };

  const applicable = [...policies]
    .filter((p) => {
      if (p.is_active === false || Number(p.is_active ?? 1) === 0) return false;
      const pRes = String(p.resource || '*').toLowerCase();
      const pAct = String(p.action || '*').toLowerCase();
      return (pRes === '*' || pRes === cleanResource) && (pAct === '*' || pAct === cleanAction);
    })
    .sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));

  let allowed = false;
  for (const pol of applicable) {
    let conds = pol.conditions_json || {};
    if (typeof conds === 'string') {
      try { conds = JSON.parse(conds); } catch { conds = {}; }
    }
    if (!evaluateClientConditionTree(conds, ctx)) continue;
    const effect = String(pol.effect || 'ALLOW').toUpperCase();
    if (effect === 'DENY') return false;
    if (effect === 'ALLOW') allowed = true;
  }
  return allowed;
}

export function usePermissions() {
  const { user, token, isAuthenticated, isPlatformAdmin, isWorkspaceAdmin } = useAuth();
  const storeWsId = useAppStore((s) => s.activeWorkspaceId);
  const tenantId = storeWsId || user?.tenant_id || 1;

  const query = useQuery({
    queryKey: queryKeys.permissions(user?.id, tenantId),
    queryFn: () => apiClient.unwrap('/api/v1/auth/permissions'),
    enabled: Boolean(isAuthenticated && token && user?.id),
    staleTime: 5 * 60_000
  });

  const subject = useMemo(() => {
    const remote = query.data;
    const rawAttrs = remote?.attributes || user?.attributes || {};
    const assignedIds = Array.isArray(rawAttrs.assigned_entity_ids)
      ? rawAttrs.assigned_entity_ids.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
      : [];
    const role = remote?.role || normalizeFallbackRole(user, isPlatformAdmin, isWorkspaceAdmin);
    return {
      user_id: String(remote?.userId || user?.id || ''),
      tenant_id: Number(remote?.tenantId || tenantId),
      role,
      raw_role: remote?.rawRole || user?.workspace_role || user?.role || '',
      isPlatformAdmin: Boolean(remote?.isPlatformAdmin ?? isPlatformAdmin),
      isWorkspaceAdmin: Boolean(remote?.isWorkspaceAdmin ?? isWorkspaceAdmin),
      permissions: remote?.permissions || user?.permissions || [],
      department: rawAttrs.department || '',
      assigned_entity_ids: assignedIds,
      has_assigned_entities: assignedIds.length > 0,
      max_discount_pct: Number(rawAttrs.max_discount_pct ?? (role === 'TENANT_ADMIN' || role === 'SUPER_ADMIN' ? 100 : 0)),
      max_refund_amount: Number(rawAttrs.max_refund_amount ?? 0),
      can_export_data: Boolean(rawAttrs.can_export_data ?? (role === 'TENANT_ADMIN' || role === 'SUPER_ADMIN')),
      can_send_broadcast: Boolean(rawAttrs.can_send_broadcast ?? (role === 'TENANT_ADMIN' || role === 'SUPER_ADMIN')),
      attributes: rawAttrs
    };
  }, [query.data, user, tenantId, isPlatformAdmin, isWorkspaceAdmin]);

  return {
    ...query,
    subject,
    policies: query.data?.policies || [],
    entitlements: query.data?.entitlements || user?.entitlements || null
  };
}

export function useCan(action, resource, resourceData = undefined) {
  const { subject, policies } = usePermissions();
  return useMemo(
    () => evaluateClientAbac({ subject, action, resource, resourceData, policies }),
    [subject, action, resource, resourceData, policies]
  );
}

export function Can({ action, resource, resourceData = undefined, fallback = null, children }) {
  const allowed = useCan(action, resource, resourceData);
  return allowed ? children : fallback;
}

export default Can;
