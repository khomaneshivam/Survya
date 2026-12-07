import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import {
  ShoppingBag,
  TrendingUp,
  Package,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  ExternalLink,
  Truck,
  Tag,
  Receipt
} from 'lucide-react';

function fmtCurrency(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function EcomDashboardPage({ onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [store, setStore] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [st, bi] = await Promise.all([ecomApi.getStore(), ecomApi.getAnalytics()]);
      setStore(st);
      setAnalytics(bi);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSeedDemo = async () => {
    setSeeding(true);
    setNotice('');
    setError('');
    try {
      const res = await ecomApi.seedDemoStore({});
      setNotice(`Demo D2C Store seeded (${res.productsCount} products, storefront /x/${res.storefrontSlug}, ${res.seededWorkflowsCount} workflows).`);
      await loadData();
    } catch (e) {
      setError(e.message);
    } finally {
      setSeeding(false);
    }
  };

  const profit = analytics?.profitSummary || {};
  const inv = analytics?.inventorySummary || {};
  const gst = analytics?.gstSummary || {};
  const funnel = analytics?.attributionFunnel?.funnelTotals || {};
  const topProducts = analytics?.topProducts || [];

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sarvya-page-title">{store?.store_name || 'E-Commerce Store'} — Command Center</h1>
          <p className="sarvya-page-subtitle">
            Real-time Gross Revenue, Moving-Average COGS, Net Margin, Low-Stock Reorders &amp; WhatsApp Attribution.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {(store?.storefrontSlug || store?.store_slug) && (
            <a
              href={`/x/${store.storefrontSlug || store.store_slug}`}
              target="_blank"
              rel="noreferrer"
              className="sarvya-btn sarvya-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
            >
              <ExternalLink size={14} /> Open Storefront
            </a>
          )}
          <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadData} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            className="sarvya-btn"
            style={{ background: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            onClick={handleSeedDemo}
            disabled={seeding}
          >
            <Sparkles size={14} /> {seeding ? 'Seeding...' : 'Seed Demo Store Suite'}
          </button>
        </div>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', border: '1px solid #A7F3D0', fontSize: '13px' }}>{notice}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Gross Revenue ({profit.orderCount || 0} orders)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '6px' }}>{fmtCurrency(profit.grossOrdersRevenue)}</div>
          <div style={{ fontSize: '12px', color: '#059669', marginTop: '4px' }}>AOV: {fmtCurrency(profit.averageOrderValue)} · Prepaid {profit.prepaidOrdersCount || 0} / COD {profit.codOrdersCount || 0}</div>
        </div>
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Gross Profit &amp; Margin</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0F766E', marginTop: '6px' }}>{fmtCurrency(profit.grossProfit)}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>COGS: {fmtCurrency(profit.cogsTotal)} · Margin: {profit.grossMarginPct || 0}%</div>
        </div>
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Net Profit (After Expenses)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: (profit.netProfit || 0) >= 0 ? '#15803D' : '#DC2626', marginTop: '6px' }}>{fmtCurrency(profit.netProfit)}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>Expenses: {fmtCurrency(profit.totalExpenses)} · Net GST: {fmtCurrency(gst.netGstPayable)}</div>
        </div>
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Stock Valuation &amp; Alerts</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '6px' }}>{fmtCurrency(inv.totalValuation)}</div>
          <div style={{ fontSize: '12px', color: (inv.lowStockCount || 0) > 0 ? '#D97706' : '#059669', marginTop: '4px' }}>
            {inv.totalAvailable || 0} avail units · {inv.lowStockCount || 0} low-stock SKUs
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
        {[
          { id: 'ecom_catalog', label: 'Products & Variants', icon: ShoppingBag },
          { id: 'ecom_inventory', label: 'Warehouses & Stock', icon: Package },
          { id: 'ecom_procurement', label: 'Suppliers & PO/GRN', icon: TrendingUp },
          { id: 'ecom_orders', label: 'Orders & Shipments', icon: Truck },
          { id: 'ecom_promotions', label: 'Coupons & Promos', icon: Tag },
          { id: 'ecom_finance', label: 'GST, Invoices & P&L', icon: Receipt }
        ].map((nav) => {
          const Icon = nav.icon;
          return (
            <button
              key={nav.id}
              type="button"
              className="sarvya-card"
              onClick={() => onNavigate?.(nav.id)}
              style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', textAlign: 'left', border: '1px solid var(--border-color)' }}
            >
              <Icon size={17} color="#0F766E" />
              <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>{nav.label}</span>
            </button>
          );
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: 700 }}>WhatsApp &amp; Storefront Attribution Funnel</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px', textAlign: 'center' }}>
            {[
              { label: 'Store Views', val: funnel.storeViews || 0 },
              { label: 'Product Views', val: funnel.productViews || 0 },
              { label: 'Add to Cart', val: funnel.addToCart || 0 },
              { label: 'Checkout', val: funnel.checkoutsStarted || 0 },
              { label: 'Orders', val: funnel.ordersCompleted || 0 }
            ].map((s) => (
              <div key={s.label} style={{ background: '#F8FAFC', borderRadius: '8px', padding: '10px 6px', border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{s.val}</div>
                <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="sarvya-card" style={{ padding: '16px' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={15} color="#D97706" /> Low-Stock Alerts ({inv.lowStockCount || 0})
          </h3>
          {(inv.lowStockItems || []).length === 0 ? (
            <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>All tracked SKUs are above reorder points.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
              {inv.lowStockItems.slice(0, 8).map((b) => (
                <div key={`${b.variant_id}-${b.warehouse_id}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '6px 8px', background: '#FFFBEB', borderRadius: '6px' }}>
                  <span><strong>{b.sku}</strong> — {b.product_title} ({b.warehouse_code})</span>
                  <span style={{ fontWeight: 700, color: '#B45309' }}>Avail: {b.available_qty} / RP: {b.reorder_point}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {topProducts.length > 0 && (
        <div className="sarvya-card" style={{ padding: '16px' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: 700 }}>Top Performing SKUs</h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', textAlign: 'left' }}>
                  <th style={{ padding: '8px' }}>Product / Variant</th>
                  <th style={{ padding: '8px' }}>SKU</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Units Sold</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Revenue</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>COGS</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Gross Profit</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.slice(0, 10).map((tp) => (
                  <tr key={`${tp.variant_id}-${tp.variant_sku}`} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '8px', fontWeight: 600 }}>{tp.item_title} {tp.variant_label ? `(${tp.variant_label})` : ''}</td>
                    <td style={{ padding: '8px', fontFamily: 'monospace' }}>{tp.variant_sku}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{tp.units_sold}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{fmtCurrency(tp.gross_revenue)}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{fmtCurrency(tp.total_cogs)}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: '#059669' }}>{fmtCurrency(tp.grossProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
