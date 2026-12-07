import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { Plus, Search, Download, Upload, Trash2, Layers, RefreshCw } from 'lucide-react';

export default function EcomCatalogPage() {
  const [products, setProducts] = useState([]);
  const [attributes, setAttributes] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create Product Modal
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    title: '',
    category_name: '',
    brand: '',
    sku: '',
    base_price: '',
    mrp_price: '',
    cost_price: '',
    gst_percent: '12',
    hsn_sac_code: '',
    opening_stock: '10',
    short_description: ''
  });

  // Add Variant Modal
  const [variantTarget, setVariantTarget] = useState(null);
  const [varForm, setVarForm] = useState({ sku: '', title: '', optionKey: 'size', optionValue: '', selling_price: '', cost_price: '', opening_stock: '10' });

  // CSV Import Modal
  const [showCsv, setShowCsv] = useState(false);
  const [csvText, setCsvText] = useState('title,sku,category,brand,selling_price,mrp,cost_price,gst_percent,hsn,stock\nHandloom Linen Tote,VLC-TOTE-01,Accessories,Verdant,799,999,280,12,420222,30');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [prods, attrs] = await Promise.all([ecomApi.listProducts(search), ecomApi.listAttributes()]);
      setProducts(prods || []);
      setAttributes(attrs || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await ecomApi.createProduct({
        ...form,
        base_price: Number(form.base_price),
        mrp_price: form.mrp_price ? Number(form.mrp_price) : null,
        cost_price: Number(form.cost_price || 0),
        gst_percent: Number(form.gst_percent || 0),
        opening_stock: Number(form.opening_stock || 0)
      });
      setShowCreate(false);
      setNotice(`Created product '${form.title}'.`);
      setForm({ title: '', category_name: '', brand: '', sku: '', base_price: '', mrp_price: '', cost_price: '', gst_percent: '12', hsn_sac_code: '', opening_stock: '10', short_description: '' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddVariant = async (e) => {
    e.preventDefault();
    if (!variantTarget) return;
    setError('');
    try {
      await ecomApi.createVariant(variantTarget.id, {
        sku: varForm.sku,
        title: varForm.title || varForm.optionValue,
        options: varForm.optionValue ? { [varForm.optionKey]: varForm.optionValue } : {},
        selling_price: Number(varForm.selling_price || variantTarget.base_price),
        cost_price: Number(varForm.cost_price || variantTarget.cost_price || 0),
        opening_stock: Number(varForm.opening_stock || 0)
      });
      setNotice(`Added variant SKU '${varForm.sku}' to ${variantTarget.title}.`);
      setVariantTarget(null);
      setVarForm({ sku: '', title: '', optionKey: 'size', optionValue: '', selling_price: '', cost_price: '', opening_stock: '10' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleImportCsv = async () => {
    setError('');
    try {
      const res = await ecomApi.importProductsCsv(csvText);
      setNotice(`CSV imported: ${res.importedCount} product(s), ${res.errorCount} error(s).`);
      setShowCsv(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    try {
      await ecomApi.deleteProduct(id);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sarvya-page-title">Products, Dynamic Attributes &amp; SKU Variants</h1>
          <p className="sarvya-page-subtitle">Manage storefront products, HSN/GST slabs, multi-attribute SKUs, and bulk CSV catalog sync.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => setShowCsv(true)}>
            <Upload size={14} /> Import CSV
          </button>
          <a href="/api/v1/ecom/products/export-csv" className="sarvya-btn sarvya-btn-secondary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <Download size={14} /> Export CSV
          </a>
          <button type="button" className="sarvya-btn sarvya-btn-primary" onClick={() => setShowCreate(true)}>
            <Plus size={14} /> New Product
          </button>
        </div>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '420px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
          <input
            type="text"
            className="sarvya-input"
            placeholder="Search by product title, SKU, brand..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%', paddingLeft: '32px' }}
          />
        </div>
        <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadAll}>
          <RefreshCw size={14} /> Refresh
        </button>
        {attributes.length > 0 && (
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            Attributes: {attributes.map((a) => `${a.name} (${(a.options || []).length})`).join(' · ')}
          </div>
        )}
      </div>

      {loading ? (
        <div className="sarvya-card" style={{ padding: '24px', color: 'var(--text-muted)' }}>Loading products...</div>
      ) : products.length === 0 ? (
        <div className="sarvya-card" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
          No E-Commerce products found yet. Click <strong>New Product</strong> or seed demo data from Store Overview.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {products.map((p) => (
            <div key={p.id} className="sarvya-card" style={{ padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 800, fontSize: '15px' }}>{p.title}</span>
                    {p.category_name && <span style={{ fontSize: '11px', background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: '999px', fontWeight: 600 }}>{p.category_name}</span>}
                    {p.hsn_sac_code && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>HSN: {p.hsn_sac_code}</span>}
                    <span style={{ fontSize: '11px', color: '#059669', fontWeight: 700 }}>GST {p.effectiveTaxRate}%</span>
                  </div>
                  {p.short_description && <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>{p.short_description}</div>}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                    onClick={() => {
                      setVariantTarget(p);
                      setVarForm({ sku: `${p.sku || 'SKU'}-V${(p.variants?.length || 0) + 1}`, title: '', optionKey: 'size', optionValue: '', selling_price: String(p.base_price), cost_price: String(p.cost_price || 0), opening_stock: '10' });
                    }}
                  >
                    <Layers size={13} /> + Add Variant SKU
                  </button>
                  <button type="button" className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm" onClick={() => handleDelete(p.id)} title="Archive Product">
                    <Trash2 size={14} color="#DC2626" />
                  </button>
                </div>
              </div>

              <div style={{ marginTop: '12px', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left' }}>
                      <th style={{ padding: '6px 8px' }}>SKU</th>
                      <th style={{ padding: '6px 8px' }}>Variant</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Selling Price</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cost (MAC)</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>On Hand</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Reserved</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Available</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(p.variants || []).map((v) => (
                      <tr key={v.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontWeight: 600 }}>{v.sku}</td>
                        <td style={{ padding: '6px 8px' }}>{v.title}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>₹{Number(v.selling_price || 0).toLocaleString('en-IN')}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--text-secondary)' }}>₹{Number(v.cost_price || 0).toLocaleString('en-IN')}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{v.stockSummary?.onHand ?? 0}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', color: '#D97706' }}>{v.stockSummary?.reserved ?? 0}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: (v.stockSummary?.available ?? 0) > 0 ? '#059669' : '#DC2626' }}>
                          {v.stockSummary?.available ?? 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {showCreate && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <form onSubmit={handleCreateProduct} className="sarvya-card" style={{ width: '100%', maxWidth: '540px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '90dvh', overflowY: 'auto' }}>
            <h3 style={{ margin: 0 }}>Create Store Product</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <input className="sarvya-input" required placeholder="Product Title *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              <input className="sarvya-input" placeholder="SKU (auto if blank)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
              <input className="sarvya-input" placeholder="Category (e.g. Apparel)" value={form.category_name} onChange={(e) => setForm({ ...form, category_name: e.target.value })} />
              <input className="sarvya-input" placeholder="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
              <input className="sarvya-input" required type="number" min="0" step="0.01" placeholder="Selling Price *" value={form.base_price} onChange={(e) => setForm({ ...form, base_price: e.target.value })} />
              <input className="sarvya-input" type="number" min="0" step="0.01" placeholder="MRP / Compare-At" value={form.mrp_price} onChange={(e) => setForm({ ...form, mrp_price: e.target.value })} />
              <input className="sarvya-input" type="number" min="0" step="0.01" placeholder="Cost Price" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} />
              <input className="sarvya-input" type="number" min="0" step="0.01" placeholder="GST %" value={form.gst_percent} onChange={(e) => setForm({ ...form, gst_percent: e.target.value })} />
              <input className="sarvya-input" placeholder="HSN Code" value={form.hsn_sac_code} onChange={(e) => setForm({ ...form, hsn_sac_code: e.target.value })} />
              <input className="sarvya-input" type="number" min="0" placeholder="Opening Stock" value={form.opening_stock} onChange={(e) => setForm({ ...form, opening_stock: e.target.value })} />
            </div>
            <input className="sarvya-input" placeholder="Short description" value={form.short_description} onChange={(e) => setForm({ ...form, short_description: e.target.value })} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button type="submit" className="sarvya-btn sarvya-btn-primary">Save Product</button>
            </div>
          </form>
        </div>
      )}

      {variantTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <form onSubmit={handleAddVariant} className="sarvya-card" style={{ width: '100%', maxWidth: '460px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ margin: 0 }}>Add SKU Variant — {variantTarget.title}</h3>
            <input className="sarvya-input" required placeholder="SKU *" value={varForm.sku} onChange={(e) => setVarForm({ ...varForm, sku: e.target.value })} />
            <input className="sarvya-input" required placeholder="Variant Title (e.g. L / Navy)" value={varForm.title} onChange={(e) => setVarForm({ ...varForm, title: e.target.value })} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <input className="sarvya-input" placeholder="Option Key (e.g. size)" value={varForm.optionKey} onChange={(e) => setVarForm({ ...varForm, optionKey: e.target.value })} />
              <input className="sarvya-input" placeholder="Option Value (e.g. L)" value={varForm.optionValue} onChange={(e) => setVarForm({ ...varForm, optionValue: e.target.value })} />
              <input className="sarvya-input" type="number" step="0.01" placeholder="Selling Price" value={varForm.selling_price} onChange={(e) => setVarForm({ ...varForm, selling_price: e.target.value })} />
              <input className="sarvya-input" type="number" step="0.01" placeholder="Cost Price" value={varForm.cost_price} onChange={(e) => setVarForm({ ...varForm, cost_price: e.target.value })} />
              <input className="sarvya-input" type="number" min="0" placeholder="Opening Stock" value={varForm.opening_stock} onChange={(e) => setVarForm({ ...varForm, opening_stock: e.target.value })} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => setVariantTarget(null)}>Cancel</button>
              <button type="submit" className="sarvya-btn sarvya-btn-primary">Add Variant</button>
            </div>
          </form>
        </div>
      )}

      {showCsv && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div className="sarvya-card" style={{ width: '100%', maxWidth: '580px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h3 style={{ margin: 0 }}>Bulk Import Products (CSV)</h3>
            <textarea className="sarvya-input" rows={8} value={csvText} onChange={(e) => setCsvText(e.target.value)} style={{ fontFamily: 'monospace', fontSize: '12px' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => setShowCsv(false)}>Cancel</button>
              <button type="button" className="sarvya-btn sarvya-btn-primary" onClick={handleImportCsv}>Run CSV Import</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
