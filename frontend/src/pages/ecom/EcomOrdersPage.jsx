import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { Search, RefreshCw, Truck, CheckCircle2, FileText, X, Plus } from 'lucide-react';

export default function EcomOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [stageFilter, setStageFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [shipForm, setShipForm] = useState({ courier_name: 'Delhivery', awb_number: '' });
  const [showManual, setShowManual] = useState(false);
  const [manualForm, setManualForm] = useState({ customerName: '', customerPhone: '', variantId: '', quantity: '1', paymentMethod: 'COD', deliveryType: 'STORE_PICKUP', couponCode: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams();
      if (stageFilter) qs.set('stage', stageFilter);
      if (search) qs.set('search', search);
      const [ords, prods] = await Promise.all([ecomApi.listOrders(qs.toString()), ecomApi.listProducts()]);
      setOrders(ords || []);
      setProducts(prods || []);
    } catch (e) {
      setError(e.message);
    }
  }, [stageFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
      await loadData();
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
      await loadData();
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
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateManualOrder = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const allVars = products.flatMap((p) => (p.variants || []).map((v) => ({ ...v, catalogItemId: p.id })));
      const picked = allVars.find((v) => Number(v.id) === Number(manualForm.variantId));
      if (!picked) throw new Error('Select a SKU variant.');
      await ecomApi.createManualOrder({
        customerName: manualForm.customerName,
        customerPhone: manualForm.customerPhone,
        paymentMethod: manualForm.paymentMethod,
        deliveryType: manualForm.deliveryType,
        couponCode: manualForm.couponCode || null,
        items: [{ catalogItemId: picked.catalogItemId, variantId: picked.id, quantity: Number(manualForm.quantity || 1) }]
      });
      setShowManual(false);
      setNotice('POS / Manual Order created.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const allVariants = products.flatMap((p) => (p.variants || []).map((v) => ({ ...v, productTitle: p.title })));

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sarvya-page-title">Orders, Pick/Pack &amp; Shipment Tracking</h1>
          <p className="sarvya-page-subtitle">Manage online, WhatsApp, and manual POS orders, partial/full AWB shipments, payments, and GST invoices.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadData}><RefreshCw size={14} /> Refresh</button>
          <button type="button" className="sarvya-btn sarvya-btn-primary" onClick={() => setShowManual(true)}><Plus size={14} /> New Manual Order</button>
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

      <div className="sarvya-card" style={{ padding: '16px', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left' }}>
              <th style={{ padding: '8px' }}>Order Ref</th>
              <th style={{ padding: '8px' }}>Customer</th>
              <th style={{ padding: '8px' }}>Stage</th>
              <th style={{ padding: '8px' }}>Payment</th>
              <th style={{ padding: '8px', textAlign: 'right' }}>Total</th>
              <th style={{ padding: '8px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 ? (
              <tr><td colSpan={6} style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>No orders match filters.</td></tr>
            ) : orders.map((o) => (
              <tr key={o.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                <td style={{ padding: '8px', fontWeight: 700, fontFamily: 'monospace' }}>{o.reference_code}</td>
                <td style={{ padding: '8px' }}>{o.customer_name} <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>({o.customer_phone})</span></td>
                <td style={{ padding: '8px' }}><span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#EFF6FF', color: '#1D4ED8' }}>{o.fulfillment_stage || o.fulfillment_status}</span></td>
                <td style={{ padding: '8px' }}><span style={{ fontSize: '11px', fontWeight: 700, color: o.payment_status === 'PAID' ? '#059669' : '#D97706' }}>{o.payment_status}</span></td>
                <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>₹{Number(o.grand_total || 0).toLocaleString('en-IN')}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  <button type="button" className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" onClick={() => openDetail(o.id)}>Manage</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedOrder && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', justifyContent: 'flex-end' }}>
          <div className="sarvya-card" style={{ width: '100%', maxWidth: '560px', height: '100dvh', overflowY: 'auto', padding: '20px', borderRadius: 0, display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0 }}>{selectedOrder.reference_code}</h3>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{selectedOrder.customer_name} · {selectedOrder.customer_phone}</div>
              </div>
              <button type="button" onClick={() => setSelectedOrder(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>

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
                  <span>{it.item_title} ({it.variant_label || it.variant_sku}) × {it.quantity} <small style={{ color: '#059669' }}>(shipped: {it.fulfilled_qty || 0})</small></span>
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
        </div>
      )}

      {showManual && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <form onSubmit={handleCreateManualOrder} className="sarvya-card" style={{ width: '100%', maxWidth: '460px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ margin: 0 }}>Create Manual POS / Phone Order</h3>
            <input className="sarvya-input" required placeholder="Customer Name *" value={manualForm.customerName} onChange={(e) => setManualForm({ ...manualForm, customerName: e.target.value })} />
            <input className="sarvya-input" required placeholder="WhatsApp / Mobile *" value={manualForm.customerPhone} onChange={(e) => setManualForm({ ...manualForm, customerPhone: e.target.value })} />
            <select className="sarvya-select" required value={manualForm.variantId} onChange={(e) => setManualForm({ ...manualForm, variantId: e.target.value })}>
              <option value="">Select Product SKU *</option>
              {allVariants.map((v) => <option key={v.id} value={v.id}>{v.sku} — {v.productTitle} (₹{v.selling_price})</option>)}
            </select>
            <input className="sarvya-input" type="number" min="1" required placeholder="Quantity" value={manualForm.quantity} onChange={(e) => setManualForm({ ...manualForm, quantity: e.target.value })} />
            <select className="sarvya-select" value={manualForm.paymentMethod} onChange={(e) => setManualForm({ ...manualForm, paymentMethod: e.target.value })}>
              <option value="COD">Cash / Pay at Pickup (COD)</option>
              <option value="ONLINE">Online Payment Link</option>
            </select>
            <input className="sarvya-input" placeholder="Promo Code (optional)" value={manualForm.couponCode} onChange={(e) => setManualForm({ ...manualForm, couponCode: e.target.value })} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => setShowManual(false)}>Cancel</button>
              <button type="submit" className="sarvya-btn sarvya-btn-primary">Create Order</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
