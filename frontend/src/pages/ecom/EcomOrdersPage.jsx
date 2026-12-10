import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ecomApi } from '../../utils/ecomApi';
import { queryKeys } from '../../state/queryKeys';
import { useAppStore } from '../../state/useAppStore';
import { useAuth } from '../../context/AuthContext';
import { Can } from '../../components/auth/Can';
import { Search, RefreshCw, Truck, CheckCircle2, FileText, X, Plus } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  Box,
  Dialog,
  DialogTitle,
  DialogContent
} from '@mui/material';
import { Drawer } from '../../components/ui';

export default function EcomOrdersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const openDrawer = useAppStore((s) => s.openDrawer);
  const tenantId = user?.tenant_id || 1;
  const [stageFilter, setStageFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [shipForm, setShipForm] = useState({ courier_name: 'Delhivery', awb_number: '' });
  const [showManual, setShowManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    customerName: '',
    customerPhone: '',
    paymentMethod: 'COD',
    deliveryType: 'SHIPPING',
    couponCode: '',
    lineItems: [{ variantId: '', quantity: '1' }],
    shippingAddress: { line1: '', city: '', stateCode: 'MH', pincode: '' }
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const orderFilters = useMemo(() => ({ stage: stageFilter || undefined, search: search || undefined }), [stageFilter, search]);

  const { data: orderData, refetch: loadData } = useQuery({
    queryKey: queryKeys.ecomOrders(tenantId, orderFilters),
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (stageFilter) qs.set('stage', stageFilter);
      if (search) qs.set('search', search);
      const [ords, prods, st] = await Promise.all([
        ecomApi.listOrders(qs.toString()),
        ecomApi.listProducts(),
        ecomApi.getStore().catch(() => null)
      ]);
      return { orders: ords || [], products: prods || [], storeConfig: st || null };
    },
    staleTime: 20_000
  });

  const orders = orderData?.orders || [];
  const products = orderData?.products || [];
  const storeConfig = orderData?.storeConfig || null;

  const invalidateOrders = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.ecomOrders(tenantId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(tenantId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.ecomOverview(tenantId) })
    ]);
  };

  const openDetail = async (orderId) => {
    try {
      const detail = await ecomApi.getOrder(orderId);
      setSelectedOrder(detail);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleStageChange = async (orderId, nextStage) => {
    setError('');
    try {
      const updated = await ecomApi.updateOrderStage(orderId, nextStage, `Transitioned to ${nextStage}`);
      setSelectedOrder(updated);
      setNotice(`Order ${updated.reference_code} -> ${nextStage}`);
      await invalidateOrders();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleCapturePayment = async (orderId) => {
    setError('');
    try {
      const res = await ecomApi.capturePayment(orderId, { paymentMethod: 'MANUAL_POS' });
      setSelectedOrder(res.order);
      setNotice(`Payment captured for ${res.order.reference_code}.`);
      await invalidateOrders();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleCreateShipment = async (e) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setError('');
    try {
      const res = await ecomApi.createShipment(selectedOrder.id, {
        courier_name: shipForm.courier_name,
        awb_number: shipForm.awb_number || `AWB${Date.now().toString().slice(-8)}`,
        status: 'SHIPPED'
      });
      setSelectedOrder(res.order);
      setNotice(`Shipment ${res.shipment.shipment_number} dispatched.`);
      await invalidateOrders();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateManualOrder = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const allVars = products.flatMap((p) => (p.variants || []).map((v) => ({ ...v, catalogItemId: p.id })));
      const resolvedItems = [];
      for (const row of manualForm.lineItems || []) {
        const picked = allVars.find((v) => Number(v.id) === Number(row.variantId));
        if (!picked) throw new Error('Select a valid SKU for every line item.');
        resolvedItems.push({
          catalogItemId: picked.catalogItemId,
          variantId: picked.id,
          quantity: Math.max(1, Number(row.quantity || 1))
        });
      }
      if (resolvedItems.length === 0) throw new Error('Add at least one SKU line item.');
      if (manualForm.deliveryType === 'SHIPPING') {
        const addr = manualForm.shippingAddress || {};
        if (!String(addr.line1 || '').trim() || !String(addr.city || '').trim() || !/^\d{6}$/.test(String(addr.pincode || '').trim())) {
          throw new Error('Street address, city, and a valid 6-digit pincode are required for delivery.');
        }
      }
      await ecomApi.createManualOrder({
        customerName: manualForm.customerName,
        customerPhone: manualForm.customerPhone,
        paymentMethod: manualForm.paymentMethod,
        deliveryType: manualForm.deliveryType,
        couponCode: manualForm.couponCode || null,
        shippingAddress: manualForm.deliveryType === 'SHIPPING' ? manualForm.shippingAddress : null,
        items: resolvedItems
      });
      setShowManual(false);
      setManualForm({
        customerName: '',
        customerPhone: '',
        paymentMethod: 'COD',
        deliveryType: 'SHIPPING',
        couponCode: '',
        lineItems: [{ variantId: '', quantity: '1' }],
        shippingAddress: { line1: '', city: '', stateCode: 'MH', pincode: '' }
      });
      setNotice('POS / Manual Order created.');
      await invalidateOrders();
    } catch (err) {
      setError(err.message);
    }
  };

  const allVariants = products.flatMap((p) => (p.variants || []).map((v) => ({
    ...v,
    productTitle: p.title,
    gstPercent: Number(p.effectiveTaxRate ?? p.gst_percent ?? p.tax_rate ?? 0)
  })));

  const manualPreview = (() => {
    let subtotal = 0;
    let gstTotal = 0;
    for (const row of manualForm.lineItems || []) {
      const v = allVariants.find((av) => Number(av.id) === Number(row.variantId));
      if (!v) continue;
      const qty = Math.max(1, Number(row.quantity || 1));
      const lineSub = Number(v.selling_price || 0) * qty;
      const lineTax = Math.round(((lineSub * Number(v.gstPercent || 0)) / 100) * 100) / 100;
      subtotal += lineSub;
      gstTotal += lineTax;
    }
    const preShip = subtotal + gstTotal;
    const shipFee = manualForm.deliveryType === 'STORE_PICKUP'
      ? 0
      : (storeConfig?.free_shipping_threshold && preShip >= Number(storeConfig.free_shipping_threshold) ? 0 : Number(storeConfig?.flat_shipping_fee || 0));
    const codFee = manualForm.paymentMethod === 'COD' ? Number(storeConfig?.cod_fee || 0) : 0;
    return {
      subtotal,
      gstTotal,
      shipFee,
      codFee,
      grandTotal: preShip + shipFee + codFee
    };
  })();

  return (
    <div className="app-content-container enterprise-store-page">
      <div className="enterprise-page-header">
        <div className="enterprise-page-copy">
          <h1 className="sarvya-page-title" style={{ margin: 0 }}>Orders &amp; Shipments</h1>
        </div>
        <div className="enterprise-page-actions">
          <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => loadData()}><RefreshCw size={14} /> Refresh</button>
          <Can action="create" resource="order">
            <button type="button" className="sarvya-btn sarvya-btn-primary" onClick={() => setShowManual(true)}><Plus size={14} /> New Manual Order</button>
          </Can>
        </div>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '380px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
          <input className="sarvya-input" placeholder="Search order ref, customer, phone..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%', paddingLeft: '32px' }} />
        </div>
        <select className="sarvya-select" value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
          <option value="">All Fulfillment Stages</option>
          {['PENDING_PAYMENT', 'COD_PENDING', 'CONFIRMED', 'PACKED', 'PARTIALLY_SHIPPED', 'SHIPPED', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'RETURNED'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 3 }}>
        <Table className="enterprise-store-table" size="small" aria-label="Store orders table">
          <TableHead>
            <TableRow>
              <TableCell>Order Ref</TableCell>
              <TableCell>Customer</TableCell>
              <TableCell>Stage</TableCell>
              <TableCell>Payment</TableCell>
              <TableCell align="right">Total</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {orders.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} align="center" sx={{ py: 3, color: 'text.secondary' }}>
                  No orders match filters.
                </TableCell>
              </TableRow>
            ) : orders.map((o) => {
              const stageLabel = o.fulfillment_stage || o.fulfillment_status || 'PENDING';
              const stageColor = ['DELIVERED', 'COMPLETED', 'CONFIRMED'].includes(stageLabel)
                ? 'success'
                : (['CANCELLED', 'RETURNED'].includes(stageLabel) ? 'error' : 'info');
              return (
                <TableRow
                  key={o.id}
                  hover
                  sx={{ cursor: 'pointer' }}
                  onClick={() => openDrawer({ type: 'orderBooking', entityId: o.id, payload: { source: 'ecom', record: o } })}
                >
                  <TableCell sx={{ fontFamily: 'monospace', fontWeight: 700 }}>{o.reference_code}</TableCell>
                  <TableCell>
                    <Box sx={{ fontWeight: 600 }}>{o.customer_name}</Box>
                    <Box sx={{ fontSize: '11.5px', color: 'text.secondary' }}>{o.customer_phone}</Box>
                  </TableCell>
                  <TableCell>
                    <Chip label={stageLabel} size="small" color={stageColor} />
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={o.payment_status}
                      size="small"
                      color={o.payment_status === 'PAID' ? 'success' : 'warning'}
                      variant="outlined"
                    />
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>
                    ₹{Number(o.grand_total || 0).toLocaleString('en-IN')}
                  </TableCell>
                  <TableCell align="right">
                    <button
                      type="button"
                      className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDetail(o.id);
                      }}
                    >
                      Dispatch
                    </button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Drawer
        isOpen={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder?.reference_code || 'Order Details'}
        subtitle={selectedOrder ? `${selectedOrder.customer_name} · ${selectedOrder.customer_phone}` : ''}
        width="540px"
      >
        {selectedOrder && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {['PENDING_PAYMENT', 'COD_PENDING'].includes(selectedOrder.fulfillment_stage) && (
                <button type="button" className="sarvya-btn sarvya-btn-primary sarvya-btn-sm" onClick={() => handleStageChange(selectedOrder.id, 'CONFIRMED')}>Confirm Order</button>
              )}
              {selectedOrder.payment_status !== 'PAID' && (
                <button type="button" className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" onClick={() => handleCapturePayment(selectedOrder.id)}>
                  <CheckCircle2 size={13} /> Capture Payment
                </button>
              )}
              {['CONFIRMED'].includes(selectedOrder.fulfillment_stage) && (
                <button type="button" className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" onClick={() => handleStageChange(selectedOrder.id, 'PACKED')}>Mark Packed</button>
              )}
              {['SHIPPED', 'OUT_FOR_DELIVERY'].includes(selectedOrder.fulfillment_stage) && (
                <button type="button" className="sarvya-btn sarvya-btn-primary sarvya-btn-sm" onClick={() => handleStageChange(selectedOrder.id, 'DELIVERED')}>Mark Delivered</button>
              )}
              <a href={`/api/v1/ecom/orders/${selectedOrder.id}/invoice/html`} target="_blank" rel="noreferrer" className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <FileText size={13} /> Tax Invoice
              </a>
            </div>

            <div>
              <h4 style={{ margin: '0 0 6px 0' }}>Line Items</h4>
              {(selectedOrder.items || []).map((it) => (
                <div key={it.id} style={{ padding: '6px 0', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between', fontSize: '12.5px' }}>
                  <span>{it.item_title} ({it.variant_label || it.variant_sku}) × {it.quantity} <small style={{ color: 'var(--status-success-text)' }}>(shipped: {it.fulfilled_qty || 0})</small></span>
                  <strong>₹{Number(it.line_total || 0).toLocaleString('en-IN')}</strong>
                </div>
              ))}
              <div style={{ marginTop: '8px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                Subtotal: ₹{selectedOrder.subtotal_amount} · Discount: -₹{selectedOrder.discount_amount} · Tax: ₹{selectedOrder.tax_amount} · Shipping: ₹{selectedOrder.shipping_fee} · <strong>Grand Total: ₹{selectedOrder.grand_total}</strong>
              </div>
            </div>

            {['CONFIRMED', 'PACKED', 'PARTIALLY_SHIPPED'].includes(selectedOrder.fulfillment_stage) && (
              <form onSubmit={handleCreateShipment} style={{ padding: '12px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <strong style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}><Truck size={14} /> Dispatch Shipment</strong>
                <input className="sarvya-input" required placeholder="Courier (e.g. Delhivery, BlueDart)" value={shipForm.courier_name} onChange={(e) => setShipForm({ ...shipForm, courier_name: e.target.value })} />
                <input className="sarvya-input" placeholder="AWB Tracking Number (auto if blank)" value={shipForm.awb_number} onChange={(e) => setShipForm({ ...shipForm, awb_number: e.target.value })} />
                <button type="submit" className="sarvya-btn sarvya-btn-primary sarvya-btn-sm">Create &amp; Ship All Remaining</button>
              </form>
            )}

            {(selectedOrder.shipments || []).length > 0 && (
              <div>
                <h4 style={{ margin: '0 0 6px 0' }}>Shipments</h4>
                {selectedOrder.shipments.map((sh) => (
                  <div key={sh.id} style={{ padding: '8px', background: '#ECFDF5', borderRadius: '6px', fontSize: '12px', marginBottom: '6px' }}>
                    <strong>{sh.shipment_number}</strong> · {sh.courier_name} · AWB: <code>{sh.awb_number}</code> · Status: <strong>{sh.status}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Drawer>

      <Dialog open={showManual} onClose={() => setShowManual(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700, fontSize: '16px' }}>Create Manual POS / Phone Order</DialogTitle>
        <DialogContent dividers>
          <form onSubmit={handleCreateManualOrder} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Customer Name *</label>
                <input className="sarvya-input" required placeholder="Full Name" value={manualForm.customerName} onChange={(e) => setManualForm({ ...manualForm, customerName: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>WhatsApp / Mobile *</label>
                <input className="sarvya-input" required placeholder="9198XXXXXXXX" value={manualForm.customerPhone} onChange={(e) => setManualForm({ ...manualForm, customerPhone: e.target.value })} style={{ width: '100%' }} />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700 }}>Order Line Items *</label>
                <button
                  type="button"
                  className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                  onClick={() => setManualForm({ ...manualForm, lineItems: [...(manualForm.lineItems || []), { variantId: '', quantity: '1' }] })}
                >
                  + Add Line Item
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(manualForm.lineItems || []).map((row, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 90px auto', gap: '8px', alignItems: 'center' }}>
                    <select
                      className="sarvya-select"
                      required
                      value={row.variantId}
                      onChange={(e) => {
                        const next = [...manualForm.lineItems];
                        next[idx] = { ...next[idx], variantId: e.target.value };
                        setManualForm({ ...manualForm, lineItems: next });
                      }}
                    >
                      <option value="">Select Product SKU *</option>
                      {allVariants.map((v) => <option key={v.id} value={v.id}>{v.sku} — {v.productTitle} (₹{v.selling_price} + {v.gstPercent}% GST)</option>)}
                    </select>
                    <input
                      className="sarvya-input"
                      type="number"
                      min="1"
                      required
                      title="Quantity"
                      value={row.quantity}
                      onChange={(e) => {
                        const next = [...manualForm.lineItems];
                        next[idx] = { ...next[idx], quantity: e.target.value };
                        setManualForm({ ...manualForm, lineItems: next });
                      }}
                    />
                    {manualForm.lineItems.length > 1 && (
                      <button
                        type="button"
                        className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm"
                        onClick={() => setManualForm({ ...manualForm, lineItems: manualForm.lineItems.filter((_, i) => i !== idx) })}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Fulfillment Mode</label>
                <select className="sarvya-select" value={manualForm.deliveryType} onChange={(e) => setManualForm({ ...manualForm, deliveryType: e.target.value })} style={{ width: '100%' }}>
                  <option value="SHIPPING">Home Delivery (Shipping)</option>
                  <option value="STORE_PICKUP">Store Pickup</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Payment Method</label>
                <select className="sarvya-select" value={manualForm.paymentMethod} onChange={(e) => setManualForm({ ...manualForm, paymentMethod: e.target.value })} style={{ width: '100%' }}>
                  <option value="COD">Cash on Delivery / POS (COD)</option>
                  <option value="ONLINE">Online Payment Link</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Coupon Code</label>
                <input className="sarvya-input" placeholder="Optional code" value={manualForm.couponCode} onChange={(e) => setManualForm({ ...manualForm, couponCode: e.target.value.toUpperCase() })} style={{ width: '100%' }} />
              </div>
            </div>

            {manualForm.deliveryType === 'SHIPPING' && (
              <div style={{ padding: '10px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700 }}>Shipping Address *</div>
                <input className="sarvya-input" required placeholder="Street / House Address *" value={manualForm.shippingAddress.line1} onChange={(e) => setManualForm({ ...manualForm, shippingAddress: { ...manualForm.shippingAddress, line1: e.target.value } })} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 120px', gap: '8px' }}>
                  <input className="sarvya-input" required placeholder="City *" value={manualForm.shippingAddress.city} onChange={(e) => setManualForm({ ...manualForm, shippingAddress: { ...manualForm.shippingAddress, city: e.target.value } })} />
                  <input className="sarvya-input" placeholder="State (MH)" value={manualForm.shippingAddress.stateCode} onChange={(e) => setManualForm({ ...manualForm, shippingAddress: { ...manualForm.shippingAddress, stateCode: e.target.value.toUpperCase() } })} />
                  <input className="sarvya-input" required maxLength={6} placeholder="6-digit PIN *" value={manualForm.shippingAddress.pincode} onChange={(e) => setManualForm({ ...manualForm, shippingAddress: { ...manualForm.shippingAddress, pincode: e.target.value.replace(/[^\d]/g, '').slice(0, 6) } })} />
                </div>
              </div>
            )}

            <div style={{ padding: '10px 12px', background: '#F0FDF4', borderRadius: '8px', border: '1px solid #BBF7D0', fontSize: '12.5px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span>Subtotal: <strong>₹{manualPreview.subtotal.toLocaleString('en-IN')}</strong> + GST: <strong>₹{manualPreview.gstTotal.toLocaleString('en-IN')}</strong> + Shipping: <strong>₹{manualPreview.shipFee}</strong></span>
              <strong style={{ color: '#065F46' }}>Est. Total: ₹{manualPreview.grandTotal.toLocaleString('en-IN')}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => setShowManual(false)}>Cancel</button>
              <button type="submit" className="sarvya-btn sarvya-btn-primary">Create Order</button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
