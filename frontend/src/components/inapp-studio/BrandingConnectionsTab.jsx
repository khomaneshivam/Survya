import React, { useState, useEffect } from 'react';
import { Card, CardHeader, CardBody, Button } from '../ui';
import { getAuthHeaders } from '../../utils/apiAuth';
import { Palette, Plug, Clock, Sliders, Save, Check } from 'lucide-react';

const THEME_PRESETS = [
  {
    key: 'coastal_teal',
    name: 'Coastal Teal',
    primaryColor: '#0F766E',
    secondaryColor: '#0D9488',
    accentColor: '#F59E0B',
    borderRadius: '14px'
  },
  {
    key: 'forest_heritage',
    name: 'Forest Heritage',
    primaryColor: '#2F5219',
    secondaryColor: '#4D7C0F',
    accentColor: '#D97706',
    borderRadius: '12px'
  },
  {
    key: 'luxury_minimal',
    name: 'Luxury Minimal',
    primaryColor: '#111827',
    secondaryColor: '#374151',
    accentColor: '#B45309',
    borderRadius: '8px'
  }
];

const DOMAIN_OPTIONS = [
  { value: 'HOSPITALITY', label: 'Hospitality & Resorts' },
  { value: 'RETAIL', label: 'Retail & E-Commerce' },
  { value: 'B2B_SALES', label: 'B2B & Enterprise Sales' },
  { value: 'SERVICES', label: 'Healthcare & Professional Services' },
  { value: 'DINING', label: 'Restaurant & Dining' },
  { value: 'REAL_ESTATE', label: 'Real Estate & Properties' },
  { value: 'CUSTOM', label: 'Custom Domain' }
];

