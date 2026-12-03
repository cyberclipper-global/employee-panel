// Copy of the admin panel's lib/crm/emailFinder.js (keep the two in sync).
// Finds a business's public email address on its own website: the homepage
// plus up to two contact/about pages. Polite and safe: respects robots.txt,
// short timeouts, small size cap, and never connects to private/internal
// addresses (so a stored "website" cannot be used to reach internal systems).
import dns from 'node:dns/promises';
import net from 'node:net';

export const FINDER_LIMITS = {
  pageTimeoutMs: 8000,
  maxBytes: 1_500_000,
  extraPages: 2,
  userAgent: 'CyberClipperCRM/1.0 (+contact-finder; respects robots.txt)',
};

// ---- address safety -------------------------------------------------------

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('invalid url'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('not http');
  if (u.port && !['80', '443'].includes(u.port) && process.env.EMAIL_FINDER_ALLOW_PRIVATE !== '1') throw new Error('port not allowed');
  if (u.username || u.password) throw new Error('credentials in url');
  if (process.env.EMAIL_FINDER_ALLOW_PRIVATE === '1') return u; // tests only
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('private address');
  return u;
}

// Fetches one page (manual redirects, each hop checked).
async function fetchPage(url) {
  let current = url;
  for (let hop = 0; hop < 4; hop += 1) {
    const u = await assertPublicUrl(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FINDER_LIMITS.pageTimeoutMs);
    try {
      const res = await fetch(u, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': FINDER_LIMITS.userAgent, Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location'), u).toString();
        continue;
      }
      if (!res.ok) return { url: u.toString(), status: res.status, html: '' };
      const type = res.headers.get('content-type') || '';
      if (type && !/text\/html|text\/plain|application\/xhtml/i.test(type)) return { url: u.toString(), status: res.status, html: '' };
      // Read at most maxBytes.
      const reader = res.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        chunks.push(value);
        if (size >= FINDER_LIMITS.maxBytes) { reader.cancel().catch(() => {}); break; }
      }
      return { url: u.toString(), status: res.status, html: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8') };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('too many redirects');
}

// ---- robots.txt -------------------------------------------------------------

// Disallow rules that apply to us ("*" group, or a group naming our bot).
export function robotsDisallows(txt) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const line of String(txt || '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*(#.*)?$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2];
    if (key === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], disallow: [], allow: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!cur) continue;
      if (key === 'disallow' && val) cur.disallow.push(val);
      if (key === 'allow' && val) cur.allow.push(val);
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a.includes('cyberclippercrm')));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return { disallow: use.flatMap((g) => g.disallow), allow: use.flatMap((g) => g.allow) };
}

export function robotsAllows(rules, path) {
  const match = (rule) => {
    const anchored = rule.endsWith('$');
    const body = (anchored ? rule.slice(0, -1) : rule).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path);
  };
  const longest = (list) => list.filter(match).reduce((a, r) => Math.max(a, r.length), -1);
  const d = longest(rules.disallow);
  const a = longest(rules.allow);
  return d === -1 || a >= d;
}

// ---- extraction -----------------------------------------------------------------

const decodeEntities = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&(commat|#64);/gi, '@').replace(/&(period|#46);/gi, '.').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');

// Cloudflare "email protection" encodes addresses in data-cfemail.
export function decodeCfEmail(hex) {
  if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2) return '';
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}/g;
const BAD_TLD = /\.(png|jpe?g|gif|svg|webp|ico|css|js|json|mp4|pdf|woff2?)$/i;
const BAD_DOMAINS = /(^|\.)(example\.(com|org|net)|domain\.com|email\.com|yourdomain\.com|yoursite\.com|sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|godaddy\.com|wordpress\.(com|org)|schema\.org|w3\.org|googleapis\.com|cloudflare\.com)$/i;
const BAD_LOCAL = /^(noreply|no-reply|donotreply|do-not-reply|mailer-daemon|postmaster|abuse|webmaster|example|test|user|username|name|your\.?name|email|yourname)$/i;

