import { fetchWithAuth } from './apiAuth';

async function ecomFetch(path, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const res = await fetchWithAuth(`/api/v1/ecom${path}`, {
    ...options,
    headers: {
      ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : {}; } catch (_) { json = { success: res.ok, raw: text }; }
  if (!res.ok || json?.success === false) {
    throw new Error(json?.message || `Request failed (${res.status})`);
  }
  return json?.data !== undefined ? json.data : json;
}

export const ecomApi = {
  getCapabilities: () => ecomFetch('/capabilities'),
  seedDemoStore: (payload = {}) => ecomFetch('/demo/seed', { method: 'POST', body: JSON.stringify(payload) }),
  getStore: () => ecomFetch('/store'),
  updateStore: (payload) => ecomFetch('/store', { method: 'PUT', body: JSON.stringify(payload) }),

  listWarehouses: () => ecomFetch('/warehouses'),
  createWarehouse: (payload) => ecomFetch('/warehouses', { method: 'POST', body: JSON.stringify(payload) }),
  listAttributes: () => ecomFetch('/attributes'),
  upsertAttribute: (payload) => ecomFetch('/attributes', { method: 'POST', body: JSON.stringify(payload) }),

  listProducts: (q = '') => ecomFetch(`/products${q ? `?search=${encodeURIComponent(q)}` : ''}`),
  createProduct: (payload) => ecomFetch('/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateProduct: (id, payload) => ecomFetch(`/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProduct: (id) => ecomFetch(`/products/${id}`, { method: 'DELETE' }),
  createVariant: (productId, payload) => ecomFetch(`/products/${productId}/variants`, { method: 'POST', body: JSON.stringify(payload) }),
  updateVariant: (variantId, payload) => ecomFetch(`/variants/${variantId}`, { method: 'PUT', body: JSON.stringify(payload) }),
  uploadImage: async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetchWithAuth('/api/upload/media', { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok || json?.success === false) {
      throw new Error(json?.message || `Upload failed (${res.status})`);
    }
    return json;
  },
  importProductsCsv: (csvText) => ecomFetch('/products/import-csv', { method: 'POST', body: JSON.stringify({ csvText }) }),

  getInventoryBalances: (params = '') => ecomFetch(`/inventory/balances${params ? `?${params}` : ''}`),
  getInventoryLedger: (limit = 100) => ecomFetch(`/inventory/ledger?limit=${limit}`),
  adjustInventory: (payload) => ecomFetch('/inventory/adjust', { method: 'POST', body: JSON.stringify(payload) }),
  transferInventory: (payload) => ecomFetch('/inventory/transfer', { method: 'POST', body: JSON.stringify(payload) }),

  listSuppliers: () => ecomFetch('/suppliers'),
  createSupplier: (payload) => ecomFetch('/suppliers', { method: 'POST', body: JSON.stringify(payload) }),
  getPayables: () => ecomFetch('/suppliers/payables'),
  listPurchaseOrders: () => ecomFetch('/purchase-orders'),
  createPurchaseOrder: (payload) => ecomFetch('/purchase-orders', { method: 'POST', body: JSON.stringify(payload) }),
  receivePurchaseOrder: (poId, payload) => ecomFetch(`/purchase-orders/${poId}/receive`, { method: 'POST', body: JSON.stringify(payload) }),
  createPurchaseInvoice: (payload) => ecomFetch('/purchase-invoices', { method: 'POST', body: JSON.stringify(payload) }),
  recordSupplierPayment: (payload) => ecomFetch('/supplier-payments', { method: 'POST', body: JSON.stringify(payload) }),

  listOrders: (params = '') => ecomFetch(`/orders${params ? `?${params}` : ''}`),
  createManualOrder: (payload) => ecomFetch('/orders', { method: 'POST', body: JSON.stringify(payload) }),
  getOrder: (id) => ecomFetch(`/orders/${id}`),
  updateOrderStage: (id, stage, notes = '') => ecomFetch(`/orders/${id}/stage`, { method: 'PATCH', body: JSON.stringify({ stage, notes }) }),
  createShipment: (orderId, payload) => ecomFetch(`/orders/${orderId}/shipments`, { method: 'POST', body: JSON.stringify(payload) }),
  updateShipment: (shipmentId, payload) => ecomFetch(`/shipments/${shipmentId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  capturePayment: (orderId, payload = {}) => ecomFetch(`/orders/${orderId}/capture-payment`, { method: 'POST', body: JSON.stringify(payload) }),

  listReturns: () => ecomFetch('/returns'),
  createReturn: (orderId, payload) => ecomFetch(`/orders/${orderId}/returns`, { method: 'POST', body: JSON.stringify(payload) }),
  inspectReturn: (returnId, payload) => ecomFetch(`/returns/${returnId}/inspect`, { method: 'POST', body: JSON.stringify(payload) }),
  listCreditNotes: () => ecomFetch('/credit-notes'),

  listPromotions: () => ecomFetch('/promotions'),
  createPromotion: (payload) => ecomFetch('/promotions', { method: 'POST', body: JSON.stringify(payload) }),
  updatePromotion: (id, payload) => ecomFetch(`/promotions/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),

  listExpenses: () => ecomFetch('/expenses'),
  createExpense: (payload) => ecomFetch('/expenses', { method: 'POST', body: JSON.stringify(payload) }),
  deleteExpense: (id) => ecomFetch(`/expenses/${id}`, { method: 'DELETE' }),

  getAnalytics: () => ecomFetch('/analytics')
};