export default function BrandingConnectionsTab({ experience, token, onSave, saving }) {
  // Parse JSON configs safely
  const initialTheme = typeof experience.theme_json === 'string'
    ? JSON.parse(experience.theme_json || '{}')
    : (experience.theme_json || {});

  const initialFeatures = typeof experience.features_json === 'string'
    ? JSON.parse(experience.features_json || '{}')
    : (experience.features_json || {});

  const initialHours = typeof experience.business_hours_json === 'string'
    ? JSON.parse(experience.business_hours_json || '{}')
    : (experience.business_hours_json || {});

  const [formData, setFormData] = useState({
    name: experience.name || '',
    slug: experience.slug || '',
    domain_type: experience.domain_type || 'CUSTOM',
    business_entity_id: experience.business_entity_id ? String(experience.business_entity_id) : '',
    crm_pipeline_id: experience.crm_pipeline_id ? String(experience.crm_pipeline_id) : '',
    assigned_phone_number_id: experience.assigned_phone_number_id || '',
    entry_screen_key: experience.entry_screen_key || 'welcome',
    theme: {
      primaryColor: initialTheme.primaryColor || '#059669',
      secondaryColor: initialTheme.secondaryColor || '#10B981',
      accentColor: initialTheme.accentColor || '#F59E0B',
      borderRadius: initialTheme.borderRadius || '14px',
      logoUrl: initialTheme.logoUrl || '',
      coverImageUrl: initialTheme.coverImageUrl || '',
      trustBadges: Array.isArray(initialTheme.trustBadges) ? initialTheme.trustBadges.slice(0, 4) : []
    },
    features: {
      enablePriceFilter: initialFeatures.enablePriceFilter !== false,
      enableRateDiscussion: initialFeatures.enableRateDiscussion !== false,
      enableCallbacks: initialFeatures.enableCallbacks !== false,
      enableLiveChat: initialFeatures.enableLiveChat !== false
    },
    businessHours: {
      timezone: initialHours.timezone || 'Asia/Kolkata',
      openTime: initialHours.openTime || '09:00',
      closeTime: initialHours.closeTime || '21:00',
      days: initialHours.days || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    }
  });

  const [entities, setEntities] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [phoneNumbers, setPhoneNumbers] = useState([]);

  useEffect(() => {
    const headers = getAuthHeaders(token);

    // Fetch business entities (including synced hospitality properties)
    fetch('/api/commerce/entities', { headers })
      .then(async (res) => {
        if (!res.ok) {
          const fb = await fetch('/api/v1/entities', { headers });
          return fb.json();
        }
        return res.json();
      })
      .then(d => {
        const list = Array.isArray(d?.data) ? d.data : (Array.isArray(d?.entities) ? d.entities : []);
        setEntities(list);
      })
      .catch(() => {});

    // Fetch CRM pipelines
    fetch('/api/v1/crm/pipelines', { headers })
      .then(res => res.json())
      .then(d => {
        const list = Array.isArray(d?.data) ? d.data : (Array.isArray(d?.pipelines) ? d.pipelines : []);
        if (list.length > 0) setPipelines(list);
      })
      .catch(() => {
        // Fallback to /api/enquiries/pipelines
        fetch('/api/enquiries/pipelines', { headers })
          .then(res => res.json())
          .then(d => {
            const list = Array.isArray(d?.data) ? d.data : (Array.isArray(d?.pipelines) ? d.pipelines : []);
            setPipelines(list);
          })
          .catch(() => {});
      });

    // Fetch WhatsApp phone lines
    fetch('/api/phone-numbers', { headers })
      .then(res => res.json())
      .then(d => {
        const list = Array.isArray(d?.data) ? d.data : (Array.isArray(d?.phoneNumbers) ? d.phoneNumbers : []);
        setPhoneNumbers(list);
      })
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    const reloadPhones = () => {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      fetch('/api/phone-numbers', { headers })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (d?.data && Array.isArray(d.data)) {
            setPhoneNumbers(d.data);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('survya:whatsapp-lines-changed', reloadPhones);
    return () => window.removeEventListener('survya:whatsapp-lines-changed', reloadPhones);
  }, [token]);

  useEffect(() => {
    setFormData(prev => ({
      ...prev,
      name: experience.name || '',
      slug: experience.slug || '',
      domain_type: experience.domain_type || 'CUSTOM',
      business_entity_id: experience.business_entity_id ? String(experience.business_entity_id) : '',
      crm_pipeline_id: experience.crm_pipeline_id ? String(experience.crm_pipeline_id) : '',
      assigned_phone_number_id: experience.assigned_phone_number_id || ''
    }));
  }, [experience.id, experience.name, experience.slug, experience.domain_type, experience.business_entity_id, experience.crm_pipeline_id, experience.assigned_phone_number_id]);

  const handleChange = (field, val) => {
    setFormData(prev => ({ ...prev, [field]: val }));
  };

  const handleThemeChange = (field, val) => {
    setFormData(prev => ({
      ...prev,
      theme: { ...prev.theme, [field]: val }
    }));
  };

  const handleFeatureToggle = (feat) => {
    setFormData(prev => ({
      ...prev,
      features: { ...prev.features, [feat]: !prev.features[feat] }
    }));
  };

  const handleHoursChange = (field, val) => {
    setFormData(prev => ({
      ...prev,
      businessHours: { ...prev.businessHours, [field]: val }
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (onSave) {
      onSave({
        name: formData.name,
        slug: formData.slug,
        domain_type: formData.domain_type,
        business_entity_id: formData.business_entity_id ? Number(formData.business_entity_id) : null,
        crm_pipeline_id: formData.crm_pipeline_id ? Number(formData.crm_pipeline_id) : null,
        assigned_phone_number_id: formData.assigned_phone_number_id || null,
        entry_screen_key: formData.entry_screen_key,
        theme_json: formData.theme,
        features_json: formData.features,
        business_hours_json: formData.businessHours
      });
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* 1. General & Domain Settings */}
      <Card>
        <CardHeader
          title="Experience Essentials"
          subtitle="Configure basic identity, domain classification, and URL slug."
        />
        <CardBody>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Experience Title
              </label>
              <input
                type="text"
                className="input-field"
                value={formData.name}
                onChange={e => handleChange('name', e.target.value)}
                required
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                URL Slug (/x/:slug)
              </label>
              <input
                type="text"
                className="input-field"
                value={formData.slug}
                onChange={e => handleChange('slug', e.target.value)}
                required
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Domain Solution
              </label>
              <select
                className="input-field"
                value={formData.domain_type}
                onChange={e => handleChange('domain_type', e.target.value)}
                style={{ width: '100%' }}
              >
                {DOMAIN_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Entry Screen Key
              </label>
              <input
                type="text"
                className="input-field"
                value={formData.entry_screen_key}
                onChange={e => handleChange('entry_screen_key', e.target.value)}
                placeholder="e.g. welcome"
                style={{ width: '100%' }}
              />
            </div>
          </div>
        </CardBody>
      </Card>

      {/* 2. Visual Theme & Branding */}
      <Card>
        <CardHeader
          title="Visual Theme & Custom Branding"
          subtitle="Pick a one-click theme preset or customize colors, rounded geometry, artwork, and trust badges."
        />
        <CardBody>
          {/* One-Click Theme Presets */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', marginBottom: '8px' }}>
              One-Click Theme Presets
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              {THEME_PRESETS.map((preset) => {
                const isSelected =
                  formData.theme.primaryColor?.toLowerCase() === preset.primaryColor.toLowerCase() &&
                  formData.theme.secondaryColor?.toLowerCase() === preset.secondaryColor.toLowerCase();
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => {
                      setFormData((prev) => ({
                        ...prev,
                        theme: {
                          ...prev.theme,
                          primaryColor: preset.primaryColor,
                          secondaryColor: preset.secondaryColor,
                          accentColor: preset.accentColor,
                          borderRadius: preset.borderRadius
                        }
                      }));
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 14px',
                      borderRadius: '10px',
                      border: isSelected ? `2px solid ${preset.primaryColor}` : '1px solid var(--border-color)',
                      background: isSelected ? `${preset.primaryColor}10` : '#FFFFFF',
                      cursor: 'pointer',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: '#0F172A'
                    }}
                  >
                    <span style={{ display: 'inline-flex', gap: '3px' }}>
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: preset.primaryColor }} />
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: preset.secondaryColor }} />
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: preset.accentColor }} />
                    </span>
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '16px', alignItems: 'end' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Primary Brand Color
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="color"
                  aria-label="Primary Brand Color picker"
                  value={formData.theme.primaryColor}
                  onChange={e => handleThemeChange('primaryColor', e.target.value)}
                  style={{ width: '42px', minWidth: '42px', height: '38px', flexShrink: 0, padding: '2px', border: '1px solid var(--border-color)', borderRadius: '6px', background: '#FFFFFF', cursor: 'pointer' }}
                />
                <input
                  type="text"
                  className="input-field"
                  value={formData.theme.primaryColor}
                  onChange={e => handleThemeChange('primaryColor', e.target.value)}
                  style={{ flex: 1, minWidth: 0 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Secondary Brand Color
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="color"
                  aria-label="Secondary Brand Color picker"
                  value={formData.theme.secondaryColor}
                  onChange={e => handleThemeChange('secondaryColor', e.target.value)}
                  style={{ width: '42px', minWidth: '42px', height: '38px', flexShrink: 0, padding: '2px', border: '1px solid var(--border-color)', borderRadius: '6px', background: '#FFFFFF', cursor: 'pointer' }}
                />
                <input
                  type="text"
                  className="input-field"
                  value={formData.theme.secondaryColor}
                  onChange={e => handleThemeChange('secondaryColor', e.target.value)}
                  style={{ flex: 1, minWidth: 0 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Accent Color
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="color"
                  aria-label="Accent Color picker"
                  value={formData.theme.accentColor}
                  onChange={e => handleThemeChange('accentColor', e.target.value)}
                  style={{ width: '42px', minWidth: '42px', height: '38px', flexShrink: 0, padding: '2px', border: '1px solid var(--border-color)', borderRadius: '6px', background: '#FFFFFF', cursor: 'pointer' }}
                />
                <input
                  type="text"
                  className="input-field"
                  value={formData.theme.accentColor}
                  onChange={e => handleThemeChange('accentColor', e.target.value)}
                  style={{ flex: 1, minWidth: 0 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Corner Radius
              </label>
              <input
                type="text"
                className="input-field"
                value={formData.theme.borderRadius}
                onChange={e => handleThemeChange('borderRadius', e.target.value)}
                placeholder="14px"
                style={{ width: '100%', minWidth: 0 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Logo Image URL
              </label>
              <input
                type="url"
                className="input-field"
                value={formData.theme.logoUrl}
                onChange={e => handleThemeChange('logoUrl', e.target.value)}
                placeholder="https://..."
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Hero Cover Artwork URL
              </label>
              <input
                type="url"
                className="input-field"
                value={formData.theme.coverImageUrl}
                onChange={e => handleThemeChange('coverImageUrl', e.target.value)}
                placeholder="https://images.unsplash.com/..."
                style={{ width: '100%' }}
              />
            </div>
          </div>

          {/* Configurable Step-1 Trust Badges (Up to 4) */}
          <div style={{ marginTop: '18px', paddingTop: '14px', borderTop: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: '600' }}>
                  Step 1 Trust Badges (up to 4)
                </label>
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  Displayed cleanly below the hero image on your concierge WebView.
                </span>
              </div>
              {(formData.theme.trustBadges || []).length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = [...(formData.theme.trustBadges || []), ''];
                    handleThemeChange('trustBadges', next);
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    background: '#F8FAFC',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  + Add Trust Chip
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
              {(formData.theme.trustBadges || []).map((badge, idx) => (
                <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    type="text"
                    className="input-field"
                    maxLength={40}
                    placeholder="e.g. Beachfront Access, Instant Confirm"
                    value={badge}
                    onChange={(e) => {
                      const next = [...(formData.theme.trustBadges || [])];
                      next[idx] = e.target.value;
                      handleThemeChange('trustBadges', next);
                    }}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = (formData.theme.trustBadges || []).filter((_, i) => i !== idx);
                      handleThemeChange('trustBadges', next);
                    }}
                    style={{
                      border: 'none',
                      background: '#FEE2E2',
                      color: '#DC2626',
                      borderRadius: '6px',
                      padding: '6px 8px',
                      cursor: 'pointer',
                      fontSize: '12px',
                      fontWeight: 700
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        </CardBody>
      </Card>

      {/* 3. System Connections (Catalog, CRM, WhatsApp Line) */}
      <Card>
        <CardHeader
          title="Platform Connections & WhatsApp Routing"
          subtitle="Bind to real inventory catalog, CRM pipeline stages, and WhatsApp sender identity."
        />
        <CardBody>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Linked Catalog / Business Entity
              </label>
              <select
                className="input-field"
                value={String(formData.business_entity_id || '')}
                onChange={e => handleChange('business_entity_id', e.target.value)}
                style={{ width: '100%' }}
              >
                <option value="">None (Standalone Experience)</option>
                {entities.map(ent => (
                  <option key={ent.id} value={String(ent.id)}>
                    {ent.name} ({ent.property_id ? 'Hospitality Property' : ent.domain})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Linked CRM Pipeline
              </label>
              <select
                className="input-field"
                value={formData.crm_pipeline_id}
                onChange={e => handleChange('crm_pipeline_id', e.target.value)}
                style={{ width: '100%' }}
              >
                <option value="">Default Pipeline</option>
                {pipelines.map(pip => (
                  <option key={pip.id} value={pip.id}>{pip.name} ({pip.industry_type})</option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Assigned WhatsApp Business Line
              </label>
              <select
                className="input-field"
                value={formData.assigned_phone_number_id}
                onChange={e => handleChange('assigned_phone_number_id', e.target.value)}
                style={{ width: '100%' }}
              >
                <option value="">Default System Line</option>
                {phoneNumbers.map(ph => {
                  const st = String(ph.status || '').toUpperCase();
                  const inactive = Number(ph.is_active ?? 1) === 0 || ['DISCONNECTED', 'REMOVED', 'INACTIVE'].includes(st);
                  return (
                    <option key={ph.id || ph.phone_number_id} value={ph.phone_number_id || ph.id}>
                      {ph.display_name || ph.phone_number} ({ph.phone_number}){inactive ? ' [Disconnected]' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* 4. Interactive Feature Toggles & Business Hours */}
      <Card>
        <CardHeader
          title="Interactive Feature Toggles & Business Hours"
          subtitle="Enable dynamic price sliders, live negotiations, and Indian Standard Time operational hours."
        />
        <CardBody>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formData.features.enablePriceFilter}
                onChange={() => handleFeatureToggle('enablePriceFilter')}
              />
              <span style={{ fontSize: '13px', fontWeight: '500' }}>Price Range Slider Filter</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formData.features.enableRateDiscussion}
                onChange={() => handleFeatureToggle('enableRateDiscussion')}
              />
              <span style={{ fontSize: '13px', fontWeight: '500' }}>Live Rate Negotiation</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formData.features.enableCallbacks}
                onChange={() => handleFeatureToggle('enableCallbacks')}
              />
              <span style={{ fontSize: '13px', fontWeight: '500' }}>Instant Callback Requests</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formData.features.enableLiveChat}
                onChange={() => handleFeatureToggle('enableLiveChat')}
              />
              <span style={{ fontSize: '13px', fontWeight: '500' }}>Live Concierge Chat</span>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Timezone
              </label>
              <input
                type="text"
                className="input-field"
                value={formData.businessHours.timezone}
                onChange={e => handleHoursChange('timezone', e.target.value)}
                disabled
                style={{ width: '100%', backgroundColor: 'var(--bg-secondary, #f8fafc)' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Opening Time
              </label>
              <input
                type="time"
                className="input-field"
                value={formData.businessHours.openTime}
                onChange={e => handleHoursChange('openTime', e.target.value)}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '500', marginBottom: '6px' }}>
                Closing Time
              </label>
              <input
                type="time"
                className="input-field"
                value={formData.businessHours.closeTime}
                onChange={e => handleHoursChange('closeTime', e.target.value)}
                style={{ width: '100%' }}
              />
            </div>
          </div>
        </CardBody>
      </Card>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '10px' }}>
        <Button variant="primary" type="submit" disabled={saving}>
          <Save size={16} />
          {saving ? 'Saving Changes...' : 'Save Branding & Settings'}
        </Button>
      </div>
    </form>
  );
}

