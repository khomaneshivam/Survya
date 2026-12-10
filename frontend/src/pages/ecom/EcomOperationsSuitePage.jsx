import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { RefreshCw, Tag, RotateCcw, Receipt, Settings } from 'lucide-react';
import { Tabs, Skeleton } from '../../components/ui';

export default function EcomOperationsSuitePage({ defaultSection = 'promotions' }) {
  const [section, setSection] = useState(defaultSection);
  const [loading, setLoading] = useState(true);
  const [returnsList, setReturnsList] = useState([]);
  const [promos, setPromos] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [creditNotes, setCreditNotes] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [store, setStore] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [promoForm, setPromoForm] = useState({ code: '', title: '', discount_type: 'PERCENTAGE', discount_value: '10', min_cart_amount: '500', max_discount_cap: '500', usage_limit_total: '', starts_at: '', ends_at: '' });
  const [expForm, setExpForm] = useState({ category: 'MARKETING_ADS', title: '', amount: '', gst_input_amount: '0', vendor_name: '' });
  const [storeDraft, setStoreDraft] = useState(null);

  useEffect(() => {
    setSection(defaultSection);
  }, [defaultSection]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ret, pr, exp, cn, an, st] = await Promise.all([
        ecomApi.listReturns(),
        ecomApi.listPromotions(),
        ecomApi.listExpenses(),
        ecomApi.listCreditNotes(),
        ecomApi.getAnalytics(),
        ecomApi.getStore()
      ]);
      setReturnsList(ret || []);
      setPromos(pr || []);
      setExpenses(exp || []);
      setCreditNotes(cn || []);
      setAnalytics(an || null);
      setStore(st || null);
      setStoreDraft(st || null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreatePromo = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await ecomApi.createPromotion({
        ...promoForm,
        discount_value: Number(promoForm.discount_value || 0),
        min_cart_amount: Number(promoForm.min_cart_amount || 0),
        max_discount_cap: promoForm.max_discount_cap ? Number(promoForm.max_discount_cap) : null,
        usage_limit_total: promoForm.usage_limit_total ? Number(promoForm.usage_limit_total) : null,
        starts_at: promoForm.starts_at || null,
        ends_at: promoForm.ends_at || null
      });
      setNotice(`Promo '${promoForm.code || promoForm.title}' created.`);
      setPromoForm({ code: '', title: '', discount_type: 'PERCENTAGE', discount_value: '10', min_cart_amount: '500', max_discount_cap: '500', usage_limit_total: '', starts_at: '', ends_at: '' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleInspectReturn = async (retId, disp) => {
    setError('');
    try {
      const res = await ecomApi.inspectReturn(retId, { dispositions: [{ disposition: disp }] });
      setNotice(`RMA finalized (${disp}). Credit Note ${res.creditNoteNumber} issued.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await ecomApi.createExpense({
        ...expForm,
        amount: Number(expForm.amount),
        gst_input_amount: Number(expForm.gst_input_amount || 0)
      });
      setNotice(`Expense '${expForm.title}' recorded.`);
      setExpForm({ category: 'MARKETING_ADS', title: '', amount: '', gst_input_amount: '0', vendor_name: '' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const [uploadingField, setUploadingField] = useState('');

  const handleSaveStore = async (e) => {
    e.preventDefault();
    if (!storeDraft) return;
    setError('');
    try {
      const updated = await ecomApi.updateStore({
        store_slug: storeDraft.store_slug,
        store_name: storeDraft.store_name,
        legal_name: storeDraft.legal_name,
        gstin: storeDraft.gstin,
        state_code: storeDraft.state_code,
        logo_url: storeDraft.logo_url || null,
        banner_url: storeDraft.banner_url || null,
        brand_color: storeDraft.brand_color || '#0F766E',
        tax_inclusive_default: Boolean(storeDraft.tax_inclusive_default),
        allow_cod: Boolean(storeDraft.allow_cod),
        allow_store_pickup: storeDraft.allow_store_pickup !== false,
        cod_fee: Number(storeDraft.cod_fee || 0),
        flat_shipping_fee: Number(storeDraft.flat_shipping_fee || 0),
        free_shipping_threshold: storeDraft.free_shipping_threshold !== '' && storeDraft.free_shipping_threshold !== null ? Number(storeDraft.free_shipping_threshold) : null,
        return_window_days: Number(storeDraft.return_window_days || 7),
        stock_deduction_stage: storeDraft.stock_deduction_stage,
        invoice_prefix: storeDraft.invoice_prefix
      });
      setNotice(`Store settings saved. Live storefront: /x/${updated?.storefrontSlug || storeDraft.store_slug}`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUploadStoreAsset = async (field, file) => {
    if (!file) return;
    setUploadingField(field);
    setError('');
    try {
      const up = await ecomApi.uploadImage(file);
      const url = up?.url || up?.data?.url || '';
      if (url) {
        setStoreDraft((prev) => ({ ...prev, [field]: url }));
      }
    } catch (err) {
      setError(err.message || 'Image upload failed');
    } finally {
      setUploadingField('');
    }
  };

  const gst = analytics?.gstSummary || {};

  return (
    <div className="app-content-container enterprise-store-page">
      <div className="enterprise-page-header">
        <div className="enterprise-page-copy">
          <h1 className="sarvya-page-title">{store?.store_name || 'E-Commerce Store'} — Commercial Operations</h1>
          <p className="sarvya-page-subtitle">Promotions, RMA returns, expenses, GST register, and storefront policies.</p>
        </div>
        <div className="enterprise-page-actions">
          <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadAll}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      {loading && !store ? (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px' }}>
          <Skeleton style={{ height: '240px', borderRadius: '10px' }} />
          <Skeleton style={{ height: '240px', borderRadius: '10px' }} />
        </div>
      ) : null}

      <Tabs
        tabs={[
          { id: 'promotions', label: 'Coupons & Promos', icon: Tag },
          { id: 'returns', label: 'Returns & Refunds', icon: RotateCcw },
          { id: 'finance', label: 'Expenses & GST Register', icon: Receipt },
          { id: 'settings', label: 'Store Settings', icon: Settings }
        ]}
        activeTab={section}
        onChange={setSection}
        ariaLabel="Store operations tabs"
      />

      {section === 'promotions' && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', alignItems: 'start' }}>
          <div className="sarvya-card" style={{ padding: '16px' }}>
            {promos.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                No active coupons or promotions created yet. Use the form on the right to create your first promo code.
              </div>
            ) : promos.map((p) => (
              <div key={p.id} style={{ padding: '10px 0', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  <strong style={{ fontFamily: 'monospace' }}>{p.code || 'AUTO'}</strong> — {p.title}
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {p.discount_type} ({p.discount_value}) · Min Cart ₹{p.min_cart_amount} · Redeemed: {p.used_count}
                  </div>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, color: p.is_active ? 'var(--status-success-text)' : '#DC2626' }}>{p.is_active ? 'ACTIVE' : 'INACTIVE'}</span>
              </div>
            ))}
          </div>
          <form onSubmit={handleCreatePromo} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0 }}>New Coupon / Promotion</h4>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Coupon Code *</label>
              <input className="sarvya-input" required placeholder="e.g. SAVE15" value={promoForm.code} onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Promotion Title *</label>
              <input className="sarvya-input" required placeholder="e.g. Welcome 15% Off" value={promoForm.title} onChange={(e) => setPromoForm({ ...promoForm, title: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Discount Type</label>
              <select className="sarvya-select" value={promoForm.discount_type} onChange={(e) => setPromoForm({ ...promoForm, discount_type: e.target.value })} style={{ width: '100%' }}>
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED_AMOUNT">Fixed Flat ₹</option>
                <option value="FREE_SHIPPING">Free Shipping</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Discount Value</label>
              <input className="sarvya-input" type="number" step="0.01" placeholder="e.g. 15 or 200" value={promoForm.discount_value} onChange={(e) => setPromoForm({ ...promoForm, discount_value: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Minimum Cart Amount ₹</label>
              <input className="sarvya-input" type="number" step="0.01" placeholder="e.g. 500" value={promoForm.min_cart_amount} onChange={(e) => setPromoForm({ ...promoForm, min_cart_amount: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Maximum Discount Cap ₹</label>
              <input className="sarvya-input" type="number" step="0.01" placeholder="Optional max cap ₹" value={promoForm.max_discount_cap} onChange={(e) => setPromoForm({ ...promoForm, max_discount_cap: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Usage Limit (Total Uses)</label>
              <input className="sarvya-input" type="number" min="1" placeholder="Optional max redemptions" value={promoForm.usage_limit_total} onChange={(e) => setPromoForm({ ...promoForm, usage_limit_total: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Valid From</label>
                <input className="sarvya-input" type="date" value={promoForm.starts_at} onChange={(e) => setPromoForm({ ...promoForm, starts_at: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Valid Until</label>
                <input className="sarvya-input" type="date" value={promoForm.ends_at} onChange={(e) => setPromoForm({ ...promoForm, ends_at: e.target.value })} style={{ width: '100%' }} />
              </div>
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Create Promo</button>
          </form>
        </div>
      )}

      {section === 'returns' && (
        <div className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {returnsList.length === 0 ? (
            <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No RMA return requests logged.</div>
          ) : returnsList.map((r) => (
            <div key={r.id} style={{ padding: '12px', border: '1px solid #E2E8F0', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <strong>{r.return_number}</strong> · Order {r.order_reference} ({r.customer_name})
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Reason: {r.reason} · Refund Est: ₹{r.refund_amount} · Status: <strong>{r.status}</strong></div>
              </div>
              {['REQUESTED', 'APPROVED', 'RECEIVED'].includes(r.status) && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" className="sarvya-btn sarvya-btn-primary sarvya-btn-sm" onClick={() => handleInspectReturn(r.id, 'RESTOCK')}>Inspect: Restock &amp; Refund</button>
                  <button type="button" className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" onClick={() => handleInspectReturn(r.id, 'DAMAGED')}>Inspect: Damaged Write-off</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === 'finance' && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div className="sarvya-card" style={{ padding: '16px' }}>
              <h4 style={{ margin: '0 0 8px 0' }}>GST Tax Register (GSTR-1 &amp; ITC Summary)</h4>
              <div style={{ fontSize: '13px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                <div>Output CGST: <strong>₹{gst.outputTax?.cgst || 0}</strong></div>
                <div>Output SGST: <strong>₹{gst.outputTax?.sgst || 0}</strong></div>
                <div>Output IGST: <strong>₹{gst.outputTax?.igst || 0}</strong></div>
                <div>Total Output Tax: <strong>₹{gst.outputTax?.total || 0}</strong></div>
                <div>Input Tax Credit: <strong>₹{gst.inputTaxCredit?.total || 0}</strong></div>
                <div>Net GST Payable: <strong style={{ color: '#0F766E' }}>₹{gst.netGstPayable || 0}</strong></div>
              </div>
            </div>
            <div className="sarvya-card" style={{ padding: '16px' }}>
              <h4 style={{ margin: '0 0 8px 0' }}>Operating Expenses &amp; Credit Notes ({creditNotes.length})</h4>
              {expenses.map((ex) => (
                <div key={ex.id} style={{ padding: '8px 0', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span><strong>[{ex.category}]</strong> {ex.title} ({ex.expense_date})</span>
                  <span><strong>₹{ex.amount}</strong> <small>(GST ITC: ₹{ex.gst_input_amount})</small></span>
                </div>
              ))}
            </div>
          </div>
          <form onSubmit={handleCreateExpense} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0 }}>Record Operating Expense</h4>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Expense Category</label>
              <select className="sarvya-select" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} style={{ width: '100%' }}>
                <option value="MARKETING_ADS">Marketing &amp; Ads</option>
                <option value="PACKAGING">Packaging Supplies</option>
                <option value="SHIPPING_NON_RECOVERED">Shipping / Courier Bill</option>
                <option value="RENT">Warehouse / Office Rent</option>
                <option value="SALARIES">Salaries &amp; Wages</option>
                <option value="OTHER">Other Expense</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Expense Description *</label>
              <input className="sarvya-input" required placeholder="e.g. Corrugated shipping boxes" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Amount ₹ *</label>
              <input className="sarvya-input" type="number" step="0.01" required placeholder="0.00" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>GST Input Tax Credit ₹</label>
              <input className="sarvya-input" type="number" step="0.01" placeholder="0.00" value={expForm.gst_input_amount} onChange={(e) => setExpForm({ ...expForm, gst_input_amount: e.target.value })} style={{ width: '100%' }} />
            </div>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Save Expense</button>
          </form>
        </div>
      )}

      {section === 'settings' && storeDraft && (
        <form onSubmit={handleSaveStore} className="sarvya-card" style={{ padding: '20px', maxWidth: '760px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Store Name</label><input className="sarvya-input" value={storeDraft.store_name || ''} onChange={(e) => setStoreDraft({ ...storeDraft, store_name: e.target.value })} style={{ width: '100%' }} /></div>
          <div>
            <label style={{ fontSize: '12px', fontWeight: 600 }}>Storefront URL Slug <small style={{ color: 'var(--text-muted)' }}>(/x/{storeDraft.store_slug || 'store'})</small></label>
            <input className="sarvya-input" value={storeDraft.store_slug || ''} onChange={(e) => setStoreDraft({ ...storeDraft, store_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-') })} style={{ width: '100%' }} />
          </div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Legal Name</label><input className="sarvya-input" value={storeDraft.legal_name || ''} onChange={(e) => setStoreDraft({ ...storeDraft, legal_name: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>GSTIN</label><input className="sarvya-input" value={storeDraft.gstin || ''} onChange={(e) => setStoreDraft({ ...storeDraft, gstin: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Seller State Code</label><input className="sarvya-input" value={storeDraft.state_code || 'MH'} onChange={(e) => setStoreDraft({ ...storeDraft, state_code: e.target.value })} style={{ width: '100%' }} /></div>
          <div>
            <label style={{ fontSize: '12px', fontWeight: 600 }}>Brand Theme Color</label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="color" value={storeDraft.brand_color || '#0F766E'} onChange={(e) => setStoreDraft({ ...storeDraft, brand_color: e.target.value })} style={{ width: '40px', height: '36px', border: '1px solid #E2E8F0', borderRadius: '6px', cursor: 'pointer' }} />
              <input className="sarvya-input" value={storeDraft.brand_color || '#0F766E'} onChange={(e) => setStoreDraft({ ...storeDraft, brand_color: e.target.value })} style={{ flex: 1 }} />
            </div>
          </div>
          <div>
            <label style={{ fontSize: '12px', fontWeight: 600 }}>Store Logo URL</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input className="sarvya-input" placeholder="https://... or upload" value={storeDraft.logo_url || ''} onChange={(e) => setStoreDraft({ ...storeDraft, logo_url: e.target.value })} style={{ flex: 1 }} />
              <label className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                {uploadingField === 'logo_url' ? '...' : 'Upload'}
                <input type="file" accept="image/*" hidden onChange={(e) => handleUploadStoreAsset('logo_url', e.target.files?.[0])} />
              </label>
            </div>
          </div>
          <div>
            <label style={{ fontSize: '12px', fontWeight: 600 }}>Hero Banner URL</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input className="sarvya-input" placeholder="https://... or upload" value={storeDraft.banner_url || ''} onChange={(e) => setStoreDraft({ ...storeDraft, banner_url: e.target.value })} style={{ flex: 1 }} />
              <label className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                {uploadingField === 'banner_url' ? '...' : 'Upload'}
                <input type="file" accept="image/*" hidden onChange={(e) => handleUploadStoreAsset('banner_url', e.target.files?.[0])} />
              </label>
            </div>
          </div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Flat Shipping Fee ₹</label><input className="sarvya-input" type="number" value={storeDraft.flat_shipping_fee ?? 0} onChange={(e) => setStoreDraft({ ...storeDraft, flat_shipping_fee: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Free Shipping Above ₹</label><input className="sarvya-input" type="number" value={storeDraft.free_shipping_threshold ?? ''} onChange={(e) => setStoreDraft({ ...storeDraft, free_shipping_threshold: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>COD Fee ₹</label><input className="sarvya-input" type="number" value={storeDraft.cod_fee ?? 0} onChange={(e) => setStoreDraft({ ...storeDraft, cod_fee: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Return Window (Days)</label><input className="sarvya-input" type="number" min="0" value={storeDraft.return_window_days ?? 7} onChange={(e) => setStoreDraft({ ...storeDraft, return_window_days: e.target.value })} style={{ width: '100%' }} /></div>
          <div>
            <label style={{ fontSize: '12px', fontWeight: 600 }}>Stock Deduction Stage</label>
            <select className="sarvya-select" value={storeDraft.stock_deduction_stage || 'CONFIRMED'} onChange={(e) => setStoreDraft({ ...storeDraft, stock_deduction_stage: e.target.value })} style={{ width: '100%' }}>
              <option value="CONFIRMED">On Order Confirmed / Paid</option>
              <option value="PACKED">On Packed</option>
              <option value="SHIPPED">On Shipped</option>
            </select>
          </div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Invoice Prefix</label><input className="sarvya-input" value={storeDraft.invoice_prefix || 'INV'} onChange={(e) => setStoreDraft({ ...storeDraft, invoice_prefix: e.target.value })} style={{ width: '100%' }} /></div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '6px' }}>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <input type="checkbox" checked={Boolean(storeDraft.allow_cod)} onChange={(e) => setStoreDraft({ ...storeDraft, allow_cod: e.target.checked })} />
                Allow Cash on Delivery (COD)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <input type="checkbox" checked={Boolean(storeDraft.tax_inclusive_default)} onChange={(e) => setStoreDraft({ ...storeDraft, tax_inclusive_default: e.target.checked })} />
                Prices Include GST (Tax-Inclusive)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                <input type="checkbox" checked={storeDraft.allow_store_pickup !== false} onChange={(e) => setStoreDraft({ ...storeDraft, allow_store_pickup: e.target.checked })} />
                Allow Store Pickup
              </label>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {(storeDraft.storefrontSlug || storeDraft.store_slug) && (
                <a href={`/x/${storeDraft.storefrontSlug || storeDraft.store_slug}`} target="_blank" rel="noreferrer" className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm" style={{ textDecoration: 'none' }}>
                  Preview Storefront
                </a>
              )}
              <button type="submit" className="sarvya-btn sarvya-btn-primary">Save Store Settings</button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
