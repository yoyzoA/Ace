import { siteConfig } from '../data/siteConfig';

let initialized = false;

export const initAnalytics = () => {
  const measurementId = siteConfig.gaMeasurementId;
  if (!measurementId || initialized) return;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.appendChild(script);

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;
  gtag('js', new Date());
  gtag('config', measurementId, { send_page_view: false });

  initialized = true;
};

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const USE_MOCK_DATA = (import.meta.env.VITE_USE_MOCK_DATA || 'true') === 'true';

// Our own visit counter, shown in the ACE Admin phone app. No cookies and nothing that
// identifies a visitor: the page, and for the first page of a visit, where it came from.
const countVisit = (path) => {
  if (USE_MOCK_DATA || !API_BASE_URL || navigator.webdriver) return;
  let first = false;
  try {
    if (!sessionStorage.getItem('ace_visit')) {
      sessionStorage.setItem('ace_visit', '1');
      first = true;
    }
  } catch {
    // Private browsing can block storage; still count the page view.
  }
  const body = JSON.stringify({ path, first, referrer: first ? document.referrer : '' });
  fetch(`${API_BASE_URL}/api/visit`, {
    method: 'POST',
    mode: 'no-cors',
    keepalive: true,
    headers: { 'Content-Type': 'text/plain' },
    body
  }).catch(() => {});
};

export const trackPageView = (path) => {
  countVisit(path);
  if (!siteConfig.gaMeasurementId || typeof window.gtag !== 'function') return;
  window.gtag('event', 'page_view', {
    page_path: path,
    page_title: document.title,
    page_location: window.location.href
  });
};
