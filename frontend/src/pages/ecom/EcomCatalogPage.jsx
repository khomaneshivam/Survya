import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { Plus, Search, Download, Upload, Trash2, Layers, RefreshCw, Pencil, Image as ImageIcon, X } from 'lucide-react';

const EMPTY_PRODUCT_FORM = {
  title: '',
  category_name: '',
  brand: '',
  sku: '',
  base_price: '',
  mrp_price: '',
  cost_price: '',
  gst_percent: '18',
  hsn_sac_code: '',
  opening_stock: '10',
  reorder_point: '5',
  active_status: true,
  short_description: '',
  description: '',
  image_url: '',
  gallery: []
};

function optionsObjectToPairs(optionsObj) {
  if (!optionsObj || typeof optionsObj !== 'object') return [{ key: 'size', value: '' }];
  const entries = Object.entries(optionsObj).filter(([k]) => String(k || '').trim() !== '');
  return entries.length > 0
    ? entries.map(([key, value]) => ({ key: String(key), value: String(value ?? '') }))
    : [{ key: 'size', value: '' }];
}

function pairsToOptionsObject(pairs = []) {
  const out = {};
  for (const p of pairs) {
    const k = String(p.key || '').trim();
    const v = String(p.value || '').trim();
    if (k && v) out[k] = v;
  }
  return out;
}

