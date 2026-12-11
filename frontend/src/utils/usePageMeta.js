import { useEffect } from 'react';

/**
 * Custom React hook to update page title, description, robots meta tag,
 * and per-tenant PWA manifest / theme-color meta tags for /x/:slug.
 */
export function usePageMeta({
  title,
  description,
  noindex = false,
  canonical = null,
  manifestUrl = null,
  themeColor = null,
  rawTitle = false
} = {}) {
  useEffect(() => {
    const baseTitle = 'SARVYA — Zero-Markup WhatsApp Business API CRM & Automation';
    document.title = title ? (rawTitle ? title : `${title} | SARVYA`) : baseTitle;

    if (description) {
      let descEl = document.querySelector('meta[name="description"]');
      if (!descEl) {
        descEl = document.createElement('meta');
        descEl.setAttribute('name', 'description');
        document.head.appendChild(descEl);
      }
      descEl.setAttribute('content', description);
    }

    let robotsEl = document.querySelector('meta[name="robots"]');
    if (!robotsEl) {
      robotsEl = document.createElement('meta');
      robotsEl.setAttribute('name', 'robots');
      document.head.appendChild(robotsEl);
    }
    robotsEl.setAttribute('content', noindex ? 'noindex, nofollow' : 'index, follow');

    if (canonical) {
      let canonEl = document.querySelector('link[rel="canonical"]');
      if (!canonEl) {
        canonEl = document.createElement('link');
        canonEl.setAttribute('rel', 'canonical');
        document.head.appendChild(canonEl);
      }
      canonEl.setAttribute('href', canonical);
    }

    let manifestEl = null;
    if (manifestUrl) {
      manifestEl = document.querySelector('link[rel="manifest"]');
      if (!manifestEl) {
        manifestEl = document.createElement('link');
        manifestEl.setAttribute('rel', 'manifest');
        document.head.appendChild(manifestEl);
      }
      manifestEl.setAttribute('href', manifestUrl);
    }

    if (themeColor) {
      let tcEl = document.querySelector('meta[name="theme-color"]');
      if (!tcEl) {
        tcEl = document.createElement('meta');
        tcEl.setAttribute('name', 'theme-color');
        document.head.appendChild(tcEl);
      }
      tcEl.setAttribute('content', themeColor);
    }
  }, [title, description, noindex, canonical, manifestUrl, themeColor]);
}

export default usePageMeta;
