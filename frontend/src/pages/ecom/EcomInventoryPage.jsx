import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { ArrowLeftRight, Plus, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Tabs, DataTable } from '../../components/ui';

export default function EcomInventoryPage() {
  const [tab, setTab] = useState('balances');
  const [balances, setBalances] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [lowOnly, setLowOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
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

  const filteredBalances = balances.filter((b) => {
    if (warehouseFilter !== 'ALL' && String(b.warehouse_id) !== String(warehouseFilter)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return String(b.sku || '').toLowerCase().includes(q)
        || String(b.product_title || '').toLowerCase().includes(q)
        || String(b.variant_title || '').toLowerCase().includes(q);
    }
    return true;
  });

  const labelStyle = { display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' };

  return (
    <div className="app-content-container enterprise-store-page">
      <div className="enterprise-page-header">
        <div className="enterprise-page-copy">
          <h1 className="sarvya-page-title">Inventory &amp; Multi-Warehouse Ledger</h1>
          <p className="sarvya-page-subtitle">Real-time available/reserved stock balances, warehouse transfers, adjustments, and Moving-Average Cost (MAC) ledger.</p>
        </div>
        <div className="enterprise-page-actions">
          <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadData}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      <Tabs
        tabs={[
          { id: 'balances', label: `Stock Balances (${balances.length})` },
          { id: 'ledger', label: `Audit Ledger (${ledger.length})` },
          { id: 'operations', label: 'Adjust & Transfer Stock' },
          { id: 'warehouses', label: `Warehouses (${warehouses.length})` }
        ]}
        activeTab={tab}
        onChange={setTab}
        ariaLabel="Inventory management tabs"
      />

      {tab === 'balances' && (
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
              <input
                type="search"
                aria-label="Search SKU or product"
                placeholder="Search SKU or product..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="sarvya-input"
                style={{ minWidth: '220px', maxWidth: '300px' }}
              />
              <select
                aria-label="Filter by warehouse"
                className="sarvya-select"
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                style={{ minWidth: '180px' }}
              >
                <option value="ALL">All Warehouses</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                ))}
              </select>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
              <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
              Show Low-Stock SKUs Only
            </label>
          </div>
          <DataTable
            density="compact"
            data={filteredBalances}
            pageSize={10}
            columns={[
              { key: 'sku', header: 'SKU', render: (v) => <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{v}</span> },
              { key: 'product_title', header: 'Product / Variant', render: (v, b) => `${v} (${b.variant_title})` },
              { key: 'warehouse_name', header: 'Warehouse' },
              {
                key: 'available_qty',
                header: 'Avail / On Hand',
                align: 'right',
                render: (v, b) => (
                  <span>
                    <strong style={{ color: v <= b.reorder_point ? '#DC2626' : 'var(--status-success-text)' }}>{v}</strong>
                    {' / '}
                    {b.on_hand_qty}
                    {b.reserved_qty > 0 ? ` (${b.reserved_qty} res)` : ''}
                  </span>
                )
              },
              { key: 'moving_avg_cost', header: 'MAC Cost', align: 'right', render: (v) => `₹${Number(v || 0).toFixed(2)}` },
              { key: 'total_valuation', header: 'Valuation', align: 'right', render: (v) => <strong>₹{Number(v || 0).toLocaleString('en-IN')}</strong> }
            ]}
            emptyTitle="No stock balances found"
          />
        </div>
      )}

      {tab === 'ledger' && (
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <DataTable
            density="compact"
            data={ledger}
            columns={[
              { key: 'movement_type', header: 'Movement', render: (v, m) => <span><strong>{v}</strong> <small style={{ color: '#64748B' }}>#{m.id}</small></span> },
              { key: 'sku', header: 'SKU', render: (v) => <span style={{ fontFamily: 'monospace' }}>{v}</span> },
              { key: 'warehouse_name', header: 'Warehouse' },
              {
                key: 'quantity_delta',
                header: 'Delta',
                align: 'right',
                render: (v) => (
                  <strong style={{ color: v >= 0 ? 'var(--status-success-text)' : '#DC2626' }}>
                    {v >= 0 ? `+${v}` : v}
                  </strong>
                )
              },
              { key: 'before_on_hand', header: 'Balance', align: 'right', render: (v, m) => `${v} → ${m.after_on_hand}` },
              { key: 'reason', header: 'Reason / Cost', render: (v, m) => `${v || '—'} · ₹${Number(m.unit_cost || 0).toFixed(2)}` }
            ]}
            emptyTitle="No inventory movements recorded"
          />
        </div>
      )}

      {tab === 'operations' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <form onSubmit={handleAdjust} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}><SlidersHorizontal size={15} /> Manual Stock Adjustment</h3>
            <div>
              <label htmlFor="adjVariant" style={labelStyle}>Product SKU *</label>
              <select id="adjVariant" className="sarvya-select" style={{ width: '100%' }} required value={adjustForm.variantId} onChange={(e) => setAdjustForm({ ...adjustForm, variantId: e.target.value })}>
                <option value="">Select Variant SKU *</option>
                {Array.from(new Map(balances.map((b) => [b.variant_id, b])).values()).map((b) => (
                  <option key={b.variant_id} value={b.variant_id}>{b.sku} — {b.product_title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="adjWarehouse" style={labelStyle}>Warehouse Location *</label>
              <select id="adjWarehouse" className="sarvya-select" style={{ width: '100%' }} required value={adjustForm.warehouseId} onChange={(e) => setAdjustForm({ ...adjustForm, warehouseId: e.target.value })}>
                <option value="">Select Warehouse *</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="adjMovement" style={labelStyle}>Adjustment Type *</label>
              <select id="adjMovement" className="sarvya-select" style={{ width: '100%' }} value={adjustForm.movementType} onChange={(e) => setAdjustForm({ ...adjustForm, movementType: e.target.value })}>
                <option value="ADJUSTMENT_IN">Stock In (+)</option>
                <option value="ADJUSTMENT_OUT">Stock Out (-)</option>
                <option value="DAMAGED_WRITE_OFF">Damaged / Shrinkage Write-Off (-)</option>
              </select>
            </div>
            <div>
              <label htmlFor="adjQty" style={labelStyle}>Quantity *</label>
              <input id="adjQty" className="sarvya-input" style={{ width: '100%' }} type="number" min="1" required value={adjustForm.quantity} onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })} placeholder="Quantity" />
            </div>
            <div>
              <label htmlFor="adjReason" style={labelStyle}>Adjustment Reason *</label>
              <input id="adjReason" className="sarvya-input" style={{ width: '100%' }} required value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} placeholder="Reason" />
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Post Ledger Adjustment</button>
          </form>

          <form onSubmit={handleTransfer} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}><ArrowLeftRight size={15} /> Inter-Warehouse Stock Transfer</h3>
            <div>
              <label htmlFor="trVariant" style={labelStyle}>Product SKU *</label>
              <select id="trVariant" className="sarvya-select" style={{ width: '100%' }} required value={transferForm.variantId} onChange={(e) => setTransferForm({ ...transferForm, variantId: e.target.value })}>
                <option value="">Select Variant SKU *</option>
                {Array.from(new Map(balances.map((b) => [b.variant_id, b])).values()).map((b) => (
                  <option key={b.variant_id} value={b.variant_id}>{b.sku} — {b.product_title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="trFromWh" style={labelStyle}>Source Warehouse *</label>
              <select id="trFromWh" className="sarvya-select" style={{ width: '100%' }} required value={transferForm.fromWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, fromWarehouseId: e.target.value })}>
                <option value="">From Warehouse *</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="trToWh" style={labelStyle}>Destination Warehouse *</label>
              <select id="trToWh" className="sarvya-select" style={{ width: '100%' }} required value={transferForm.toWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, toWarehouseId: e.target.value })}>
                <option value="">To Warehouse *</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="trQty" style={labelStyle}>Transfer Quantity *</label>
              <input id="trQty" className="sarvya-input" style={{ width: '100%' }} type="number" min="1" required value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} placeholder="Quantity" />
            </div>
            <div>
              <label htmlFor="trNote" style={labelStyle}>Transfer Note</label>
              <input id="trNote" className="sarvya-input" style={{ width: '100%' }} value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} placeholder="Transfer Note" />
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Execute Transfer</button>
          </form>
        </div>
      )}

      {tab === 'warehouses' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', alignItems: 'start' }}>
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
            <div>
              <label htmlFor="whCode" style={labelStyle}>Warehouse Code *</label>
              <input id="whCode" className="sarvya-input" style={{ width: '100%' }} required placeholder="e.g. WH-BLR" value={whForm.code} onChange={(e) => setWhForm({ ...whForm, code: e.target.value })} />
            </div>
            <div>
              <label htmlFor="whName" style={labelStyle}>Warehouse Name *</label>
              <input id="whName" className="sarvya-input" style={{ width: '100%' }} required placeholder="Warehouse Name" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} />
            </div>
            <div>
              <label htmlFor="whState" style={labelStyle}>State Code *</label>
              <input id="whState" className="sarvya-input" style={{ width: '100%' }} required placeholder="e.g. KA or MH" value={whForm.state_code} onChange={(e) => setWhForm({ ...whForm, state_code: e.target.value })} />
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Create Warehouse</button>
          </form>
        </div>
      )}
    </div>
  );
}
