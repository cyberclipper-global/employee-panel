// Applies the company's colour theme (green is the default) to <html>.
// The last theme is kept in localStorage so the next page load paints in the
// right colours at once (see pages/_document.js), then the server's value wins.
import { useEffect } from 'react';
import { useRouter } from 'next/router';

export const THEME_KEY = 'cc.theme';
export const THEMES = [
  { value: 'green', label: 'CyberClipper Green', swatch: '#28BD78', note: 'The original look. Default.' },
  { value: 'blue', label: 'Professional Blue', swatch: '#2563EB', note: 'A calm blue used by most CRM and lead platforms.' },
];

export function currentTheme() {
  if (typeof document === 'undefined') return 'green';
  return document.documentElement.getAttribute('data-theme') === 'blue' ? 'blue' : 'green';
}

export function applyTheme(theme) {
  if (typeof document === 'undefined') return;
  const t = theme === 'blue' ? 'blue' : 'green';
  if (t === 'blue') document.documentElement.setAttribute('data-theme', 'blue');
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent('cc:theme', { detail: t }));
}

// Script for <Head> in _document: runs before the page paints.
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem('${THEME_KEY}')==='blue')document.documentElement.setAttribute('data-theme','blue')}catch(e){}`;

let lastSync = 0;
async function syncFromServer() {
  lastSync = Date.now();
  try {
    const res = await fetch('/api/crm/theme', { credentials: 'same-origin', cache: 'no-store', headers: { 'x-crm-request': '1' } });
    if (!res.ok) return;
    const { theme } = await res.json();
    if (theme && theme !== currentTheme()) applyTheme(theme);
  } catch { /* offline: keep the saved theme */ }
}

// Mounted once in _app. Checks the company theme on load and when the tab
// comes back into view (at most every 2 minutes), so a change made by an admin
// reaches everyone without a reload.
export function ThemeSync() {
  const router = useRouter();
  const onAuthPage = router.pathname.startsWith('/auth') || router.pathname === '/';
  useEffect(() => {
    if (onAuthPage) return undefined;
    syncFromServer();
    const onVisible = () => { if (!document.hidden && Date.now() - lastSync > 2 * 60 * 1000) syncFromServer(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [onAuthPage]);
  return null;
}
