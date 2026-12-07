import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { Plus, RefreshCw, PackageCheck } from 'lucide-react';

export default function EcomProcurementPage() {
  const [tab, setTab] = useState('pos');
  const [suppliers, setSuppliers] = useState([]);
  const [pos, setPos] = useState([]);
  const [products, setProducts] = useState([]);
  const [payables, setPayables] = useState({ suppliers: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [supForm, setSupForm] = useState({ name: '', contact_name: '', phone: '', gstin: '', state_code: 'MH' });
  const [poForm, setPoForm] = useState({ supplier_id: '', variant_id: '', ordered_qty: '10', unit_cost: '', tax_rate: '12', freight_cost: '0' });

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [s, p, prods, ap] = await Promise.all([
        ecomApi.listSuppliers(),
        ecomApi.listPurchaseOrders(),
        ecomApi.listProducts(),
        ecomApi.getPayables()
      ]);
      setSuppliers(s || []);
      setPos(p || []);
      setProducts(prods || []);
      setPayables(ap || { suppliers: [] });
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const allVariants = products.flatMap((p) => (p.variants || []).map((v) => ({ ...v, productTitle: p.title })));

  const handleCreateSupplier = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await ecomApi.createSupplier(supForm);
      setNotice(`Supplier '${supForm.name}' created.`);
      setSupForm({ name: '', contact_name: '', phone: '', gstin: '', state_code: 'MH' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreatePo = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const v = allVariants.find((item) => Number(item.id) === Number(poForm.variant_id));
      await ecomApi.createPurchaseOrder({
        supplier_id: Number(poForm.supplier_id),
        freight_cost: Number(poForm.freight_cost || 0),
        items: [{
          variant_id: Number(poForm.variant_id),
          ordered_qty: Number(poForm.ordered_qty),
          unit_cost: poForm.unit_cost !== '' ? Number(poForm.unit_cost) : Number(v?.cost_price || 0),
          tax_rate: Number(poForm.tax_rate || 0)
        }]
      });
      setNotice('Purchase Order issued & incoming inventory updated.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleReceiveFull = async (po) => {
    setError('');
    try {
      await ecomApi.receivePurchaseOrder(po.id, { freight_allocated: Number(po.freight_cost || 0) });
      setNotice(`GRN received against ${po.po_number}. Stock & MAC cost updated.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sarvya-page-title">Suppliers, Purchase Orders &amp; Goods Receipts (GRN)</h1>
          <p className="sarvya-page-subtitle">Manage vendor profiles, issue POs, receive partial/full stock with landed cost allocation, and track payables.</p>
        </div>
        <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadAll}><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { id: 'pos', label: `Purchase Orders (${pos.length})` },
          { id: 'suppliers', label: `Suppliers (${suppliers.length})` },
          { id: 'payables', label: 'AP Aging & Payables' }
        ].map((t) => (
          <button key={t.id} type="button" className={`sarvya-btn ${tab === t.id ? 'sarvya-btn-primary' : 'sarvya-btn-secondary'}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'pos' && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', alignItems: 'start' }}>
          <div className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {pos.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No purchase orders issued yet.</div>
            ) : pos.map((po) => (
              <div key={po.id} style={{ padding: '12px', border: '1px solid #E2E8F0', borderRadius: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div>
                    <strong>{po.po_number}</strong> · <span>{po.supplier_name}</span>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      Warehouse: {po.warehouse_name} · Total: ₹{Number(po.grand_total || 0).toLocaleString('en-IN')} · Status: <strong>{po.status}</strong>
                    </div>
                  </div>
                  {['SENT', 'PARTIALLY_RECEIVED'].includes(po.status) && (
                    <button type="button" className="sarvya-btn sarvya-btn-primary sarvya-btn-sm" onClick={() => handleReceiveFull(po)}>
                      <PackageCheck size={13} /> Receive Goods (GRN)
                    </button>
                  )}
                </div>
                <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {(po.items || []).map((i) => (
                    <div key={i.id}>• {i.sku} — {i.title}: Ordered {i.ordered_qty}, Received {i.received_qty} @ ₹{i.unit_cost}</div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreatePo} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}><Plus size={14} /> Create Purchase Order</h4>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Supplier *</label>
              <select className="sarvya-select" required value={poForm.supplier_id} onChange={(e) => setPoForm({ ...poForm, supplier_id: e.target.value })} style={{ width: '100%' }}>
                <option value="">Select Supplier *</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.supplier_code})</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Variant SKU *</label>
              <select className="sarvya-select" required value={poForm.variant_id} onChange={(e) => setPoForm({ ...poForm, variant_id: e.target.value })} style={{ width: '100%' }}>
                <option value="">Select Variant SKU *</option>
                {allVariants.map((v) => <option key={v.id} value={v.id}>{v.sku} — {v.productTitle}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Quantity *</label>
              <input className="sarvya-input" type="number" min="1" required placeholder="e.g. 25" value={poForm.ordered_qty} onChange={(e) => setPoForm({ ...poForm, ordered_qty: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Unit Cost ₹</label>
              <input className="sarvya-input" type="number" step="0.01" placeholder="Blank = current SKU cost" value={poForm.unit_cost} onChange={(e) => setPoForm({ ...poForm, unit_cost: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Extra / Freight Charges ₹</label>
              <input className="sarvya-input" type="number" step="0.01" placeholder="0" value={poForm.freight_cost} onChange={(e) => setPoForm({ ...poForm, freight_cost: e.target.value })} style={{ width: '100%' }} />
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Issue Purchase Order</button>
          </form>
        </div>
      )}

      {tab === 'suppliers' && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', alignItems: 'start' }}>
          <div className="sarvya-card" style={{ padding: '16px' }}>
            {suppliers.map((s) => (
              <div key={s.id} style={{ padding: '10px 0', borderBottom: '1px solid #F1F5F9' }}>
                <strong>{s.name}</strong> <span style={{ fontFamily: 'monospace', fontSize: '12px' }}>({s.supplier_code})</span>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>GSTIN: {s.gstin || 'Unregistered'} · State: {s.state_code} · Phone: {s.phone || '-'}</div>
              </div>
            ))}
          </div>
          <form onSubmit={handleCreateSupplier} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0 }}>Add Supplier</h4>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Vendor Name *</label>
              <input className="sarvya-input" required placeholder="e.g. Konkan Textiles Ltd" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Contact Person</label>
              <input className="sarvya-input" placeholder="Contact name" value={supForm.contact_name} onChange={(e) => setSupForm({ ...supForm, contact_name: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Phone Number</label>
              <input className="sarvya-input" placeholder="Phone" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>GSTIN</label>
              <input className="sarvya-input" placeholder="15-character GSTIN" value={supForm.gstin} onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>State Code</label>
              <input className="sarvya-input" placeholder="e.g. MH" value={supForm.state_code} onChange={(e) => setSupForm({ ...supForm, state_code: e.target.value })} style={{ width: '100%' }} />
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Save Supplier</button>
          </form>
        </div>
      )}

      {tab === 'payables' && (
        <div className="sarvya-card" style={{ padding: '16px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left' }}>
                <th style={{ padding: '8px' }}>Supplier</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Total Billed</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Total Paid</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Balance Payable</th>
              </tr>
            </thead>
            <tbody>
              {(payables.suppliers || []).map((s) => (
                <tr key={s.supplierId} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>{s.name}</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>₹{Number(s.totalBilled || 0).toLocaleString('en-IN')}</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>₹{Number(s.totalPaid || 0).toLocaleString('en-IN')}</td>
                  <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>₹{Number(s.balancePayable || 0).toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
