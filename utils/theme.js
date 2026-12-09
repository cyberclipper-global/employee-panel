// Applies the company's colour theme (green is the default) to <html>.
// The last theme is kept in localStorage so the next page load paints in the
// right colours at once (see pages/_document.js), then the server's value wins.
import { useEffect } from 'react';
import { useRouter } from 'next/router';

export const THEME_KEY = 'cc.theme';
export const THEMES = [
  { value: 'green', label: 'CyberClipper Green', swatch: '#28BD78', note: 'The original look. Default.' },
  { value: 'blue', label: 'Professional Blue', swatch: '#2563EB', note: 'A calm blue used by most CRM and lead platforms.' },
  { value: 'sky', label: 'Sky Blue', swatch: '#1297FD', note: 'Bright blue #1297FD with #40AAF8 and #8BCAF9, on soft greys.' },
  { value: 'lavender', label: 'Lavender', swatch: '#928DDD', note: 'Soft purple #928DDD with #B2AEF2 and #CAC8F9, on cool greys.' },
  { value: 'teal', label: 'Teal', swatch: '#0D9488', note: 'Calm teal #0D9488 with #14B8A6 and #99F6E4. Trustworthy and fresh.' },
  { value: 'graphite', label: 'Graphite', swatch: '#111827', note: 'Black and white, like Notion or Linear. Status colours stand out most.' },
  { value: 'dark', label: 'Dark', swatch: '#171b22', note: 'Dark screens with the green accent. Easier on the eyes at night.' },
];
const VALUES = THEMES.map((t) => t.value);

export function currentTheme() {
  if (typeof document === 'undefined') return 'green';
  const t = document.documentElement.getAttribute('data-theme');
  return VALUES.includes(t) ? t : 'green';
}

export function applyTheme(theme) {
  if (typeof document === 'undefined') return;
  const t = VALUES.includes(theme) ? theme : 'green';
  if (t !== 'green') document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent('cc:theme', { detail: t }));
}

// Script for <Head> in _document: runs before the page paints.
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(['blue','sky','lavender','teal','graphite','dark'].indexOf(t)>-1)document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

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
