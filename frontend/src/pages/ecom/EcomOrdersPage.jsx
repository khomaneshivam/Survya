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
  const [storeConfig, setStoreConfig] = useState(null);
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

  const loadData = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams();
      if (stageFilter) qs.set('stage', stageFilter);
      if (search) qs.set('search', search);
      const [ords, prods, st] = await Promise.all([
        ecomApi.listOrders(qs.toString()),
        ecomApi.listProducts(),
        ecomApi.getStore().catch(() => null)
      ]);
      setOrders(ords || []);
      setProducts(prods || []);
      setStoreConfig(st || null);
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
      await loadData();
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
          <form onSubmit={handleCreateManualOrder} className="sarvya-card" style={{ width: '100%', maxWidth: '600px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '90dvh', overflowY: 'auto' }}>
            <h3 style={{ margin: 0 }}>Create Manual POS / Phone Order</h3>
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
        </div>
      )}
    </div>
  );
}
