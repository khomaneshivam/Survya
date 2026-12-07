import React, { useEffect, useState, useCallback } from 'react';
import { ecomApi } from '../../utils/ecomApi';
import { RefreshCw, Tag, RotateCcw, Receipt, Settings } from 'lucide-react';

export default function EcomOperationsSuitePage({ defaultSection = 'promotions' }) {
  const [section, setSection] = useState(defaultSection);
  const [returnsList, setReturnsList] = useState([]);
  const [promos, setPromos] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [creditNotes, setCreditNotes] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [store, setStore] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [promoForm, setPromoForm] = useState({ code: '', title: '', discount_type: 'PERCENTAGE', discount_value: '10', min_cart_amount: '500', max_discount_cap: '500' });
  const [expForm, setExpForm] = useState({ category: 'MARKETING_ADS', title: '', amount: '', gst_input_amount: '0', vendor_name: '' });
  const [storeDraft, setStoreDraft] = useState(null);

  useEffect(() => {
    setSection(defaultSection);
  }, [defaultSection]);

  const loadAll = useCallback(async () => {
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
        max_discount_cap: promoForm.max_discount_cap ? Number(promoForm.max_discount_cap) : null
      });
      setNotice(`Promo '${promoForm.code || promoForm.title}' created.`);
      setPromoForm({ code: '', title: '', discount_type: 'PERCENTAGE', discount_value: '10', min_cart_amount: '500', max_discount_cap: '500' });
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

  const handleSaveStore = async (e) => {
    e.preventDefault();
    if (!storeDraft) return;
    setError('');
    try {
      await ecomApi.updateStore({
        store_name: storeDraft.store_name,
        legal_name: storeDraft.legal_name,
        gstin: storeDraft.gstin,
        state_code: storeDraft.state_code,
        allow_cod: storeDraft.allow_cod,
        cod_fee: Number(storeDraft.cod_fee || 0),
        flat_shipping_fee: Number(storeDraft.flat_shipping_fee || 0),
        free_shipping_threshold: storeDraft.free_shipping_threshold !== '' ? Number(storeDraft.free_shipping_threshold) : null,
        return_window_days: Number(storeDraft.return_window_days || 7),
        stock_deduction_stage: storeDraft.stock_deduction_stage,
        invoice_prefix: storeDraft.invoice_prefix
      });
      setNotice('Store configuration saved.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const gst = analytics?.gstSummary || {};

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sarvya-page-title">{store?.store_name || 'Store'} — Commercial Operations</h1>
          <p className="sarvya-page-subtitle">Promotions, RMA Returns &amp; Refunds, Expenses, GST Tax Register, and Storefront Policy Settings.</p>
        </div>
        <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={loadAll}><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2', color: '#991B1B', fontSize: '13px' }}>{error}</div>}
      {notice && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5', color: '#065F46', fontSize: '13px' }}>{notice}</div>}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { id: 'promotions', label: 'Coupons & Promos', icon: Tag },
          { id: 'returns', label: 'Returns & Refunds', icon: RotateCcw },
          { id: 'finance', label: 'Expenses & GST Register', icon: Receipt },
          { id: 'settings', label: 'Store Settings', icon: Settings }
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} type="button" className={`sarvya-btn ${section === t.id ? 'sarvya-btn-primary' : 'sarvya-btn-secondary'}`} onClick={() => setSection(t.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Icon size={14} /> {t.label}
            </button>
          );
        })}
      </div>

      {section === 'promotions' && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', alignItems: 'start' }}>
          <div className="sarvya-card" style={{ padding: '16px' }}>
            {promos.map((p) => (
              <div key={p.id} style={{ padding: '10px 0', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  <strong style={{ fontFamily: 'monospace' }}>{p.code || 'AUTO'}</strong> — {p.title}
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {p.discount_type} ({p.discount_value}) · Min Cart ₹{p.min_cart_amount} · Redeemed: {p.used_count}
                  </div>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, color: p.is_active ? '#059669' : '#DC2626' }}>{p.is_active ? 'ACTIVE' : 'INACTIVE'}</span>
              </div>
            ))}
          </div>
          <form onSubmit={handleCreatePromo} className="sarvya-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0 }}>New Coupon / Promotion</h4>
            <input className="sarvya-input" required placeholder="Code (e.g. SAVE15)" value={promoForm.code} onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })} />
            <input className="sarvya-input" required placeholder="Title *" value={promoForm.title} onChange={(e) => setPromoForm({ ...promoForm, title: e.target.value })} />
            <select className="sarvya-select" value={promoForm.discount_type} onChange={(e) => setPromoForm({ ...promoForm, discount_type: e.target.value })}>
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED_AMOUNT">Fixed Flat ₹</option>
              <option value="FREE_SHIPPING">Free Shipping</option>
            </select>
            <input className="sarvya-input" type="number" step="0.01" placeholder="Discount Value" value={promoForm.discount_value} onChange={(e) => setPromoForm({ ...promoForm, discount_value: e.target.value })} />
            <input className="sarvya-input" type="number" step="0.01" placeholder="Min Cart Value ₹" value={promoForm.min_cart_amount} onChange={(e) => setPromoForm({ ...promoForm, min_cart_amount: e.target.value })} />
            <input className="sarvya-input" type="number" step="0.01" placeholder="Max Cap ₹" value={promoForm.max_discount_cap} onChange={(e) => setPromoForm({ ...promoForm, max_discount_cap: e.target.value })} />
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
            <select className="sarvya-select" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
              <option value="MARKETING_ADS">Marketing &amp; Ads</option>
              <option value="PACKAGING">Packaging Supplies</option>
              <option value="SHIPPING_NON_RECOVERED">Shipping / Courier Bill</option>
              <option value="RENT">Warehouse / Office Rent</option>
              <option value="SALARIES">Salaries &amp; Wages</option>
              <option value="OTHER">Other Expense</option>
            </select>
            <input className="sarvya-input" required placeholder="Expense Description *" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} />
            <input className="sarvya-input" type="number" step="0.01" required placeholder="Amount ₹ *" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} />
            <input className="sarvya-input" type="number" step="0.01" placeholder="GST Input Credit ₹" value={expForm.gst_input_amount} onChange={(e) => setExpForm({ ...expForm, gst_input_amount: e.target.value })} />
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Save Expense</button>
          </form>
        </div>
      )}

      {section === 'settings' && storeDraft && (
        <form onSubmit={handleSaveStore} className="sarvya-card" style={{ padding: '20px', maxWidth: '680px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Store Name</label><input className="sarvya-input" value={storeDraft.store_name || ''} onChange={(e) => setStoreDraft({ ...storeDraft, store_name: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Legal Name</label><input className="sarvya-input" value={storeDraft.legal_name || ''} onChange={(e) => setStoreDraft({ ...storeDraft, legal_name: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>GSTIN</label><input className="sarvya-input" value={storeDraft.gstin || ''} onChange={(e) => setStoreDraft({ ...storeDraft, gstin: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Seller State Code</label><input className="sarvya-input" value={storeDraft.state_code || 'MH'} onChange={(e) => setStoreDraft({ ...storeDraft, state_code: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Flat Shipping Fee ₹</label><input className="sarvya-input" type="number" value={storeDraft.flat_shipping_fee ?? 0} onChange={(e) => setStoreDraft({ ...storeDraft, flat_shipping_fee: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>Free Shipping Above ₹</label><input className="sarvya-input" type="number" value={storeDraft.free_shipping_threshold ?? ''} onChange={(e) => setStoreDraft({ ...storeDraft, free_shipping_threshold: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={{ fontSize: '12px', fontWeight: 600 }}>COD Fee ₹</label><input className="sarvya-input" type="number" value={storeDraft.cod_fee ?? 0} onChange={(e) => setStoreDraft({ ...storeDraft, cod_fee: e.target.value })} style={{ width: '100%' }} /></div>
          <div>
            <label style={{ fontSize: '12px', fontWeight: 600 }}>Stock Deduction Stage</label>
            <select className="sarvya-select" value={storeDraft.stock_deduction_stage || 'CONFIRMED'} onChange={(e) => setStoreDraft({ ...storeDraft, stock_deduction_stage: e.target.value })} style={{ width: '100%' }}>
              <option value="CONFIRMED">On Order Confirmed / Paid</option>
              <option value="PACKED">On Packed</option>
              <option value="SHIPPED">On Shipped</option>
            </select>
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
              <input type="checkbox" checked={Boolean(storeDraft.allow_cod)} onChange={(e) => setStoreDraft({ ...storeDraft, allow_cod: e.target.checked })} />
              Allow Cash on Delivery (COD)
            </label>
            <button type="submit" className="sarvya-btn sarvya-btn-primary">Save Store Settings</button>
          </div>
        </form>
      )}
    </div>
  );
}
