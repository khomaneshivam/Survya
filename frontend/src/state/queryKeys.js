/**
 * Typed / structured TanStack Query key factory ensuring exact multi-tenant cache isolation
 * and predictable cross-view invalidations when records change inside Drawers.
 */
const normalizeTenant = (tenantId) => String(tenantId || 'default');
const normalizeFilters = (filters) => {
  if (!filters || typeof filters !== 'object') return {};
  const clean = {};
  for (const key of Object.keys(filters).sort()) {
    const val = filters[key];
    if (val !== undefined && val !== null && val !== '') {
      clean[key] = val;
    }
  }
  return clean;
};

export const queryKeys = {
  all: ['survya'],

  permissions: (userId, tenantId) => [
    'survya',
    'auth',
    'permissions',
    normalizeTenant(tenantId),
    String(userId || 'anon')
  ],

  dashboard: (tenantId, filters) => [
    'survya',
    'dashboard',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  enquiries: (tenantId, filters) => [
    'survya',
    'enquiries',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  enquiryDetail: (tenantId, enquiryId) => [
    'survya',
    'enquiries',
    normalizeTenant(tenantId),
    'detail',
    String(enquiryId || '')
  ],

  crmRecords: (tenantId, filters) => [
    'survya',
    'crm',
    'records',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  transactions: (tenantId, filters) => [
    'survya',
    'transactions',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  transactionDetail: (tenantId, id) => [
    'survya',
    'transactions',
    normalizeTenant(tenantId),
    'detail',
    String(id || '')
  ],

  inbox: (tenantId, filters) => [
    'survya',
    'inbox',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  conversation: (tenantId, phone) => [
    'survya',
    'inbox',
    normalizeTenant(tenantId),
    'conversation',
    String(phone || '')
  ],

  contacts: (tenantId, filters) => [
    'survya',
    'contacts',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  contactDetail: (tenantId, contactId) => [
    'survya',
    'contacts',
    normalizeTenant(tenantId),
    'detail',
    String(contactId || '')
  ],

  products: (tenantId, filters) => [
    'survya',
    'ecom',
    'products',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  ecomOrders: (tenantId, filters) => [
    'survya',
    'ecom',
    'orders',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  ecomOrderDetail: (tenantId, orderId) => [
    'survya',
    'ecom',
    'orders',
    normalizeTenant(tenantId),
    'detail',
    String(orderId || '')
  ],

  ecomInventory: (tenantId, filters) => [
    'survya',
    'ecom',
    'inventory',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  ecomStore: (tenantId) => ['survya', 'ecom', 'store', normalizeTenant(tenantId)],
  ecomPromotions: (tenantId) => ['survya', 'ecom', 'promotions', normalizeTenant(tenantId)],
  ecomAnalytics: (tenantId) => ['survya', 'ecom', 'analytics', normalizeTenant(tenantId)],

  hospitalityProperties: (tenantId) => ['survya', 'hospitality', 'properties', normalizeTenant(tenantId)],
  hospitalityRooms: (tenantId, propertyId) => [
    'survya',
    'hospitality',
    'rooms',
    normalizeTenant(tenantId),
    String(propertyId || 'all')
  ],

  catalogItems: (tenantId, entityId) => [
    'survya',
    'catalog',
    normalizeTenant(tenantId),
    String(entityId || 'all')
  ],

  teamMembers: (tenantId) => ['survya', 'team', normalizeTenant(tenantId)],
  abacPolicies: (tenantId) => ['survya', 'abac', 'policies', normalizeTenant(tenantId)],
  auditLogs: (tenantId, filters) => [
    'survya',
    'auditLogs',
    normalizeTenant(tenantId),
    normalizeFilters(filters)
  ],

  workspaces: () => ['survya', 'agency', 'workspaces'],
  phoneNumbers: (tenantId) => ['survya', 'whatsapp', 'lines', normalizeTenant(tenantId)],
  studioExperiences: (tenantId) => ['survya', 'studio', 'experiences', normalizeTenant(tenantId)]
};

export default queryKeys;