export default function EcomCatalogPage() {
  const [products, setProducts] = useState([]);
  const [attributes, setAttributes] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create / Edit Product Modal
  const [showCreate, setShowCreate] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [form, setForm] = useState({ ...EMPTY_PRODUCT_FORM });
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);

  // Add / Edit Variant Modal
  const [variantTarget, setVariantTarget] = useState(null);
  const [editVariantTarget, setEditVariantTarget] = useState(null);
  const [varForm, setVarForm] = useState({
    sku: '',
    title: '',
    attributePairs: [{ key: 'size', value: '' }],
    selling_price: '',
    compare_at_price: '',
    cost_price: '',
    opening_stock: '10',
    low_stock_threshold: '5',
    image_url: '',
    status: 'ACTIVE'
  });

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

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...form,
        base_price: Number(form.base_price),
        mrp_price: form.mrp_price ? Number(form.mrp_price) : null,
        cost_price: Number(form.cost_price || 0),
        gst_percent: Number(form.gst_percent || 0),
        opening_stock: Number(form.opening_stock || 0),
        reorder_point: Number(form.reorder_point || 5),
        active_status: Boolean(form.active_status),
        image_url: form.image_url?.trim() || form.gallery?.[0] || null,
        gallery: Array.isArray(form.gallery) ? form.gallery.filter(Boolean) : []
      };
      if (editTarget) {
        await ecomApi.updateProduct(editTarget.id, payload);
        setNotice(`Updated product '${form.title}'.`);
        setEditTarget(null);
      } else {
        await ecomApi.createProduct(payload);
        setNotice(`Created product '${form.title}'.`);
        setShowCreate(false);
      }
      setForm({ ...EMPTY_PRODUCT_FORM });
      setGalleryUrlInput('');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const openEditProduct = (p) => {
    const existingGallery = (p.media || [])
      .map((m) => m.media_url || m.image_url)
      .filter(Boolean);
    if (p.image_url && !existingGallery.includes(p.image_url)) {
      existingGallery.unshift(p.image_url);
    }
    setForm({
      title: p.title || '',
      category_name: p.category_name || '',
      brand: p.brand || '',
      sku: p.sku || '',
      base_price: String(p.base_price ?? ''),
      mrp_price: p.mrp_price !== null && p.mrp_price !== undefined ? String(p.mrp_price) : '',
      cost_price: String(p.cost_price ?? 0),
      gst_percent: String(p.effectiveTaxRate ?? p.gst_percent ?? p.tax_rate ?? 0),
      hsn_sac_code: p.hsn_sac_code || '',
      opening_stock: '0',
      reorder_point: String(p.reorder_point ?? 5),
      active_status: Number(p.active_status ?? 1) === 1 && Number(p.is_active ?? 1) === 1,
      short_description: p.short_description || '',
      description: p.description || '',
      image_url: p.image_url || existingGallery[0] || '',
      gallery: existingGallery
    });
    setGalleryUrlInput('');
    setEditTarget(p);
  };

  const handleUploadProductImage = async (file, target = 'product') => {
    if (!file) return;
    setUploadingImg(true);
    setError('');
    try {
      const up = await ecomApi.uploadImage(file);
      const url = up?.url || up?.data?.url || '';
      if (!url) throw new Error('Upload did not return image URL.');
      if (target === 'variant') {
        setVarForm((prev) => ({ ...prev, image_url: url }));
      } else {
        setForm((prev) => ({
          ...prev,
          image_url: prev.image_url || url,
          gallery: prev.gallery.includes(url) ? prev.gallery : [...prev.gallery, url]
        }));
      }
    } catch (err) {
      setError(err.message || 'Image upload failed');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveVariant = async (e) => {
    e.preventDefault();
    setError('');
    const optionsObj = pairsToOptionsObject(varForm.attributePairs);
    const derivedTitle = varForm.title.trim() || Object.values(optionsObj).join(' / ') || varForm.sku;
    try {
      if (editVariantTarget) {
        await ecomApi.updateVariant(editVariantTarget.id, {
          sku: varForm.sku,
          title: derivedTitle,
          options: optionsObj,
          selling_price: Number(varForm.selling_price || 0),
          compare_at_price: varForm.compare_at_price ? Number(varForm.compare_at_price) : null,
          cost_price: Number(varForm.cost_price || 0),
          low_stock_threshold: Number(varForm.low_stock_threshold || 5),
          image_url: varForm.image_url || null,
          status: varForm.status || 'ACTIVE'
        });
        setNotice(`Updated SKU variant '${varForm.sku}'.`);
        setEditVariantTarget(null);
      } else if (variantTarget) {
        await ecomApi.createVariant(variantTarget.id, {
          sku: varForm.sku,
          title: derivedTitle,
          options: optionsObj,
          selling_price: Number(varForm.selling_price || variantTarget.base_price),
          compare_at_price: varForm.compare_at_price ? Number(varForm.compare_at_price) : null,
          cost_price: Number(varForm.cost_price || variantTarget.cost_price || 0),
          opening_stock: Number(varForm.opening_stock || 0),
          low_stock_threshold: Number(varForm.low_stock_threshold || 5),
          image_url: varForm.image_url || null
        });
        setNotice(`Added variant SKU '${varForm.sku}' to ${variantTarget.title}.`);
        setVariantTarget(null);
      }
      setVarForm({
        sku: '',
        title: '',
        attributePairs: [{ key: 'size', value: '' }],
        selling_price: '',
        compare_at_price: '',
        cost_price: '',
        opening_stock: '10',
        low_stock_threshold: '5',
        image_url: '',
        status: 'ACTIVE'
      });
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
          <button
            type="button"
            className="sarvya-btn sarvya-btn-primary"
            onClick={() => {
              setEditTarget(null);
              setForm({ ...EMPTY_PRODUCT_FORM });
              setGalleryUrlInput('');
              setShowCreate(true);
            }}
          >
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
                <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                  {p.image_url ? (
                    <img src={p.image_url} alt={p.title} style={{ width: '52px', height: '52px', borderRadius: '8px', objectFit: 'cover', border: '1px solid #E2E8F0', flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: '52px', height: '52px', borderRadius: '8px', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <ImageIcon size={20} color="#94A3B8" />
                    </div>
                  )}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, fontSize: '15px' }}>{p.title}</span>
                      {p.category_name && <span style={{ fontSize: '11px', background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: '999px', fontWeight: 600 }}>{p.category_name}</span>}
                      {p.hsn_sac_code && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>HSN: {p.hsn_sac_code}</span>}
                      <span style={{ fontSize: '11px', color: '#059669', fontWeight: 700 }}>GST {p.effectiveTaxRate}%</span>
                      {(Number(p.active_status ?? 1) === 0 || Number(p.is_active ?? 1) === 0) && (
                        <span style={{ fontSize: '11px', background: '#FEF2F2', color: '#DC2626', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>INACTIVE</span>
                      )}
                    </div>
                    {p.short_description && <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>{p.short_description}</div>}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                    onClick={() => openEditProduct(p)}
                  >
                    <Pencil size={13} /> Edit Product
                  </button>
                  <button
                    type="button"
                    className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                    onClick={() => {
                      setEditVariantTarget(null);
                      setVariantTarget(p);
                      setVarForm({
                        sku: `${p.sku || 'SKU'}-V${(p.variants?.length || 0) + 1}`,
                        title: '',
                        attributePairs: [{ key: 'size', value: '' }],
                        selling_price: String(p.base_price),
                        compare_at_price: p.mrp_price ? String(p.mrp_price) : '',
                        cost_price: String(p.cost_price || 0),
                        opening_stock: '10',
                        low_stock_threshold: String(p.reorder_point ?? 5),
                        image_url: p.image_url || '',
                        status: 'ACTIVE'
                      });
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
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(p.variants || []).map((v) => (
                      <tr key={v.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontWeight: 600 }}>{v.sku}</td>
                        <td style={{ padding: '6px 8px' }}>
                          {v.title}
                          {v.options && Object.keys(v.options).length > 0 && (
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                              {Object.entries(v.options).map(([k, val]) => `${k}: ${val}`).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>₹{Number(v.selling_price || 0).toLocaleString('en-IN')}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--text-secondary)' }}>₹{Number(v.cost_price || 0).toLocaleString('en-IN')}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{v.stockSummary?.onHand ?? 0}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', color: '#D97706' }}>{v.stockSummary?.reserved ?? 0}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: (v.stockSummary?.available ?? 0) > 0 ? '#059669' : '#DC2626' }}>
                          {v.stockSummary?.available ?? 0}
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                          <button
                            type="button"
                            className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                            onClick={() => {
                              setVariantTarget(null);
                              setEditVariantTarget(v);
                              setVarForm({
                                sku: v.sku || '',
                                title: v.title || '',
                                attributePairs: optionsObjectToPairs(v.options),
                                selling_price: String(v.selling_price ?? 0),
                                compare_at_price: v.compare_at_price !== null && v.compare_at_price !== undefined ? String(v.compare_at_price) : '',
                                cost_price: String(v.cost_price ?? 0),
                                opening_stock: '0',
                                low_stock_threshold: String(v.low_stock_threshold ?? 5),
                                image_url: v.image_url || '',
                                status: v.status || 'ACTIVE'
                              });
                            }}
                          >
                            <Pencil size={12} /> Edit
                          </button>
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

      {(showCreate || editTarget) && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <form onSubmit={handleSaveProduct} className="sarvya-card" style={{ width: '100%', maxWidth: '640px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '90dvh', overflowY: 'auto' }}>
            <h3 style={{ margin: 0 }}>{editTarget ? `Edit Product — ${editTarget.title}` : 'Create Store Product'}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Product Title *</label>
                <input className="sarvya-input" required placeholder="e.g. Artisan Gift Hamper" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Base SKU</label>
                <input className="sarvya-input" disabled={Boolean(editTarget)} placeholder="Auto-generated if blank" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Category</label>
                <input className="sarvya-input" placeholder="e.g. Gift Hampers" value={form.category_name} onChange={(e) => setForm({ ...form, category_name: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Brand</label>
                <input className="sarvya-input" placeholder="Brand name" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Selling Price ₹ *</label>
                <input className="sarvya-input" required type="number" min="0" step="0.01" placeholder="2499" value={form.base_price} onChange={(e) => setForm({ ...form, base_price: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>MRP / Compare-At ₹</label>
                <input className="sarvya-input" type="number" min="0" step="0.01" placeholder="2999" value={form.mrp_price} onChange={(e) => setForm({ ...form, mrp_price: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Cost Price ₹</label>
                <input className="sarvya-input" type="number" min="0" step="0.01" placeholder="1200" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>GST Rate %</label>
                <input className="sarvya-input" type="number" min="0" step="0.01" placeholder="18" value={form.gst_percent} onChange={(e) => setForm({ ...form, gst_percent: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>HSN / SAC Code</label>
                <input className="sarvya-input" placeholder="e.g. 210690" value={form.hsn_sac_code} onChange={(e) => setForm({ ...form, hsn_sac_code: e.target.value })} style={{ width: '100%' }} />
              </div>
              {editTarget ? (
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Reorder Point (Low Stock Alert)</label>
                  <input className="sarvya-input" type="number" min="0" value={form.reorder_point} onChange={(e) => setForm({ ...form, reorder_point: e.target.value })} style={{ width: '100%' }} />
                </div>
              ) : (
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Opening Stock</label>
                  <input className="sarvya-input" type="number" min="0" placeholder="10" value={form.opening_stock} onChange={(e) => setForm({ ...form, opening_stock: e.target.value })} style={{ width: '100%' }} />
                </div>
              )}
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Short Description</label>
              <input className="sarvya-input" placeholder="Concise product tagline" value={form.short_description} onChange={(e) => setForm({ ...form, short_description: e.target.value })} style={{ width: '100%' }} />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Full Description</label>
              <textarea className="sarvya-input" rows={2} placeholder="Detailed product description, ingredients, dimensions..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} style={{ width: '100%' }} />
            </div>

            <div style={{ padding: '12px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700 }}>Product Images &amp; Gallery</label>
                <label className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={13} /> {uploadingImg ? 'Uploading...' : 'Upload Photo'}
                  <input type="file" accept="image/*" hidden onChange={(e) => handleUploadProductImage(e.target.files?.[0], 'product')} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  className="sarvya-input"
                  placeholder="Paste image URL (https://...) and click Add"
                  value={galleryUrlInput}
                  onChange={(e) => setGalleryUrlInput(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                  onClick={() => {
                    const u = galleryUrlInput.trim();
                    if (!u) return;
                    setForm((prev) => ({
                      ...prev,
                      image_url: prev.image_url || u,
                      gallery: prev.gallery.includes(u) ? prev.gallery : [...prev.gallery, u]
                    }));
                    setGalleryUrlInput('');
                  }}
                >
                  Add URL
                </button>
              </div>
              {form.gallery.length > 0 && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {form.gallery.map((url, idx) => (
                    <div key={`${url}-${idx}`} style={{ position: 'relative', width: '68px', height: '68px', borderRadius: '8px', overflow: 'hidden', border: form.image_url === url ? '2px solid #0F766E' : '1px solid #CBD5E1' }}>
                      <img
                        src={url}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                        title="Click to make Primary image"
                        onClick={() => setForm((prev) => ({ ...prev, image_url: url }))}
                      />
                      <button
                        type="button"
                        onClick={() => setForm((prev) => {
                          const nextGal = prev.gallery.filter((_, i) => i !== idx);
                          return {
                            ...prev,
                            gallery: nextGal,
                            image_url: prev.image_url === url ? (nextGal[0] || '') : prev.image_url
                          };
                        })}
                        style={{ position: 'absolute', top: '2px', right: '2px', background: 'rgba(0,0,0,0.65)', color: '#fff', border: 'none', borderRadius: '999px', width: '18px', height: '18px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <input type="checkbox" checked={Boolean(form.active_status)} onChange={(e) => setForm({ ...form, active_status: e.target.checked })} />
                Active on Storefront
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => { setShowCreate(false); setEditTarget(null); }}>Cancel</button>
                <button type="submit" className="sarvya-btn sarvya-btn-primary">{editTarget ? 'Save Changes' : 'Save Product'}</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {(variantTarget || editVariantTarget) && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <form onSubmit={handleSaveVariant} className="sarvya-card" style={{ width: '100%', maxWidth: '520px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '90dvh', overflowY: 'auto' }}>
            <h3 style={{ margin: 0 }}>{editVariantTarget ? `Edit SKU Variant — ${editVariantTarget.sku}` : `Add SKU Variant — ${variantTarget.title}`}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>SKU Code *</label>
                <input className="sarvya-input" required placeholder="e.g. TEE-NVY-L" value={varForm.sku} onChange={(e) => setVarForm({ ...varForm, sku: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Variant Title *</label>
                <input className="sarvya-input" required placeholder="e.g. L / Navy Blue" value={varForm.title} onChange={(e) => setVarForm({ ...varForm, title: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Selling Price ₹ *</label>
                <input className="sarvya-input" type="number" step="0.01" required value={varForm.selling_price} onChange={(e) => setVarForm({ ...varForm, selling_price: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Cost Price ₹</label>
                <input className="sarvya-input" type="number" step="0.01" value={varForm.cost_price} onChange={(e) => setVarForm({ ...varForm, cost_price: e.target.value })} style={{ width: '100%' }} />
              </div>
              {editVariantTarget ? (
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Status</label>
                  <select className="sarvya-select" value={varForm.status} onChange={(e) => setVarForm({ ...varForm, status: e.target.value })} style={{ width: '100%' }}>
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Opening Stock</label>
                  <input className="sarvya-input" type="number" min="0" value={varForm.opening_stock} onChange={(e) => setVarForm({ ...varForm, opening_stock: e.target.value })} style={{ width: '100%' }} />
                </div>
              )}
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Low Stock Threshold</label>
                <input className="sarvya-input" type="number" min="0" value={varForm.low_stock_threshold} onChange={(e) => setVarForm({ ...varForm, low_stock_threshold: e.target.value })} style={{ width: '100%' }} />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700 }}>Variant Attributes (Size, Color, Weight, etc.)</label>
                <button
                  type="button"
                  className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
                  onClick={() => setVarForm({ ...varForm, attributePairs: [...(varForm.attributePairs || []), { key: '', value: '' }] })}
                >
                  + Add Attribute
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {(varForm.attributePairs || []).map((pair, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '6px', alignItems: 'center' }}>
                    <input
                      className="sarvya-input"
                      placeholder="Key (e.g. size)"
                      value={pair.key}
                      onChange={(e) => {
                        const next = [...varForm.attributePairs];
                        next[idx] = { ...next[idx], key: e.target.value };
                        setVarForm({ ...varForm, attributePairs: next });
                      }}
                    />
                    <input
                      className="sarvya-input"
                      placeholder="Value (e.g. L)"
                      value={pair.value}
                      onChange={(e) => {
                        const next = [...varForm.attributePairs];
                        next[idx] = { ...next[idx], value: e.target.value };
                        setVarForm({ ...varForm, attributePairs: next });
                      }}
                    />
                    {varForm.attributePairs.length > 1 && (
                      <button
                        type="button"
                        className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm"
                        onClick={() => setVarForm({ ...varForm, attributePairs: varForm.attributePairs.filter((_, i) => i !== idx) })}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Variant Swatch / Photo URL</label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input className="sarvya-input" placeholder="https://... or upload" value={varForm.image_url} onChange={(e) => setVarForm({ ...varForm, image_url: e.target.value })} style={{ flex: 1 }} />
                <label className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" style={{ cursor: 'pointer' }}>
                  Upload
                  <input type="file" accept="image/*" hidden onChange={(e) => handleUploadProductImage(e.target.files?.[0], 'variant')} />
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={() => { setVariantTarget(null); setEditVariantTarget(null); }}>Cancel</button>
              <button type="submit" className="sarvya-btn sarvya-btn-primary">{editVariantTarget ? 'Save Variant' : 'Add Variant'}</button>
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