export function extractEmails(html) {
  let text = decodeEntities(String(html || ''));
  const found = new Set();
  for (const m of text.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) { const e = decodeCfEmail(m[1]); if (e) found.add(e); }
  for (const m of text.matchAll(/mailto:([^"'?\s>]+)/gi)) { try { found.add(decodeURIComponent(m[1])); } catch { found.add(m[1]); } }
  // "info [at] shop [dot] com", "info(at)shop.com", "info at shop dot com" in visible text.
  text = text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/\s*[[({]\s*(at|@)\s*[\])}]\s*/gi, '@').replace(/\s*[[({]\s*(dot|\.)\s*[\])}]\s*/gi, '.')
    .replace(/(\w)\s+at\s+(\w[\w-]*)\s+dot\s+(\w{2,})/gi, '$1@$2.$3');
  for (const m of text.matchAll(EMAIL_RE)) found.add(m[0]);
  return [...found]
    .map((e) => e.trim().replace(/^[.\-_]+|[.\-_]+$/g, '').toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/.test(e) && !BAD_TLD.test(e) && !BAD_DOMAINS.test(e.split('@')[1]) && !BAD_LOCAL.test(e.split('@')[0]))
    .slice(0, 50);
}

const baseDomain = (host) => host.replace(/^www\./, '').split('.').slice(-2).join('.');
const PREFERRED = ['info', 'contact', 'hello', 'enquiry', 'enquiries', 'inquiry', 'sales', 'office', 'admin', 'support', 'booking', 'bookings', 'reservations'];

// Best address first: on the site's own domain, then common business inboxes.
export function rankEmails(emails, websiteHost) {
  const site = baseDomain(String(websiteHost || '').toLowerCase());
  const score = (e) => {
    const [local, domain] = e.split('@');
    let s = 0;
    if (site && baseDomain(domain) === site) s += 10;
    const i = PREFERRED.indexOf(local.replace(/[^a-z]/g, ''));
    if (i !== -1) s += 5 - i * 0.1;
    if (/gmail\.com|yahoo\.|outlook\.com|hotmail\.com|rediffmail\.com/.test(domain)) s += 1; // small businesses often use these
    return s;
  };
  return [...new Set(emails)].sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}

// Links on the page that probably lead to contact details (same site only).
export function contactLinks(html, pageUrl) {
  const base = new URL(pageUrl);
  const out = [];
  for (const m of String(html || '').matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const label = m[2].replace(/<[^>]+>/g, ' ').toLowerCase();
    const href = m[1].trim();
    if (!/contact|about|reach|support|enquir|inquir|get-in-touch|location|find-us/i.test(`${href} ${label}`)) continue;
    try {
      const u = new URL(href, base);
      if (!['http:', 'https:'].includes(u.protocol) || baseDomain(u.hostname) !== baseDomain(base.hostname)) continue;
      u.hash = '';
      if (!out.includes(u.toString()) && u.toString() !== base.toString()) out.push(u.toString());
    } catch { /* bad link */ }
  }
  return out.slice(0, 5);
}

// ---- main -----------------------------------------------------------------------

// Returns { status: 'found' | 'none' | 'blocked' | 'unreachable' | 'skipped', email, emails, pages }.
export async function findEmailOnWebsite(website) {
  let root;
  try {
    root = new URL(website);
    if (!['http:', 'https:'].includes(root.protocol)) return { status: 'skipped', reason: 'not a web address' };
    if (/(^|\.)example\.(com|org|net)$/i.test(root.hostname)) return { status: 'skipped', reason: 'demo website' };
  } catch {
    return { status: 'skipped', reason: 'invalid website' };
  }
  let rules = { disallow: [], allow: [] };
  try {
    const r = await fetchPage(new URL('/robots.txt', root).toString());
    if (r.status === 200) rules = robotsDisallows(r.html);
  } catch { /* no robots.txt: allowed */ }

  const pages = [];
  const emails = [];
  const visit = async (url) => {
    const path = new URL(url).pathname || '/';
    if (!robotsAllows(rules, path)) return null;
    const page = await fetchPage(url);
    pages.push(page.url);
    emails.push(...extractEmails(page.html));
    return page;
  };
  let home;
  try {
    if (!robotsAllows(rules, root.pathname || '/')) return { status: 'blocked', reason: 'robots.txt disallows the website' };
    home = await visit(root.toString());
  } catch (err) {
    return { status: 'unreachable', reason: err.name === 'AbortError' ? 'timeout' : err.message };
  }
  if (!emails.length && home?.html) {
    for (const link of contactLinks(home.html, home.url).slice(0, FINDER_LIMITS.extraPages)) {
      try { await visit(link); } catch { /* skip that page */ }
      if (emails.length) break;
    }
  }
  const ranked = rankEmails(emails, root.hostname);
  return ranked.length ? { status: 'found', email: ranked[0], emails: ranked.slice(0, 5), pages } : { status: 'none', pages };
}
