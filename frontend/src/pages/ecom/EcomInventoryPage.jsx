import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { ArrowLeftRight, Plus, RefreshCw, SlidersHorizontal } from 'lucide-react';

export default function EcomInventoryPage() {
  const [tab, setTab] = useState('balances');
  const [balances, setBalances] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [lowOnly, setLowOnly] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [adjustForm, setAdjustForm] = useState({ variantId: '', warehouseId: '', movementType: 'ADJUSTMENT_IN', quantity: '1', reason: 'Stock count correction' });
  const [transferForm, setTransferForm] = useState({ variantId: '', fromWarehouseId: '', toWarehouseId: '', quantity: '1', reason: 'Inter-warehouse replenishment' });
  const [whForm, setWhForm] = useState({ code: '', name: '', state_code: 'MH' });

  const loadData = useCallback(async () => {
    setError('');
    try {
      const [bal, led, whs] = await Promise.all([
        ecomApi.getInventoryBalances(lowOnly ? 'lowStockOnly=true' : ''),
        ecomApi.getInventoryLedger(100),
        ecomApi.listWarehouses()
      ]);
      setBalances(bal || []);
      setLedger(led || []);
      setWarehouses(whs || []);
    } catch (e) {
      setError(e.message);
    }
  }, [lowOnly]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAdjust = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await ecomApi.adjustInventory({
        variantId: Number(adjustForm.variantId),
        warehouseId: Number(adjustForm.warehouseId),
        movementType: adjustForm.movementType,
        quantity: Number(adjustForm.quantity),
        reason: adjustForm.reason
      });
      setNotice('Stock adjustment posted to immutable ledger.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await ecomApi.transferInventory({
        variantId: Number(transferForm.variantId),
        fromWarehouseId: Number(transferForm.fromWarehouseId),
        toWarehouseId: Number(transferForm.toWarehouseId),
        quantity: Number(transferForm.quantity),
        reason: transferForm.reason
      });
      setNotice('Inter-warehouse transfer completed atomically.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateWarehouse = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await ecomApi.createWarehouse(whForm);
      setWhForm({ code: '', name: '', state_code: 'MH' });
      setNotice('Warehouse created.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sarvya-page-title">Inventory &amp; Multi-Warehouse Ledger</h1>
          <p className="sarvya-page-subtitle">Real-time available/reserved stock balances, warehouse transfers, adjustments, and Moving-Average Cost (MAC) ledger.</p>
        </div>
        <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadData}><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { id: 'balances', label: `Stock Balances (${balances.length})` },
          { id: 'ledger', label: `Audit Ledger (${ledger.length})` },
          { id: 'operations', label: 'Adjust & Transfer Stock' },
          { id: 'warehouses', label: `Warehouses (${warehouses.length})` }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`sarvya-btn ${tab === t.id ? 'sarvya-btn-primary' : 'sarvya-btn-secondary'}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'balances' && (
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
              <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
              Show Low-Stock SKUs Only
            </label>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left' }}>
                  <th style={{ padding: '8px' }}>SKU</th>
                  <th style={{ padding: '8px' }}>Product / Variant</th>
                  <th style={{ padding: '8px' }}>Warehouse</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>On Hand</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Reserved</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Available</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Incoming</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>MAC Cost</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Valuation</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((b) => (
                  <tr key={`${b.variant_id}-${b.warehouse_id}`} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '8px', fontFamily: 'monospace', fontWeight: 600 }}>{b.sku}</td>
                    <td style={{ padding: '8px' }}>{b.product_title} ({b.variant_title})</td>
                    <td style={{ padding: '8px' }}>{b.warehouse_name}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{b.on_hand_qty}</td>
                    <td style={{ padding: '8px', textAlign: 'right', color: '#D97706' }}>{b.reserved_qty}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: b.available_qty <= b.reorder_point ? '#DC2626' : '#059669' }}>{b.available_qty}</td>
                    <td style={{ padding: '8px', textAlign: 'right', color: '#2563EB' }}>{b.incoming_qty}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>₹{Number(b.moving_avg_cost || 0).toFixed(2)}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 600 }}>₹{Number(b.total_valuation || 0).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="sarvya-card" style={{ padding: '16px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left' }}>
                <th style={{ padding: '8px' }}>ID</th>
                <th style={{ padding: '8px' }}>Type</th>
                <th style={{ padding: '8px' }}>SKU</th>
                <th style={{ padding: '8px' }}>Warehouse</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Delta</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Before → After</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Unit Cost</th>
                <th style={{ padding: '8px' }}>Reason / Ref</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((m) => (
                <tr key={m.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '8px' }}>#{m.id}</td>
                  <td style={{ padding: '8px', fontWeight: 700 }}>{m.movement_type}</td>
                  <td style={{ padding: '8px', fontFamily: 'monospace' }}>{m.sku}</td>
                  <td style={{ padding: '8px' }}>{m.warehouse_name}</td>
                  <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: m.quantity_delta >= 0 ? '#059669' : '#DC2626' }}>
                    {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{m.before_on_hand} → {m.after_on_hand}</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>₹{Number(m.unit_cost || 0).toFixed(2)}</td>
                  <td style={{ padding: '8px' }}>{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'operations' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <form onSubmit={handleAdjust} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}><SlidersHorizontal size={15} /> Manual Stock Adjustment</h3>
            <select className="sarvya-select" required value={adjustForm.variantId} onChange={(e) => setAdjustForm({ ...adjustForm, variantId: e.target.value })}>
              <option value="">Select Variant SKU *</option>
              {Array.from(new Map(balances.map((b) => [b.variant_id, b])).values()).map((b) => (
                <option key={b.variant_id} value={b.variant_id}>{b.sku} — {b.product_title}</option>
              ))}
            </select>
            <select className="sarvya-select" required value={adjustForm.warehouseId} onChange={(e) => setAdjustForm({ ...adjustForm, warehouseId: e.target.value })}>
              <option value="">Select Warehouse *</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
            <select className="sarvya-select" value={adjustForm.movementType} onChange={(e) => setAdjustForm({ ...adjustForm, movementType: e.target.value })}>
              <option value="ADJUSTMENT_IN">Stock In (+)</option>
              <option value="ADJUSTMENT_OUT">Stock Out (-)</option>
              <option value="DAMAGED_WRITE_OFF">Damaged / Shrinkage Write-Off (-)</option>
            </select>
            <input className="sarvya-input" type="number" min="1" required value={adjustForm.quantity} onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })} placeholder="Quantity" />
            <input className="sarvya-input" required value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} placeholder="Reason" />
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Post Ledger Adjustment</button>
          </form>

          <form onSubmit={handleTransfer} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}><ArrowLeftRight size={15} /> Inter-Warehouse Stock Transfer</h3>
            <select className="sarvya-select" required value={transferForm.variantId} onChange={(e) => setTransferForm({ ...transferForm, variantId: e.target.value })}>
              <option value="">Select Variant SKU *</option>
              {Array.from(new Map(balances.map((b) => [b.variant_id, b])).values()).map((b) => (
                <option key={b.variant_id} value={b.variant_id}>{b.sku} — {b.product_title}</option>
              ))}
            </select>
            <select className="sarvya-select" required value={transferForm.fromWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, fromWarehouseId: e.target.value })}>
              <option value="">From Warehouse *</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
            <select className="sarvya-select" required value={transferForm.toWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, toWarehouseId: e.target.value })}>
              <option value="">To Warehouse *</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
            <input className="sarvya-input" type="number" min="1" required value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} placeholder="Quantity" />
            <input className="sarvya-input" value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} placeholder="Transfer Note" />
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Execute Transfer</button>
          </form>
        </div>
      )}

      {tab === 'warehouses' && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', alignItems: 'start' }}>
          <div className="sarvya-card" style={{ padding: '16px' }}>
            {warehouses.map((w) => (
              <div key={w.id} style={{ padding: '10px 0', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  <strong>{w.name}</strong> <span style={{ fontFamily: 'monospace', fontSize: '12px', color: 'var(--text-muted)' }}>({w.code})</span>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>State: {w.state_code}</div>
                </div>
                {w.is_default && <span style={{ fontSize: '11px', background: '#ECFDF5', color: '#059669', padding: '2px 8px', borderRadius: '999px', height: 'fit-content', fontWeight: 700 }}>Default</span>}
              </div>
            ))}
          </div>
          <form onSubmit={handleCreateWarehouse} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}><Plus size={14} /> Add Warehouse</h4>
            <input className="sarvya-input" required placeholder="Code (e.g. WH-BLR)" value={whForm.code} onChange={(e) => setWhForm({ ...whForm, code: e.target.value })} />
            <input className="sarvya-input" required placeholder="Warehouse Name" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} />
            <input className="sarvya-input" required placeholder="State Code (e.g. KA)" value={whForm.state_code} onChange={(e) => setWhForm({ ...whForm, state_code: e.target.value })} />
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Create Warehouse</button>
          </form>
        </div>
      )}
    </div>
  );
}
