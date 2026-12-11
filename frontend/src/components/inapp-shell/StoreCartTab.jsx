import React, { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Trash2,
  Minus,
  Plus,
  Truck,
  Tag,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight
} from 'lucide-react';
import { formatMoney } from './domainConfig';

export default function StoreCartTab({
  slug = '',
  isPreview = false,
  sessionToken = null,
  experience = {},
  storeConfig = null,
  stateData = {},
  attribution = null,
  selectedItems = [],
  onChangeItemQty,
  onGoToCatalog,
  onOrderCompleted
}) {
  const primaryColor = experience.theme?.primaryColor || storeConfig?.brandColor || '#0F766E';
  const currency = storeConfig?.currency || 'INR';

  const [customerName, setCustomerName] = useState(stateData?.customerName || stateData?.full_name || stateData?.name || '');
  const [customerPhone, setCustomerPhone] = useState(stateData?.customerPhone || stateData?.whatsapp_phone || stateData?.phone || '');
  const [customerEmail, setCustomerEmail] = useState(stateData?.email || '');
  const [deliveryType, setDeliveryType] = useState('SHIPPING');
  const [paymentMethod, setPaymentMethod] = useState('ONLINE');
  const [shippingAddr, setShippingAddr] = useState({
    line1: stateData?.address || '',
    city: stateData?.city || '',
    stateCode: storeConfig?.stateCode || 'MH',
    pincode: stateData?.pincode || ''
  });
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [couponNotice, setCouponNotice] = useState('');
  const [notes, setNotes] = useState('');

  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const allowCod = storeConfig ? storeConfig.allowCod !== false : true;
  const allowPickup = storeConfig ? storeConfig.allowStorePickup !== false : true;
  const freeShipThreshold = storeConfig?.freeShippingThreshold !== null && storeConfig?.freeShippingThreshold !== undefined
    ? Number(storeConfig.freeShippingThreshold)
    : null;
  const flatShippingFee = Number(storeConfig?.flatShippingFee || 0);
  const codFeeCfg = Number(storeConfig?.codFee || 0);

  const fetchLiveStoreQuote = async (couponOverride = appliedCoupon) => {
    if (selectedItems.length === 0) {
      setQuote(null);
      return;
    }

    const itemsReq = selectedItems.map((entry) => ({
      catalogItemId: entry.offering.id,
      itemId: entry.offering.id,
      variantId: entry.offering.variantId || undefined,
      quantity: Math.max(1, Number(entry.quantity || 1))
    }));

    if (isPreview) {
      const preTax = selectedItems.reduce((sum, entry) => sum + Number(entry.offering.price ?? entry.offering.basePrice ?? 0) * entry.quantity, 0);
      const gst = selectedItems.reduce((sum, entry) => {
        const lineSub = Number(entry.offering.price ?? entry.offering.basePrice ?? 0) * entry.quantity;
        const pct = Number(entry.offering.gstPercent ?? entry.offering.taxRate ?? 0);
        return sum + Math.round(((lineSub * pct) / 100) * 100) / 100;
      }, 0);
      const ship = deliveryType === 'STORE_PICKUP' ? 0 : (freeShipThreshold !== null && (preTax + gst) >= freeShipThreshold ? 0 : flatShippingFee);
      const cod = paymentMethod === 'COD' ? codFeeCfg : 0;
      setQuote({
        rawPreTaxSubtotal: preTax,
        discountTotal: 0,
        taxableSubtotal: preTax,
        taxTotal: gst,
        shippingFee: ship,
        codFee: cod,
        grandTotal: preTax + gst + ship + cod,
        currency
      });
      return;
    }

    setQuoting(true);
    try {
      const res = await fetch(`/api/v1/public/x/${slug}/validate-coupon`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: itemsReq,
          couponCode: couponOverride || null,
          deliveryType,
          paymentMethod,
          buyerStateCode: shippingAddr.stateCode || storeConfig?.stateCode || 'MH',
          shippingPincode: shippingAddr.pincode || null,
          customerPhone
        })
      });
      const json = await res.json();
      if (json.quote) {
        setQuote(json.quote);
      }
      if (!json.success && couponOverride && json.message) {
        setCouponNotice('');
        setError(json.message);
      } else if (json.quote?.appliedPromo) {
        setCouponNotice(`Applied ${json.quote.appliedPromo.code}: saved ${formatMoney(json.quote.discountTotal, currency)}`);
      }
    } catch (_) {
      // keep previous quote fallback
    } finally {
      setQuoting(false);
    }
  };

  useEffect(() => {
    fetchLiveStoreQuote(appliedCoupon);
  }, [
    slug,
    isPreview,
    deliveryType,
    paymentMethod,
    shippingAddr.stateCode,
    appliedCoupon,
    JSON.stringify(selectedItems.map((e) => [e.offering.id, e.offering.variantId || null, e.quantity]))
  ]);

  if (selectedItems.length === 0) {
    return (
      <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '32px 18px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
        <div style={{ width: '54px', height: '54px', borderRadius: '50%', background: `${primaryColor}14`, color: primaryColor, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <ShoppingBag size={24} />
        </div>
        <div>
          <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>Your shopping cart is empty</h3>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748B' }}>Browse products and add items to review GST, shipping &amp; coupons here.</p>
        </div>
        <button
          type="button"
          onClick={onGoToCatalog}
          style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: primaryColor, color: '#FFFFFF', fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <span>Browse Products</span>
          <ArrowRight size={14} />
        </button>
      </div>
    );
  }

  const subtotal = Number(quote?.rawPreTaxSubtotal ?? selectedItems.reduce((s, e) => s + Number(e.offering.price ?? e.offering.basePrice ?? 0) * e.quantity, 0));
  const discountTotal = Number(quote?.discountTotal || 0);
  const taxTotal = Number(quote?.taxTotal ?? quote?.totalGst ?? 0);
  const shippingFee = Number(quote?.shippingFee || 0);
  const codFee = Number(quote?.codFee || 0);
  const grandTotal = Number(quote?.grandTotal ?? (subtotal - discountTotal + taxTotal + shippingFee + codFee));
  const amountForFreeShipping = freeShipThreshold !== null ? Math.max(0, freeShipThreshold - (subtotal - discountTotal + taxTotal)) : null;

  const handleApplyCoupon = async () => {
    setError('');
    setCouponNotice('');
    const code = couponCode.trim().toUpperCase();
    setAppliedCoupon(code);
    await fetchLiveStoreQuote(code);
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setError('');
    if (customerName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10+ digit WhatsApp mobile number.');
      return;
    }
    if (deliveryType === 'SHIPPING') {
      if (shippingAddr.line1.trim().length < 4) {
        setError('Please enter your street / house address.');
        return;
      }
      if (shippingAddr.city.trim().length < 2) {
        setError('Please enter your delivery city.');
        return;
      }
      if (!/^\d{6}$/.test(shippingAddr.pincode.trim())) {
        setError('Please enter a valid 6-digit delivery pincode.');
        return;
      }
    }

    if (isPreview) {
      onOrderCompleted?.({
        referenceCode: `ORD-PREVIEW-${Date.now().toString().slice(-4)}`,
        receiptUrl: null,
        sessionToken
      });
      return;
    }

    let storedAttr = {};
    try { storedAttr = JSON.parse(sessionStorage.getItem(`survya_utm_${slug}`) || '{}') || {}; } catch (_) {}
    const effectiveAttr = { ...storedAttr, ...(attribution && typeof attribution === 'object' ? attribution : {}) };

    setSubmitting(true);
    try {
      const itemsReq = selectedItems.map((entry) => ({
        catalogItemId: entry.offering.id,
        variantId: entry.offering.variantId || undefined,
        quantity: entry.quantity
      }));
      const res = await fetch(`/api/v1/public/x/${slug}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim() || undefined,
          items: itemsReq,
          couponCode: appliedCoupon || undefined,
          deliveryType,
          paymentMethod,
          shippingAddress: deliveryType === 'SHIPPING' ? {
            line1: shippingAddr.line1.trim(),
            city: shippingAddr.city.trim(),
            stateCode: shippingAddr.stateCode.trim().toUpperCase() || 'MH',
            pincode: shippingAddr.pincode.trim()
          } : {},
          attribution: Object.keys(effectiveAttr).length > 0 ? effectiveAttr : undefined,
          notes: notes.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Could not place store order.');
        return;
      }
      const refCode = data.data?.order?.reference_code || 'CONFIRMED';
      onOrderCompleted?.({
        referenceCode: refCode,
        receiptUrl: `/api/v1/public/x/${slug}/orders/${refCode}/invoice`,
        sessionToken
      });
    } catch (err) {
      setError(err?.message || 'Network error placing order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handlePlaceOrder} style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '20px' }}>
      {/* Free Shipping Banner */}
      {freeShipThreshold !== null && deliveryType === 'SHIPPING' && (
        <div style={{
          padding: '9px 12px',
          borderRadius: '12px',
          background: amountForFreeShipping === 0 ? '#DCFCE7' : '#EFF6FF',
          border: `1px solid ${amountForFreeShipping === 0 ? '#86EFAC' : '#BFDBFE'}`,
          color: amountForFreeShipping === 0 ? '#166534' : '#1E40AF',
          fontSize: '12px',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <Truck size={15} style={{ flexShrink: 0 }} />
          <span>
            {amountForFreeShipping === 0
              ? 'Free shipping unlocked on this order!'
              : `Add ${formatMoney(amountForFreeShipping, currency)} more for free delivery (above ${formatMoney(freeShipThreshold, currency)})`}
          </span>
        </div>
      )}

      {/* Cart Line Items */}
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
          Cart Items ({selectedItems.reduce((s, e) => s + e.quantity, 0)})
        </div>
        {selectedItems.map((entry) => {
          const item = entry.offering;
          const unitPrice = Number(item.price ?? item.basePrice ?? 0);
          const thumb = item.primaryImageUrl || item.images?.[0]?.url || item.images?.[0] || '';
          const taxPct = Number(item.gstPercent ?? item.taxRate ?? 0);
          return (
            <div key={`${item.id}-${item.variantId || 'base'}`} style={{ display: 'flex', gap: '10px', alignItems: 'center', paddingTop: '8px', borderTop: '1px solid #F1F5F9' }}>
              {thumb && (
                <img src={thumb} alt={item.title || item.name} style={{ width: '50px', height: '50px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0, background: '#F1F5F9' }} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.title || item.name}
                </div>
                {item.variantTitle && (
                  <div style={{ fontSize: '11px', color: '#64748B' }}>{item.variantTitle}</div>
                )}
                <div style={{ fontSize: '12px', color: primaryColor, fontWeight: 700 }}>
                  {formatMoney(unitPrice, currency)} {taxPct > 0 ? <span style={{ color: '#94A3B8', fontWeight: 500 }}>+{taxPct}% GST</span> : null}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => onChangeItemQty?.(item, entry.quantity - 1)}
                    style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <Minus size={12} />
                  </button>
                  <span style={{ fontSize: '12.5px', fontWeight: 800, minWidth: '18px', textAlign: 'center' }}>{entry.quantity}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => onChangeItemQty?.(item, entry.quantity + 1)}
                    style={{ width: '24px', height: '24px', borderRadius: '6px', border: 'none', background: primaryColor, color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <Plus size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove item"
                    onClick={() => onChangeItemQty?.(item, 0)}
                    style={{ width: '24px', height: '24px', borderRadius: '6px', border: 'none', background: '#FEF2F2', color: '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#0F172A' }}>
                  {formatMoney(unitPrice * entry.quantity, currency)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Coupon Section */}
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <label style={{ fontSize: '12px', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <Tag size={13} color={primaryColor} /> Have a Promo / Coupon Code?
        </label>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            placeholder="Enter code (e.g. WELCOME10)"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
            style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px' }}
          />
          <button
            type="button"
            onClick={handleApplyCoupon}
            style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: primaryColor, color: '#FFFFFF', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            Apply
          </button>
        </div>
        {couponNotice && <div style={{ fontSize: '11.5px', color: '#15803D', fontWeight: 700 }}>{couponNotice}</div>}
      </div>

      {/* Delivery & Payment Options */}
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {allowPickup && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button type="button" onClick={() => setDeliveryType('SHIPPING')} style={{ padding: '8px', borderRadius: '8px', border: deliveryType === 'SHIPPING' ? `2px solid ${primaryColor}` : '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Home Delivery</button>
            <button type="button" onClick={() => setDeliveryType('STORE_PICKUP')} style={{ padding: '8px', borderRadius: '8px', border: deliveryType === 'STORE_PICKUP' ? `2px solid ${primaryColor}` : '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Store Pickup</button>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: allowCod ? '1fr 1fr' : '1fr', gap: '8px' }}>
          <button type="button" onClick={() => setPaymentMethod('ONLINE')} style={{ padding: '8px', borderRadius: '8px', border: paymentMethod === 'ONLINE' ? `2px solid ${primaryColor}` : '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Prepaid / UPI</button>
          {allowCod && (
            <button type="button" onClick={() => setPaymentMethod('COD')} style={{ padding: '8px', borderRadius: '8px', border: paymentMethod === 'COD' ? `2px solid ${primaryColor}` : '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>
              Cash on Delivery {codFeeCfg > 0 ? `(+₹${codFeeCfg})` : ''}
            </button>
          )}
        </div>
      </div>

      {/* Price Breakdown */}
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
          <span>Subtotal</span>
          <strong>{formatMoney(subtotal, currency)}</strong>
        </div>
        {discountTotal > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803D', fontWeight: 700 }}>
            <span>Coupon Discount</span>
            <strong>-{formatMoney(discountTotal, currency)}</strong>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
          <span>GST ({quote?.taxSplitType || 'Tax'})</span>
          <strong>+{formatMoney(taxTotal, currency)}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
          <span>Shipping</span>
          <strong>{shippingFee === 0 ? <span style={{ color: '#15803D' }}>FREE</span> : `+${formatMoney(shippingFee, currency)}`}</strong>
        </div>
        {codFee > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
            <span>COD Fee</span>
            <strong>+{formatMoney(codFee, currency)}</strong>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', paddingTop: '8px', borderTop: '1px solid #CBD5E1', fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>
          <span>Order Total</span>
          <span style={{ color: primaryColor }}>{quoting ? 'Updating...' : formatMoney(grandTotal, currency)}</span>
        </div>
      </div>

      {/* Customer & Delivery Address */}
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>Customer &amp; Delivery Details</div>
        <div>
          <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>Full Name *</label>
          <input type="text" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Your full name" style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>WhatsApp Phone *</label>
            <input type="tel" required value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="9198XXXXXXXX" style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>Email (optional)</label>
            <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="For GST invoice" style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
          </div>
        </div>
        {deliveryType === 'SHIPPING' && (
          <>
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>Street / House Address *</label>
              <input type="text" required value={shippingAddr.line1} onChange={(e) => setShippingAddr({ ...shippingAddr, line1: e.target.value })} placeholder="Flat / Building / Street" style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 68px 96px', gap: '6px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>City *</label>
                <input type="text" required value={shippingAddr.city} onChange={(e) => setShippingAddr({ ...shippingAddr, city: e.target.value })} placeholder="City" style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>State</label>
                <input type="text" value={shippingAddr.stateCode} onChange={(e) => setShippingAddr({ ...shippingAddr, stateCode: e.target.value.toUpperCase() })} placeholder="MH" style={{ width: '100%', padding: '9px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>PIN Code *</label>
                <input type="text" required maxLength={6} value={shippingAddr.pincode} onChange={(e) => setShippingAddr({ ...shippingAddr, pincode: e.target.value.replace(/[^\d]/g, '').slice(0, 6) })} placeholder="6 digits" style={{ width: '100%', padding: '9px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', boxSizing: 'border-box' }} />
              </div>
            </div>
          </>
        )}
        <div>
          <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>Order Notes (optional)</label>
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery instructions..." style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', boxSizing: 'border-box' }} />
        </div>
      </div>

      {error && (
        <div style={{ padding: '9px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#64748B' }}>
        <ShieldCheck size={14} color="#16A34A" />
        <span>Instant order confirmation &amp; GST invoice synced to WhatsApp.</span>
      </div>

      <button
        type="submit"
        disabled={submitting}
        style={{
          width: '100%',
          padding: '13px 16px',
          borderRadius: '12px',
          border: 'none',
          background: primaryColor,
          color: '#FFFFFF',
          fontSize: '14.5px',
          fontWeight: 800,
          cursor: submitting ? 'wait' : 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px'
        }}
      >
        {submitting ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
        <span>{submitting ? 'Placing Order...' : `Place Order · ${formatMoney(grandTotal, currency)}`}</span>
      </button>
    </form>
  );
}
