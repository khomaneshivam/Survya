import React, { useState } from 'react';
import DynamicFormScreen from '../inapp-runtime/DynamicFormScreen';
import CatalogExplorerScreen from '../inapp-runtime/CatalogExplorerScreen';
import ItemDetailScreen from '../inapp-runtime/ItemDetailScreen';
import CallConnectScreen from '../inapp-runtime/CallConnectScreen';
import LiveChatScreen from '../inapp-runtime/LiveChatScreen';
import { normalizeBookingState } from './normalizeBookingState';
import { SuccessReceipt } from './SuccessReceipt';
import {
  CheckCircle2,
  Calendar,
  Clock,
  CreditCard,
  Headphones,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  AlertTriangle,
  FileText,
  ArrowRight
} from 'lucide-react';

function SafeImg({ src, alt, style }) {
  if (!src || /^javascript:/i.test(String(src).trim())) return null;
  return <img src={src} alt={alt || ''} style={style} loading="lazy" />;
}

export function renderConversationalStep({
  screen,
  fields = [],
  experience = {},
  stateData = {},
  catalogItems = [],
  catalogMeta = {},
  sessionToken = null,
  slug = '',
  submitting = false,
  submitError = null,
  submissionResult = null,
  channelOwner = 'SURVYA',
  serverFieldErrors = {},
  onSelectItem,
  onAction,
  onSwitchChannel,
  onReset
}) {
  if (!screen) return null;
  const primaryColor = experience.theme?.primaryColor || '#2F5219';
  const cfg = screen.config || {};
  const componentType = cfg.componentType || cfg.component_type || screen.component?.componentType || '';
  const screenType = String(screen.screenType || '').toUpperCase();
  const resolvedHeroImage =
    cfg.heroImage ||
    cfg.heroImageUrl ||
    cfg.imageUrl ||
    (screenType === 'HERO_WELCOME' ? experience?.theme?.coverImageUrl : '');

  // Reuse specialized interactive panels seamlessly inside chat bubbles
  if (screenType === 'CATALOG_EXPLORER' || componentType === 'catalogue_carousel' || componentType === 'catalogue_card') {
    if (catalogItems.length > 0 || screenType === 'CATALOG_EXPLORER') {
      return (
        <div className="chat-card-embed">
          <CatalogExplorerScreen
            screen={screen}
            experience={experience}
            catalogItems={catalogItems}
            catalogMeta={catalogMeta}
            sessionToken={sessionToken}
            slug={slug}
            stateData={stateData}
            onSelectItem={onSelectItem}
            onAction={onAction}
          />
        </div>
      );
    }
  }

  if (screenType === 'ITEM_DETAIL' || componentType === 'product_details' || componentType === 'service_details') {
    const item = stateData.selectedItem || catalogItems[0] || {};
    return (
      <div className="chat-card-embed">
        <ItemDetailScreen item={item} experience={experience} onAction={onAction} />
      </div>
    );
  }

  if (screenType === 'CALL_CONNECT') {
    return (
      <div className="chat-card-embed">
        <CallConnectScreen
          screen={screen}
          experience={experience}
          sessionToken={sessionToken}
          slug={slug}
          onAction={onAction}
        />
      </div>
    );
  }

  if (screenType === 'LIVE_CHAT' || componentType === 'human_assistance') {
    if (screenType === 'LIVE_CHAT') {
      return (
        <div className="chat-card-embed">
          <LiveChatScreen
            screen={screen}
            experience={experience}
            sessionToken={sessionToken}
            slug={slug}
            onAction={onAction}
          />
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '13.5px', color: '#0f172a' }}>
          <Headphones size={16} color={primaryColor} />
          <span>{screen.title || 'Need a human specialist?'}</span>
        </div>
        <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>
          {screen.subtitle || 'Our team is ready to assist you right inside this conversation or on WhatsApp.'}
        </p>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onSwitchChannel && onSwitchChannel('HUMAN')}
            style={btnPrimaryStyle(primaryColor)}
          >
            Connect to Specialist
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onAction('NEXT')}
            style={btnSecondaryStyle()}
          >
            Continue Automated Chat
          </button>
        </div>
      </div>
    );
  }

  // Dynamic Form or Requirement Collection
  if ((screenType === 'DYNAMIC_FORM' || screenType === 'FORM' || componentType === 'requirement_collection' || componentType === 'dynamic_form') && fields.length > 0) {
    const scopedInitialValues = {};
    const inferredPhone =
      stateData?.whatsapp_phone || stateData?.phone || stateData?.visitor_phone || stateData?.mobile || stateData?.contact_phone || stateData?.guest_phone || '';
    const inferredName =
      stateData?.full_name || stateData?.guest_name || stateData?.name || stateData?.visitor_name || stateData?.contact_name || '';
    const inferredEmail =
      stateData?.email || stateData?.contact_email || stateData?.visitor_email || stateData?.guest_email || '';

    fields.forEach((f) => {
      if (!f?.fieldKey) return;
      if (stateData && stateData[f.fieldKey] !== undefined && stateData[f.fieldKey] !== null && String(stateData[f.fieldKey]).trim() !== '') {
        scopedInitialValues[f.fieldKey] = stateData[f.fieldKey];
        return;
      }
      const fk = String(f.fieldKey).toLowerCase();
      const crmMap = String(f.crmFieldMapping || f.crm_field_mapping || '').toLowerCase();
      const inType = String(f.inputType || '').toUpperCase();
      if (inferredPhone && (/phone|whatsapp|mobile/.test(fk) || /phone|whatsapp|mobile/.test(crmMap) || inType === 'PHONE')) {
        scopedInitialValues[f.fieldKey] = inferredPhone;
      } else if (inferredName && (/name/.test(fk) || /name/.test(crmMap))) {
        scopedInitialValues[f.fieldKey] = inferredName;
      } else if (inferredEmail && (/email/.test(fk) || /email/.test(crmMap) || inType === 'EMAIL')) {
        scopedInitialValues[f.fieldKey] = inferredEmail;
      }
    });
    return (
      <div className="chat-card-embed">
        <DynamicFormScreen
          key={screen.screenKey || screen.id || 'dynamic-form'}
          screen={screen}
          fields={fields}
          initialValues={scopedInitialValues}
          serverFieldErrors={serverFieldErrors}
          experience={experience}
          submitting={submitting}
          onSubmit={(formValues) => onAction('NEXT', { formValues })}
        />
      </div>
    );
  }

  // Dedicated Component Registry Widgets
  switch (componentType) {
    case 'single_select': {
      const trustBadges = (Array.isArray(experience?.theme?.trustBadges) ? experience.theme.trustBadges : [])
        .map((b) => String(b || '').trim())
        .filter(Boolean)
        .slice(0, 4);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {resolvedHeroImage && (
            <SafeImg
              src={resolvedHeroImage}
              alt={screen.title || experience?.name || 'Welcome'}
              style={{ width: '100%', maxHeight: '180px', objectFit: 'cover', borderRadius: '10px' }}
            />
          )}
          {trustBadges.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {trustBadges.map((chip, idx) => (
                <span
                  key={idx}
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    backgroundColor: `${primaryColor}12`,
                    color: primaryColor,
                    border: `1px solid ${primaryColor}30`
                  }}
                >
                  ✓ {chip}
                </span>
              ))}
            </div>
          )}
          {(screen.title || cfg.welcomeMessage || cfg.prompt) && (
            <div style={{ fontWeight: 700, fontSize: '14.5px', color: '#0f172a' }}>
              {screen.title || cfg.welcomeMessage || cfg.prompt}
            </div>
          )}
          {screen.subtitle && (
            <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>{screen.subtitle}</p>
          )}
          {cfg.welcomeMessage && screen.title && cfg.welcomeMessage !== screen.title && (
            <p style={{ margin: 0, fontSize: '13px', color: '#334155', lineHeight: 1.5 }}>{cfg.welcomeMessage}</p>
          )}
          <SingleSelectWidget
            options={cfg.options || []}
            outputKey={cfg.outputKey || 'selected_option'}
            primaryColor={primaryColor}
            submitting={submitting}
            onSubmit={(val) => onAction('NEXT', { formValues: { [cfg.outputKey || 'selected_option']: val } })}
          />
        </div>
      );
    }

    case 'multi_select':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {resolvedHeroImage && (
            <SafeImg
              src={resolvedHeroImage}
              alt={screen.title}
              style={{ width: '100%', maxHeight: '180px', objectFit: 'cover', borderRadius: '10px' }}
            />
          )}
          {screen.title && <div style={{ fontWeight: 700, fontSize: '14.5px', color: '#0f172a' }}>{screen.title}</div>}
          {screen.subtitle && <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>{screen.subtitle}</p>}
          <MultiSelectWidget
            options={cfg.options || []}
            outputKey={cfg.outputKey || 'selected_options'}
            primaryColor={primaryColor}
            submitting={submitting}
            onSubmit={(vals) => onAction('NEXT', { formValues: { [cfg.outputKey || 'selected_options']: vals } })}
          />
        </div>
      );

    case 'date_picker':
      return (
        <DatePickerWidget
          primaryColor={primaryColor}
          submitting={submitting}
          initialDate={stateData.selected_date || ''}
          error={serverFieldErrors.selected_date}
          onSubmit={(date) => onAction('NEXT', { formValues: { selected_date: date } })}
        />
      );

    case 'date_range_picker':
      return (
        <DateRangeWidget
          primaryColor={primaryColor}
          submitting={submitting}
          initialStart={stateData.check_in || ''}
          initialEnd={stateData.check_out || ''}
          error={serverFieldErrors.date_range}
          onSubmit={(checkIn, checkOut) => onAction('NEXT', { formValues: { check_in: checkIn, check_out: checkOut } })}
        />
      );

    case 'time_slot_selector':
      return (
        <SingleSelectWidget
          icon={<Clock size={14} />}
          options={cfg.slots || ['10:00 AM', '12:00 PM', '03:00 PM', '05:30 PM']}
          outputKey="selected_slot"
          primaryColor={primaryColor}
          submitting={submitting}
          onSubmit={(slot) => onAction('NEXT', { formValues: { selected_slot: slot } })}
        />
      );

    case 'quantity_selector':
      return (
        <QuantityWidget
          primaryColor={primaryColor}
          submitting={submitting}
          min={cfg.min || 1}
          max={cfg.max || 50}
          initialValue={stateData.quantity || cfg.min || 1}
          onSubmit={(quantity) => onAction('NEXT', { formValues: { quantity } })}
        />
      );

    case 'number_input':
    case 'text_input':
    case 'email_input':
    case 'phone_input': {
      const inputKind = componentType === 'email_input'
        ? 'email'
        : componentType === 'phone_input'
          ? 'tel'
          : componentType === 'number_input'
            ? 'number'
            : 'text';
      const fieldKey = cfg.outputKey
        || (componentType === 'email_input' ? 'email' : componentType === 'phone_input' ? 'phone' : componentType === 'number_input' ? 'number_value' : 'text_value');
      return (
        <QuickInputWidget
          inputType={inputKind}
          fieldKey={fieldKey}
          placeholder={cfg.placeholder || `Enter ${screen.title || 'value'}...`}
          initialValue={stateData[fieldKey] || ''}
          error={serverFieldErrors[fieldKey]}
          primaryColor={primaryColor}
          submitting={submitting}
          onSubmit={(val) => onAction('NEXT', { formValues: { [fieldKey]: val } })}
        />
      );
    }

    case 'address_collection':
      return (
        <AddressCollectionWidget
          initialCustomerName={stateData.customerName || stateData.customer_name || stateData.name || ''}
          initialPhone={stateData.customerPhone || stateData.phone || ''}
          initialAddress={stateData.address || ''}
          initialCity={stateData.city || ''}
          initialPincode={stateData.pincode || ''}
          serverErrors={serverFieldErrors}
          primaryColor={primaryColor}
          submitting={submitting}
          onSubmit={(vals) => onAction('NEXT', { formValues: vals })}
        />
      );

    case 'price_breakdown':
    case 'cart_summary':
    case 'booking_summary':
    case 'quotation_preview':
      return (
        <SummaryCardWidget
          componentType={componentType}
          screen={screen}
          catalogItems={catalogItems}
          stateData={stateData}
          primaryColor={primaryColor}
          submitting={submitting}
          submitError={submitError}
          onConfirm={() => onAction('NEXT', {
            formValues: {
              summary_confirmed: true
            }
          })}
        />
      );

    case 'terms_acceptance':
      return (
        <TermsWidget
          termsText={cfg.termsText || screen.subtitle || 'I agree to the business terms, pricing, and cancellation policy.'}
          error={serverFieldErrors.terms_accepted}
          primaryColor={primaryColor}
          submitting={submitting}
          onSubmit={() => onAction('NEXT', { formValues: { terms_accepted: true } })}
        />
      );

    case 'payment_action':
    case 'confirmation':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>
            {componentType === 'payment_action' ? <CreditCard size={16} color={primaryColor} /> : <CheckCircle2 size={16} color={primaryColor} />}
            <span>{screen.title || 'Confirm Request'}</span>
          </div>
          {screen.subtitle && <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>{screen.subtitle}</p>}
          <button
            type="button"
            disabled={submitting}
            onClick={() => onAction('COMPLETE', { formValues: { confirmed: true, checkout_complete: true } })}
            style={btnPrimaryStyle(primaryColor)}
          >
            {cfg.ctaLabel || (componentType === 'payment_action' ? 'Confirm & Proceed' : 'Confirm Now')}
          </button>
        </div>
      );

    case 'success_receipt':
      return (
        <SuccessReceipt
          screen={screen}
          sessionData={stateData}
          selectedItem={stateData?.selectedItem}
          submissionResult={submissionResult}
          channelOwner={channelOwner}
          onReset={onReset}
          onSwitchChannel={onSwitchChannel}
        />
      );

    case 'error_recovery':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', color: '#991b1b' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <AlertTriangle size={16} />
            <span>{screen.title || 'Unable to complete step'}</span>
          </div>
          <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>{screen.subtitle || 'Let us get you back on track.'}</p>
          {onReset && (
            <button type="button" onClick={onReset} style={btnSecondaryStyle()}>
              Retry Step
            </button>
          )}
        </div>
      );

    default: {
      // Welcome / Media Card / Generic Informational Chat Bubble with quick actions
      const defaultTrustBadges = (Array.isArray(experience?.theme?.trustBadges) ? experience.theme.trustBadges : [])
        .map((b) => String(b || '').trim())
        .filter(Boolean)
        .slice(0, 4);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {resolvedHeroImage && <SafeImg src={resolvedHeroImage} alt={screen.title} style={{ width: '100%', maxHeight: '180px', objectFit: 'cover', borderRadius: '10px' }} />}
          {defaultTrustBadges.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {defaultTrustBadges.map((chip, idx) => (
                <span
                  key={idx}
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    backgroundColor: `${primaryColor}12`,
                    color: primaryColor,
                    border: `1px solid ${primaryColor}30`
                  }}
                >
                  ✓ {chip}
                </span>
              ))}
            </div>
          )}
          <div style={{ fontWeight: 700, fontSize: '14.5px', color: '#0f172a' }}>{screen.title}</div>
          {screen.subtitle && <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>{screen.subtitle}</p>}
          <button
            type="button"
            disabled={submitting}
            onClick={() => onAction('NEXT')}
            style={btnPrimaryStyle(primaryColor)}
          >
            <span>{cfg.ctaButtonText || cfg.ctaText || cfg.ctaLabel || 'Continue'}</span>
            <ArrowRight size={14} />
          </button>
        </div>
      );
    }
  }
}

