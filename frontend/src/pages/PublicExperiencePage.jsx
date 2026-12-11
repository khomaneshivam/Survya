import React, { useState, useEffect, useCallback } from 'react';
import usePageMeta from '../utils/usePageMeta';
import MobileAppShell from '../components/inapp-shell/MobileAppShell';
import ExperienceErrorBoundary from '../components/studio-chat/ExperienceErrorBoundary';
import { AlertCircle, Clock, MessageCircle, RotateCcw } from 'lucide-react';

export default function PublicExperiencePage({
  slug,
  isPreview = false,
  demoMode = false,
  previewExperience = null,
  previewScreens = null
}) {
  const [loading, setLoading] = useState(!previewExperience);
  const [error, setError] = useState(null);
  const [errorCode, setErrorCode] = useState(null);

  // Runtime Experience State
  const [experience, setExperience] = useState(previewExperience);
  const [catalogItems, setCatalogItems] = useState([]);
  const [linkedProperty, setLinkedProperty] = useState(null);
  const [storeConfig, setStoreConfig] = useState(null);
  const [ratePlans, setRatePlans] = useState([]);
  const [addOns, setAddOns] = useState([]);
  const [galleryPhotos, setGalleryPhotos] = useState([]);

  // Session & Visitor State + GBP UTM Attribution
  const [sessionToken, setSessionToken] = useState(null);
  const [stateData, setStateData] = useState({});
  const [attribution, setAttribution] = useState({});
  const [initialItemRef, setInitialItemRef] = useState('');

  const isRetailMeta = Boolean(
    storeConfig ||
    ['RETAIL_ECOM', 'B2B_WHOLESALE', 'RETAIL', 'ECOMMERCE'].includes(String(experience?.domainType || '').toUpperCase())
  );
  const metaBusinessName = storeConfig?.storeName || linkedProperty?.name || experience?.name || experience?.title || 'Survya Storefront';
  const metaTitle = experience ? `${metaBusinessName} — ${isRetailMeta ? 'Online Store' : 'Book Direct'}` : 'Survya Storefront';
  const metaLocation = linkedProperty?.locationLabel || [linkedProperty?.city, linkedProperty?.state].filter(Boolean).join(', ') || storeConfig?.stateName || '';
  const metaDesc = [experience?.theme?.tagline || experience?.description || linkedProperty?.description || '', metaLocation].filter(Boolean).join(' — ');

  usePageMeta({
    title: metaTitle,
    rawTitle: true,
    description: metaDesc || (isRetailMeta ? `Shop online from ${metaBusinessName}` : `Book directly with ${metaBusinessName}`),
    noindex: Boolean(isPreview || demoMode),
    canonical: (!isPreview && slug && typeof window !== 'undefined') ? `${window.location.origin}/x/${slug}` : null,
    manifestUrl: (!isPreview && slug) ? `/api/v1/public/x/${slug}/manifest.webmanifest` : null,
    themeColor: experience?.theme?.primaryColor || storeConfig?.brandColor || '#2F5219'
  });

  const loadExperienceData = useCallback(async () => {
    if (previewExperience && previewScreens) {
      setExperience(previewExperience);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setErrorCode(null);

      // 1. Load published Experience Definition
      const res = await fetch(`/api/v1/public/x/${slug}`);
      const data = await res.json();

      if (!res.ok || !data.success) {
        setErrorCode(res.status);
        setError(data.message || 'Unable to load experience');
        return;
      }

      const expData = data.data;
      setExperience(expData.experience);
      setLinkedProperty(expData.linkedProperty || null);
      setStoreConfig(expData.storeConfig || null);
      setRatePlans(Array.isArray(expData.ratePlans) ? expData.ratePlans : []);
      setAddOns(Array.isArray(expData.addOns) ? expData.addOns : []);
      setGalleryPhotos(Array.isArray(expData.galleryPhotos) ? expData.galleryPhotos : []);

      // 2. Load Catalog Items if applicable
      try {
        const catRes = await fetch(`/api/v1/public/x/${slug}/catalog`);
        const catData = await catRes.json();
        if (catData.success) {
          setCatalogItems(catData.items || []);
        }
      } catch (_) {}

      // 3. Parse UTM attribution & deep-link ?item= and persist attribution in sessionStorage across tab switches
      const urlParams = new URLSearchParams(window.location.search || '');
      const continuationToken = urlParams.get('token') || urlParams.get('ct') || urlParams.get('wa_token');
      const itemParam = String(urlParams.get('item') || '').trim();
      if (itemParam) setInitialItemRef(itemParam);

      const urlAttr = {};
      ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach((k) => {
        const val = String(urlParams.get(k) || '').trim();
        if (val) urlAttr[k] = val.slice(0, 128);
      });
      const attrStorageKey = `survya_utm_${slug}`;
      let storedAttr = {};
      try {
        storedAttr = JSON.parse(sessionStorage.getItem(attrStorageKey) || '{}') || {};
      } catch (_) {}
      const resolvedAttr = {
        ...storedAttr,
        ...urlAttr
      };
      if (Object.keys(resolvedAttr).length > 0) {
        try { sessionStorage.setItem(attrStorageKey, JSON.stringify(resolvedAttr)); } catch (_) {}
      }
      setAttribution(resolvedAttr);

      // Record deduplicated public visit when arriving with UTM tags or item deep link
      if (!isPreview && !demoMode && (resolvedAttr.utm_source || itemParam)) {
        try {
          const visitGuardKey = `survya_visit_ping_${slug}_${resolvedAttr.utm_source || ''}_${itemParam || ''}`;
          if (!sessionStorage.getItem(visitGuardKey)) {
            sessionStorage.setItem(visitGuardKey, '1');
            let visitorKey = '';
            try {
              visitorKey = sessionStorage.getItem('survya_visitor_key') || '';
              if (!visitorKey) {
                visitorKey = `vk_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
                sessionStorage.setItem('survya_visitor_key', visitorKey);
              }
            } catch (_) {}
            fetch(`/api/v1/public/x/${slug}/visit`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...resolvedAttr,
                itemRef: itemParam || undefined,
                visitorKey: visitorKey || undefined,
                referrerUrl: document.referrer || undefined
              })
            }).catch(() => {});
          }
        } catch (_) {}
      }

      if (continuationToken) {
        try {
          window.history.replaceState({}, '', window.location.pathname);
        } catch (_) {}

        const redeemRes = await fetch(`/api/v1/public/x/${slug}/continuation/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: continuationToken, ct: continuationToken })
        });
        const redeemData = await redeemRes.json();

        if (!redeemRes.ok || !redeemData.success) {
          setErrorCode(redeemRes.status);
          setError(redeemData.message || 'This WhatsApp continuation link is invalid or has expired.');
          return;
        }

        const rData = redeemData.data;
        setSessionToken(rData.sessionToken);
        setStateData(rData.stateData || {});
        try {
          localStorage.setItem(`sarvya_inapp_session_${slug}`, rData.sessionToken);
          sessionStorage.setItem(`sarvya_inapp_session_${slug}`, rData.sessionToken);
        } catch (_) {}
        return;
      }

      // 4. Otherwise start or resume standard customer session (persist in localStorage for Home-Screen PWA installs)
      const sessionStorageKey = demoMode ? `sarvya_inapp_demo_session_${slug}` : `sarvya_inapp_session_${slug}`;
      let existingToken = null;
      try {
        existingToken = demoMode
          ? null
          : (localStorage.getItem(sessionStorageKey) || sessionStorage.getItem(sessionStorageKey));
      } catch (_) {}

      const sessRes = await fetch(`/api/v1/public/x/${slug}/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: existingToken,
          attribution: resolvedAttr,
          demoMode
        })
      });
      const sessData = await sessRes.json();

      if (sessRes.ok && sessData.success && sessData.data) {
        const s = sessData.data;
        setSessionToken(s.sessionToken);
        setStateData(s.stateData || {});
        try {
          if (!demoMode) {
            localStorage.setItem(sessionStorageKey, s.sessionToken);
            sessionStorage.setItem(sessionStorageKey, s.sessionToken);
          }
        } catch (_) {}
      } else if (isPreview) {
        setLoading(false);
      } else {
        setErrorCode(sessRes.status);
        setError(sessData.message || 'Unable to start conversational session.');
      }
    } catch (err) {
      setError(err.message || 'Network error loading conversational experience');
    } finally {
      setLoading(false);
    }
  }, [slug, demoMode, isPreview, previewExperience, previewScreens]);

  useEffect(() => {
    loadExperienceData();
  }, [loadExperienceData]);

  const handleSwitchChannel = async (targetChannel) => {
    if (isPreview || !sessionToken) return;
    try {
      const res = await fetch(`/api/v1/public/x/${slug}/channel-switch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken, targetChannel })
      });
      const data = await res.json();
      if (res.ok && data.success && targetChannel === 'WHATSAPP') {
        const returnUrl = data?.data?.whatsappReturnUrl;
        try {
          if (typeof window !== 'undefined') {
            window.close();
            if (returnUrl) {
              window.location.href = returnUrl;
            }
          }
        } catch (_) {}
      }
    } catch (_) {}
  };

  const handleResetSession = () => {
    try {
      localStorage.removeItem(`sarvya_inapp_session_${slug}`);
      sessionStorage.removeItem(`sarvya_inapp_session_${slug}`);
    } catch (_) {}
    loadExperienceData();
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F6F8F7' }}>
        <div style={{ textAlign: 'center', color: '#475569', fontSize: '14px', fontWeight: 600 }}>
          Opening conversation...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F6F8F7', padding: '20px' }}>
        <div style={{ maxWidth: '400px', width: '100%', background: '#FFFFFF', borderRadius: '16px', padding: '28px 22px', textAlign: 'center', boxShadow: '0 8px 24px rgba(0,0,0,0.06)' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: errorCode === 410 ? '#FEF3C7' : '#FEE2E2', color: errorCode === 410 ? '#D97706' : '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px auto' }}>
            {errorCode === 410 ? <Clock size={22} /> : <AlertCircle size={22} />}
          </div>
          <h2 style={{ margin: '0 0 8px 0', fontSize: '17px', fontWeight: 700, color: '#0F172A' }}>
            {errorCode === 401 ? 'Continuation Link Expired' : errorCode === 410 ? 'Experience Paused' : 'Experience Unavailable'}
          </h2>
          <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>{error}</p>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleResetSession}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
            >
              <RotateCcw size={14} /> Start Fresh
            </button>
            <a
              href="https://wa.me/"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 14px', borderRadius: '10px', background: '#25D366', color: '#FFFFFF', textDecoration: 'none', fontWeight: 700, fontSize: '13px' }}
            >
              <MessageCircle size={14} /> Back to WhatsApp
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ExperienceErrorBoundary>
      <MobileAppShell
        slug={slug}
        isPreview={isPreview}
        demoMode={demoMode}
        experience={experience}
        linkedProperty={linkedProperty}
        storeConfig={storeConfig}
        offerings={catalogItems}
        ratePlans={ratePlans}
        addOns={addOns}
        galleryPhotos={galleryPhotos}
        sessionToken={sessionToken}
        stateData={stateData}
        attribution={attribution}
        initialItemRef={initialItemRef}
        onSwitchChannel={handleSwitchChannel}
        onSessionTokenUpdate={(newTok) => {
          setSessionToken(newTok);
          try {
            if (!demoMode && newTok) {
              localStorage.setItem(`sarvya_inapp_session_${slug}`, newTok);
              sessionStorage.setItem(`sarvya_inapp_session_${slug}`, newTok);
            }
          } catch (_) {}
        }}
      />
    </ExperienceErrorBoundary>
  );
}