function SingleSelectWidget({ options = [], icon = null, primaryColor, submitting, onSubmit }) {
  const normalized = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
      {normalized.map((opt) => (
        <button
          key={opt.value}
          type="button"
          disabled={submitting}
          onClick={() => onSubmit(opt.value)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '999px',
            border: `1px solid ${primaryColor}40`,
            backgroundColor: '#FFFFFF',
            color: primaryColor,
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          {icon}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}

function MultiSelectWidget({ options = [], primaryColor, submitting, onSubmit }) {
  const [selected, setSelected] = useState([]);
  const normalized = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const toggle = (val) => {
    setSelected((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {normalized.map((opt) => {
          const active = selected.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggle(opt.value)}
              style={{
                padding: '7px 12px',
                borderRadius: '999px',
                border: `1px solid ${active ? primaryColor : '#CBD5E1'}`,
                backgroundColor: active ? primaryColor : '#FFFFFF',
                color: active ? '#FFFFFF' : '#334155',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        disabled={submitting || selected.length === 0}
        onClick={() => onSubmit(selected)}
        style={btnPrimaryStyle(primaryColor)}
      >
        Confirm Selection ({selected.length})
      </button>
    </div>
  );
}

function getLocalTodayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function DatePickerWidget({ initialDate, error, primaryColor, submitting, onSubmit }) {
  const todayStr = getLocalTodayYmd();
  const safeInit = initialDate && initialDate >= todayStr ? initialDate : '';
  const [date, setDate] = useState(safeInit);
  const [localError, setLocalError] = useState('');
  const activeError = localError || error;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Calendar size={14} color={primaryColor} /> Select Date
      </label>
      <input
        type="date"
        min={todayStr}
        value={date}
        onChange={(e) => {
          const val = e.target.value;
          if (val && val < todayStr) {
            setLocalError('Past dates cannot be selected.');
            return;
          }
          setLocalError('');
          setDate(val);
        }}
        style={inputStyle()}
      />
      {activeError && <div style={{ color: '#dc2626', fontSize: '12px' }}>{activeError}</div>}
      <button type="button" disabled={submitting || !date || date < todayStr} onClick={() => onSubmit(date)} style={btnPrimaryStyle(primaryColor)}>
        Confirm Date
      </button>
    </div>
  );
}

function DateRangeWidget({ initialStart, initialEnd, error, primaryColor, submitting, onSubmit }) {
  const todayStr = getLocalTodayYmd();
  const safeStart = initialStart && initialStart >= todayStr ? initialStart : '';
  const safeEnd = safeStart && initialEnd && initialEnd > safeStart ? initialEnd : '';
  const [start, setStart] = useState(safeStart);
  const [end, setEnd] = useState(safeEnd);
  const [localError, setLocalError] = useState('');
  const activeError = localError || error;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <div>
          <label style={{ fontSize: '11.5px', fontWeight: 600, color: '#475569' }}>Check-in</label>
          <input
            type="date"
            min={todayStr}
            value={start}
            onChange={(e) => {
              const val = e.target.value;
              if (val && val < todayStr) {
                setLocalError('Past dates cannot be selected.');
                return;
              }
              setLocalError('');
              setStart(val);
              if (end && val && end <= val) setEnd('');
            }}
            style={inputStyle()}
          />
        </div>
        <div>
          <label style={{ fontSize: '11.5px', fontWeight: 600, color: '#475569' }}>Check-out</label>
          <input
            type="date"
            min={start && start >= todayStr ? start : todayStr}
            value={end}
            onChange={(e) => {
              const val = e.target.value;
              if (val && (val < todayStr || (start && val <= start))) {
                setLocalError('Check-out must be after check-in and not in the past.');
                return;
              }
              setLocalError('');
              setEnd(val);
            }}
            style={inputStyle()}
          />
        </div>
      </div>
      {activeError && <div style={{ color: '#dc2626', fontSize: '12px' }}>{activeError}</div>}
      <button type="button" disabled={submitting || !start || !end || start < todayStr || end <= start} onClick={() => onSubmit(start, end)} style={btnPrimaryStyle(primaryColor)}>
        Confirm Dates
      </button>
    </div>
  );
}

function QuantityWidget({ min, max, initialValue, primaryColor, submitting, onSubmit }) {
  const [qty, setQty] = useState(initialValue);
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button type="button" onClick={() => setQty(Math.max(min, qty - 1))} style={btnIconStyle()}><Minus size={14} /></button>
        <strong style={{ minWidth: '28px', textAlign: 'center', fontSize: '15px' }}>{qty}</strong>
        <button type="button" onClick={() => setQty(Math.min(max, qty + 1))} style={btnIconStyle()}><Plus size={14} /></button>
      </div>
      <button type="button" disabled={submitting} onClick={() => onSubmit(qty)} style={btnPrimaryStyle(primaryColor)}>
        Confirm ({qty})
      </button>
    </div>
  );
}

function QuickInputWidget({ inputType, placeholder, initialValue, error, primaryColor, submitting, onSubmit }) {
  const [val, setVal] = useState(initialValue);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <input
        type={inputType}
        value={val}
        placeholder={placeholder}
        onChange={(e) => setVal(e.target.value)}
        style={inputStyle()}
      />
      {error && <div style={{ color: '#dc2626', fontSize: '12px' }}>{error}</div>}
      <button type="button" disabled={submitting || !String(val).trim()} onClick={() => onSubmit(val)} style={btnPrimaryStyle(primaryColor)}>
        Send
      </button>
    </div>
  );
}

function AddressCollectionWidget({
  initialCustomerName = '',
  initialPhone = '',
  initialAddress = '',
  initialCity = '',
  initialPincode = '',
  serverErrors = {},
  primaryColor,
  submitting,
  onSubmit
}) {
  const [customerName, setCustomerName] = useState(initialCustomerName);
  const [customerPhone, setCustomerPhone] = useState(initialPhone);
  const [address, setAddress] = useState(initialAddress);
  const [city, setCity] = useState(initialCity);
  const [pincode, setPincode] = useState(initialPincode);
  const [validationError, setValidationError] = useState('');

  const cleanPhoneDigits = String(customerPhone || '').replace(/\D/g, '');
  const isPincodeValid = /^\d{6}$/.test(String(pincode || '').trim());
  const canSubmit = customerName.trim().length >= 2 && cleanPhoneDigits.length >= 10 && address.trim().length >= 4 && city.trim().length >= 2 && isPincodeValid;

  const handleSave = () => {
    if (customerName.trim().length < 2) {
      setValidationError('Please enter your full name.');
      return;
    }
    if (cleanPhoneDigits.length < 10) {
      setValidationError('Please enter a valid 10+ digit phone number.');
      return;
    }
    if (address.trim().length < 4) {
      setValidationError('Please enter your street / house address.');
      return;
    }
    if (city.trim().length < 2) {
      setValidationError('Please enter your city.');
      return;
    }
    if (!isPincodeValid) {
      setValidationError('Please enter a valid 6-digit pincode.');
      return;
    }
    setValidationError('');
    onSubmit({
      customerName: customerName.trim(),
      customerPhone: cleanPhoneDigits,
      address: address.trim(),
      city: city.trim(),
      pincode: pincode.trim()
    });
  };

  const serverErrMsg = serverErrors?.customerName || serverErrors?.customerPhone || serverErrors?.address || serverErrors?.city || serverErrors?.pincode || '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <input type="text" placeholder="Full Name *" value={customerName} onChange={(e) => { setCustomerName(e.target.value); setValidationError(''); }} style={inputStyle()} />
        <input type="tel" placeholder="Phone (10 digits) *" value={customerPhone} onChange={(e) => { setCustomerPhone(e.target.value); setValidationError(''); }} style={inputStyle()} />
      </div>
      <input type="text" placeholder="Street / House Address *" value={address} onChange={(e) => { setAddress(e.target.value); setValidationError(''); }} style={inputStyle()} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '8px' }}>
        <input type="text" placeholder="City *" value={city} onChange={(e) => { setCity(e.target.value); setValidationError(''); }} style={inputStyle()} />
        <input type="text" maxLength={6} placeholder="6-digit PIN *" value={pincode} onChange={(e) => { setPincode(e.target.value.replace(/[^\d]/g, '').slice(0, 6)); setValidationError(''); }} style={inputStyle()} />
      </div>
      {(validationError || serverErrMsg) && (
        <div style={{ color: '#dc2626', fontSize: '12px', fontWeight: 500 }}>{validationError || serverErrMsg}</div>
      )}
      <button
        type="button"
        disabled={submitting || !canSubmit}
        onClick={handleSave}
        style={btnPrimaryStyle(primaryColor)}
      >
        Save Address
      </button>
    </div>
  );
}

function SummaryCardWidget({
  componentType,
  screen,
  catalogItems = [],
  stateData = {},
  primaryColor,
  submitting,
  submitError: externalError,
  onConfirm
}) {
  const [localSubmitting, setLocalSubmitting] = useState(false);
  const [localError, setLocalError] = useState(null);

  const titleMap = {
    price_breakdown: 'Price Breakdown',
    cart_summary: 'Order Summary',
    booking_summary: 'Booking Summary',
    quotation_preview: 'Quotation Summary'
  };

  const activeItem =
    stateData?.selectedItem ||
    catalogItems.find((i) => String(i.id) === String(stateData?.selectedItemId)) ||
    catalogItems[0] ||
    null;

  const booking = normalizeBookingState(stateData, activeItem);
  const isBusy = Boolean(submitting || localSubmitting);
  const displayError = localError || externalError;

  async function handleProceed() {
    if (!onConfirm) return;
    setLocalSubmitting(true);
    setLocalError(null);
    try {
      const res = await onConfirm();
      if (res && res.ok === false && res.error) {
        setLocalError(res.error);
      }
    } catch (err) {
      console.error('[Booking Submit Failed]', err);
      setLocalError(err?.response?.data?.message || err?.message || 'Could not submit booking. Please try again.');
    } finally {
      setLocalSubmitting(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13.5px', color: '#0f172a' }}>
        {componentType === 'quotation_preview' ? <FileText size={16} color={primaryColor} /> : <ShoppingBag size={16} color={primaryColor} />}
        <span>{screen.title || titleMap[componentType] || 'Summary'}</span>
      </div>
      <div style={{ background: '#F8FAFC', borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div>Item: <strong>{booking.itemName}</strong></div>
        {booking.checkIn && booking.checkOut && (
          <div>
            Dates: <strong>{booking.checkIn} → {booking.checkOut}</strong> ({booking.nights} {booking.nights === 1 ? 'night' : 'nights'})
          </div>
        )}
        <div>{componentType === 'cart_summary' || booking.isRetailOrder ? 'Qty' : 'Guests'}: <strong>{componentType === 'cart_summary' || booking.isRetailOrder ? booking.quantity : booking.guests}</strong></div>
        {booking.guestName && booking.guestName !== 'Guest' && (
          <div>{componentType === 'cart_summary' || booking.isRetailOrder ? 'Customer' : 'Guest'}: <strong>{booking.guestName}</strong>{booking.guestPhone ? ` (${booking.guestPhone})` : ''}</div>
        )}
        {booking.address && (
          <div>Delivery: <strong>{[booking.address, booking.city, booking.pincode].filter(Boolean).join(', ')}</strong></div>
        )}
        {booking.subtotal > 0 && booking.taxAmount > 0 && (
          <div>Subtotal: <strong>₹{booking.subtotal.toLocaleString('en-IN')}</strong> + GST ({booking.taxRate}%): <strong>₹{booking.taxAmount.toLocaleString('en-IN')}</strong></div>
        )}
        {booking.grandTotal > 0 && <div>Estimated Total: <strong>₹{booking.grandTotal.toLocaleString('en-IN')}</strong></div>}
      </div>

      {displayError && (
        <div style={{ color: '#dc2626', fontSize: '12px', fontWeight: 500 }}>
          {displayError}
        </div>
      )}
      <button type="button" disabled={isBusy} onClick={handleProceed} style={btnPrimaryStyle(primaryColor)}>
        <Sparkles size={14} /> {isBusy ? 'Processing...' : 'Proceed'}
      </button>
    </div>
  );
}

function TermsWidget({ termsText, error, primaryColor, submitting, onSubmit }) {
  const [accepted, setAccepted] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12.5px', color: '#334155', cursor: 'pointer' }}>
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} style={{ marginTop: '2px' }} />
        <span>{termsText}</span>
      </label>
      {error && <div style={{ color: '#dc2626', fontSize: '12px' }}>{error}</div>}
      <button type="button" disabled={submitting || !accepted} onClick={onSubmit} style={btnPrimaryStyle(primaryColor)}>
        Accept & Continue
      </button>
    </div>
  );
}

function inputStyle() {
  return {
    width: '100%',
    boxSizing: 'border-box',
    padding: '9px 12px',
    borderRadius: '8px',
    border: '1px solid #CBD5E1',
    fontSize: '13.5px',
    backgroundColor: '#FFFFFF',
    color: '#0F172A'
  };
}

function btnPrimaryStyle(bg) {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '10px 16px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: bg,
    color: '#FFFFFF',
    fontSize: '13.5px',
    fontWeight: 700,
    cursor: 'pointer'
  };
}

function btnSecondaryStyle() {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '9px 14px',
    borderRadius: '10px',
    border: '1px solid #CBD5E1',
    backgroundColor: '#FFFFFF',
    color: '#334155',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer'
  };
}

function btnIconStyle() {
  return {
    width: '32px',
    height: '32px',
    borderRadius: '8px',
    border: '1px solid #CBD5E1',
    background: '#FFFFFF',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer'
  };
}
