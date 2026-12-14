// Find businesses for employees: the same Google Places search as the admin
// panel, with the admin's key (set up once in the admin panel, sealed with
// AUTH_ENCRYPTION_KEY, never sent to the browser) and the same daily limit.
// Results are recorded in the shared Data Center with who found them, and
// every search is logged for the admin's Data Center -> Records.
// Copied from the admin panel's lib/crm/googlePlaces.js and directory.js
// (keep in step); employees never receive a full phone number.
import crypto from 'crypto';
import { refs, getCrmDb, FieldValue, toIso } from './firestore';
import { LEAD_STATUSES } from './constants';
import { phoneView, syncLead, rowsWithLeads } from './taskLeads';
import { badRequest, CrmError } from './errors';
import { openSecret } from '../auth/secrets';
import { CATEGORIES } from './finderCategories';

export { CATEGORIES };
const col = (cid) => refs.company(cid).collection('crmDirectory');
const API = () => (process.env.GOOGLE_PLACES_URL || 'https://places.googleapis.com/v1').replace(/\/+$/, '');
const FIELD_MASK = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber', 'places.internationalPhoneNumber',
  'places.websiteUri', 'places.rating', 'places.userRatingCount', 'places.location', 'places.googleMapsUri',
  'places.primaryTypeDisplayName', 'places.businessStatus', 'nextPageToken',
].join(',');

const today = () => new Date().toISOString().slice(0, 10);
const settingsRef = (cid) => refs.settings(cid);
const usageRef = (cid) => getCrmDb().collection('crmGoogleUsage').doc(cid.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100));

export async function getGoogleSettings(companyId) {
  const s = await settingsRef(companyId).get();
  const g = (s.exists && s.get('googlePlaces')) || {};
  const u = await usageRef(companyId).get();
  const used = u.exists && u.get('day') === today() ? u.get('count') || 0 : 0;
  return {
    mode: g.mode === 'live' && g.keyEnc ? 'live' : g.mode === 'demo' ? 'demo' : 'off',
    hasKey: Boolean(g.keyEnc),
    keyHint: g.keyLast4 ? `••••${g.keyLast4}` : null,
    dailyLimit: g.dailyLimit || 100,
    usedToday: used,
    // Employees search with the same key and daily limit unless switched off.
    employeeAccess: g.employeeAccess !== false,
    keyCheckedAt: g.keyCheckedAt?.toDate?.().toISOString?.() || null,
  };
}

async function apiKey(companyId) {
  const s = await settingsRef(companyId).get();
  const enc = s.exists && s.get('googlePlaces.keyEnc');
  if (!enc) throw new CrmError(400, 'Find businesses is not set up yet. Ask your admin to add the Google Places key.', 'google_no_key');
  return openSecret(enc);
}

async function googleFetch(key, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(`${API()}/places:searchText`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json?.error?.message || `HTTP ${res.status}`;
      const status = res.status === 429 ? 429 : res.status === 400 || res.status === 403 ? 400 : 502;
      throw new CrmError(status, `Google Places: ${msg}`, 'google_error');
    }
    return json;
  } catch (err) {
    if (err instanceof CrmError) throw err;
    throw new CrmError(502, err.name === 'AbortError' ? 'Google Places took too long' : 'Google Places could not be reached', 'google_unreachable');
  } finally {
    clearTimeout(timer);
  }
}

async function countSearch(companyId, limit) {
  const ref = usageRef(companyId);
  await getCrmDb().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const count = s.exists && s.get('day') === today() ? s.get('count') || 0 : 0;
    if (count >= limit) throw new CrmError(429, `Today's Google Places limit (${limit}) is used up. Ask your admin to raise it, or try tomorrow.`, 'google_daily_limit');
    tx.set(ref, { day: today(), count: count + 1, updatedAt: FieldValue.serverTimestamp() });
  });
}

export function sanitizeGoogleSearch(b = {}) {
  const area = String(b.city || '').replace(/[^\p{L}\p{N}\s,.'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (area.length < 2) throw badRequest('Enter a city or area');
  const category = b.category ? String(b.category) : '';
  const cat = CATEGORIES.find((c) => c.value === category);
  if (category && !cat) throw badRequest('Business type is not valid');
  const keyword = String(b.keyword || '').replace(/[^\p{L}\p{N}\s&'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!cat && keyword.length < 3) throw badRequest('Choose a business type or type a keyword (3+ letters)');
  const what = [keyword, cat && !cat.value.startsWith('any_') ? cat.label.replace(/ & .*/, '').replace(/s$/, '') : cat ? cat.label.replace(/^Any /, '') : ''].filter(Boolean).join(' ');
  const pageToken = b.pageToken ? String(b.pageToken).slice(0, 2000) : null;
  return { textQuery: `${what} in ${area}`, area, category: category || null, keyword: keyword || null, pageToken, onlyWithContact: b.onlyWithContact !== false };
}

export function toBusinessFromGoogle(p) {
  const name = p.displayName?.text || '';
  return {
    id: `gplace/${p.id}`,
    name,
    type: p.primaryTypeDisplayName?.text || '',
    phone: p.internationalPhoneNumber || p.nationalPhoneNumber || '',
    email: '',
    website: p.websiteUri || '',
    address: p.formattedAddress || '',
    city: '',
    openingHours: '',
    rating: typeof p.rating === 'number' ? p.rating : null,
    ratingCount: p.userRatingCount || 0,
    closed: p.businessStatus && p.businessStatus !== 'OPERATIONAL',
    lat: p.location?.latitude ?? null,
    lon: p.location?.longitude ?? null,
    source: 'google',
    sourceUrl: p.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${p.id}`,
  };
}

// ---- demo data -------------------------------------------------------------

const DEMO_PREFIX = ['Sai', 'Shree', 'Royal', 'City', 'Green', 'Star', 'Prime', 'Sunrise', 'Elite', 'Classic', 'Metro', 'Golden', 'Lotus', 'Urban', 'Silver', 'Ganesh', 'Laxmi', 'Krishna', 'Om', 'New'];
function seeded(seed) {
  let h = crypto.createHash('sha256').update(seed).digest();
  let i = 0;
  return () => { if (i >= h.length - 4) { h = crypto.createHash('sha256').update(h).digest(); i = 0; } const v = h.readUInt32BE(i); i += 4; return v / 2 ** 32; };
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export function demoResults(q, page = 0) {
  const rnd = seeded(`${q.textQuery}|${page}`);
  const what = (q.keyword || (CATEGORIES.find((c) => c.value === q.category)?.label || 'Business').replace(/ & .*/, '').replace(/s$/, ''));
  const area = q.area.split(',')[0].trim();
  const out = [];
  for (let i = 0; i < 20; i += 1) {
    const name = `${DEMO_PREFIX[Math.floor(rnd() * DEMO_PREFIX.length)]} ${what} ${area} ${page * 20 + i + 1}`;
    const s = slug(name);
    const hasPhone = rnd() > 0.15;
    out.push({
      id: `gplace/demo_${crypto.createHash('sha256').update(`${q.textQuery}|${page}|${i}`).digest('hex').slice(0, 20)}`,
      name,
      type: what,
      phone: hasPhone ? `+91 9${String(Math.floor(rnd() * 1e9)).padStart(9, '0').replace(/^(\d{4})(\d{5})$/, '$1 $2')}` : '',
      email: rnd() > 0.4 ? `info@${s}.example.com` : '',
      website: rnd() > 0.3 ? `https://${s}.example.com` : '',
      address: `${Math.floor(rnd() * 200) + 1}, ${['MG Road', 'Station Road', 'Main Street', 'Market Yard', 'Link Road'][Math.floor(rnd() * 5)]}, ${q.area}`,
      city: area,
      openingHours: '',
      rating: Math.round((3.5 + rnd() * 1.5) * 10) / 10,
      ratingCount: Math.floor(rnd() * 900) + 5,
      closed: false,
      lat: null,
      lon: null,
      source: 'google',
      demo: true,
      sourceUrl: 'https://www.google.com/maps',
    });
  }
  return { businesses: out, nextPageToken: page < 2 ? `demo:${page + 1}` : null };
}

// ---- search ----------------------------------------------------------------

export async function searchGoogle(companyId, body) {
  const q = sanitizeGoogleSearch(body);
  const settings = await getGoogleSettings(companyId);
  if (settings.mode === 'off') throw new CrmError(400, 'Find businesses is not set up yet. Ask your admin to add the Google Places key.', 'google_off');
  let businesses;
  let nextPageToken = null;
  if (settings.mode === 'demo') {
    const page = q.pageToken && /^demo:\d$/.test(q.pageToken) ? Number(q.pageToken.slice(5)) : 0;
    ({ businesses, nextPageToken } = demoResults(q, page));
  } else {
    await countSearch(companyId, settings.dailyLimit);
    const key = await apiKey(companyId);
    const r = await googleFetch(key, { textQuery: q.textQuery, pageSize: 20, ...(q.pageToken ? { pageToken: q.pageToken } : {}) });
    businesses = (r.places || []).map(toBusinessFromGoogle);
    nextPageToken = r.nextPageToken || null;
  }
  businesses = businesses.filter((b) => b.name && !b.closed && (!q.onlyWithContact || b.phone || b.email || b.website));
  const usage = await getGoogleSettings(companyId);
  return {
    place: { name: q.area },
    query: q,
    total: businesses.length,
    businesses,
    nextPageToken,
    demo: settings.mode === 'demo',
    sources: { google: businesses.length },
    usage: { today: usage.usedToday, limit: usage.dailyLimit },
    attribution: settings.mode === 'demo' ? 'Demo data (not real businesses)' : 'Google Places',
  };
}

// ---- Data Center (shared with the admin panel) -------------------------------

const docId = (businessId) => crypto.createHash('sha256').update(businessId).digest('hex').slice(0, 32);
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max);
const ID_RE = /^((node|way|relation)\/\d+|fsq\/[A-Za-z0-9]{3,40}|gplace\/[A-Za-z0-9_-]{5,200}|manual\/[a-f0-9]{24})$/;
const SOURCES = ['google', 'openstreetmap', 'foursquare', 'manual'];
// Contact completeness group of a business.
export function segmentOf({ phone, email, website }) {
  if (phone && email) return 'complete';
  if (phone && website) return 'phone_website';
  if (phone) return 'phone_only';
  if (email) return 'email_only';
  if (website) return 'website_only';
  return 'none';
}

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// "Baner, Pune" -> { locality: 'Baner', city: 'Pune' }; "Pune" -> { city: 'Pune' }.
export function placeOf(area) {
  const parts = String(area || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { city: '', locality: '' };
  const city = titleCase(parts.length > 1 ? parts[parts.length - 1] : parts[0]).slice(0, 80);
  return { city, locality: parts.length > 1 ? titleCase(parts[0]).slice(0, 80) : '' };
}

export function categoryOf({ category, keyword }) {
  const c = CATEGORIES.find((x) => x.value === category);
  if (c) return { categoryKey: c.value, category: c.label };
  const k = str(keyword, 40);
  return k ? { categoryKey: `kw:${k.toLowerCase()}`, category: titleCase(k) } : { categoryKey: 'other', category: 'Other' };
}

function clean(b) {
  const id = str(b.id, 220);
  const name = str(b.name, 160);
  if (!ID_RE.test(id) || !name) return null;
  let website = str(b.website, 300);
  if (website && !/^https?:\/\/[^\s]+$/i.test(website)) website = '';
  let email = str(b.email, 254).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) email = '';
  const phone = str(b.phone, 30);
  const source = SOURCES.includes(b.source) ? b.source : id.startsWith('gplace/') ? 'google' : id.startsWith('fsq/') ? 'foursquare' : id.startsWith('manual/') ? 'manual' : 'openstreetmap';
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    businessId: id,
    name,
    nameLower: name.toLowerCase(),
    type: str(b.type, 80),
    phone,
    email,
    website,
    address: str(b.address, 300),
    openingHours: str(b.openingHours, 200),
    rating: num(b.rating),
    ratingCount: Number.isFinite(Number(b.ratingCount)) ? Math.max(0, Math.round(Number(b.ratingCount))) : 0,
    lat: num(b.lat),
    lon: num(b.lon),
    source,
    sourceUrl: /^https:\/\/[^\s]+$/i.test(str(b.sourceUrl, 500)) ? str(b.sourceUrl, 500) : '',
    demo: b.demo === true || id.startsWith('gplace/demo_'),
    segment: segmentOf({ phone, email, website }),
  };
}

// Records search results (called by the search APIs). Best effort: a failure
// here never breaks the search itself.
// `by` ({ id, name, type: 'admin' | 'employee' }) is who ran the search: new
// businesses remember it, and every search is written to the finder log
// (Data Center → Records).
export async function recordResults(companyId, businesses, { area, category, keyword, by, demo, source = 'google' } = {}) {
  try {
    const rows = (businesses || []).map(clean).filter(Boolean).slice(0, 300);
    const who = finderActor(by);
    if (!rows.length) {
      await logSearch(companyId, { who, area, category, keyword, demo, source, results: 0, added: 0, skipped: 0 });
      return { added: 0, skipped: 0 };
    }
    const db = getCrmDb();
    const where = placeOf(area);
    const cat = categoryOf({ category, keyword });
    const refsList = rows.map((r) => col(companyId).doc(docId(r.businessId)));
    const existing = await db.getAll(...refsList);
    let added = 0;
    let skipped = 0;
    for (let i = 0; i < rows.length; i += 400) {
      const batch = db.batch();
      rows.slice(i, i + 400).forEach((r, k) => {
        const snap = existing[i + k];
        if (snap.exists) {
          // Already in the Data Center: skipped, so its first date stays.
          skipped += 1;
        } else {
          added += 1;
          batch.set(snap.ref, {
            ...r,
            city: where.city, locality: where.locality, area: str(area, 100),
            categoryKey: cat.categoryKey, category: cat.category, categories: [cat.category],
            status: 'new', leadId: null, seenCount: 1,
            foundById: who.id, foundByName: who.name, foundByType: who.type,
            emailCheckDue: Boolean(r.website && !r.email && !r.demo),
            firstSeenAt: FieldValue.serverTimestamp(), lastSeenAt: FieldValue.serverTimestamp(),
          });
        }
      });
      if (added) await batch.commit();
    }
    await logSearch(companyId, { who, area, category, keyword, demo, source, results: rows.length, added, skipped });
    return { added, skipped };
  } catch (err) {
    console.warn('[directory] could not record results:', err.message);
    return { added: 0, skipped: 0, error: true };
  }
}

export function finderActor(by) {
  const type = by?.type === 'employee' ? 'employee' : 'admin';
  return { id: str(by?.id, 128) || type, name: str(by?.name, 120) || (type === 'admin' ? 'Admin' : 'Employee'), type };
}

const finderLog = (cid) => refs.company(cid).collection('crmFinderLog');

// One row per search, for Data Center → Records. Best effort.
async function logSearch(companyId, { who, area, category, keyword, demo, source, results, added, skipped }) {
  try {
    const cat = categoryOf({ category, keyword });
    await finderLog(companyId).add({
      byId: who.id, byName: who.name, byType: who.type,
      area: str(area, 100), city: placeOf(area).city, category: cat.category, keyword: str(keyword, 60),
      source: SOURCES.includes(source) ? source : 'google', demo: demo === true, results, added, skipped,
      at: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn('[directory] could not log search:', err.message);
  }
}


// ---- employee side -----------------------------------------------------------

const HEX = /^[a-f0-9]{32}$/;
const STATUS_SET = new Set(LEAD_STATUSES.map((s) => s.value));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// What the employee panel may know about the setup: never the key or its hint.
export async function finderStatus(companyId) {
  const s = await getGoogleSettings(companyId);
  const reason = s.mode === 'off' ? 'not_setup' : !s.employeeAccess ? 'disabled' : null;
  return { available: !reason, reason, demo: s.mode === 'demo', usedToday: s.usedToday, dailyLimit: s.dailyLimit, categories: CATEGORIES };
}

// Where a Data Center business stands for this employee.
export function claimState(x, employeeId) {
  if (!x) return 'unknown';
  if (x.assignedTo === employeeId) return 'mine';
  if (x.assignedTo) return 'taken';
  if (x.leadId) return 'lead';
  return 'free';
}

export async function employeeSearch(companyId, body, { actor, employeeId }) {
  const st = await getGoogleSettings(companyId);
  if (st.mode === 'off') throw new CrmError(400, 'Find businesses is not set up yet. Ask your admin to add the Google Places key.', 'google_off');
  if (!st.employeeAccess) throw new CrmError(403, 'Your admin has turned off Find businesses for employees.', 'finder_disabled');
  const r = await searchGoogle(companyId, body);
  const directory = await recordResults(companyId, r.businesses, { area: r.query.area, category: r.query.category, keyword: r.query.keyword, by: actor, demo: r.demo });
  const snaps = r.businesses.length ? await getCrmDb().getAll(...r.businesses.map((b) => col(companyId).doc(docId(b.id)))) : [];
  // Built field by field so a full phone number can never slip through.
  const businesses = r.businesses.map((b, i) => {
    const s = snaps[i];
    const x = s?.exists ? s.data() : null;
    return {
      id: b.id,
      dirId: s?.exists ? s.id : null,
      name: b.name,
      type: b.type,
      ...phoneView(b.phone),
      hasPhone: Boolean(b.phone),
      email: b.email || '',
      website: b.website || '',
      address: b.address || '',
      rating: b.rating,
      ratingCount: b.ratingCount,
      demo: b.demo === true,
      sourceUrl: b.sourceUrl || '',
      state: claimState(x, employeeId),
      foundByMe: x?.foundById === employeeId,
    };
  });
  return {
    place: r.place,
    area: r.query.area,
    total: businesses.length,
    businesses,
    nextPageToken: r.nextPageToken,
    demo: r.demo,
    usage: r.usage,
    directory,
  };
}

const checkIds = (ids, max) => {
  if (!Array.isArray(ids) || !ids.length) throw badRequest('Choose at least one business');
  if (ids.length > max) throw badRequest(`Up to ${max} at a time`);
  const out = [...new Set(ids.map((x) => String(x)))];
  if (out.some((x) => !HEX.test(x))) throw badRequest('A business id is not valid');
  return out;
};

// "Add to my leads": takes free businesses (not given to anyone, not a lead
// yet) for this employee and makes each one a lead assigned to them.
export async function claimEntries(companyId, ids, { employeeId, employee, actor }) {
  const list = checkIds(ids, 100);
  const db = getCrmDb();
  const out = { claimed: 0, alreadyMine: 0, unavailable: 0, leadsCreated: 0, errors: [] };
  for (const id of list) {
    const ref = col(companyId).doc(id);
    let state;
    try {
      state = await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        if (!s.exists) return 'unknown';
        const st = claimState(s.data(), employeeId);
        if (st === 'free') {
          tx.update(ref, { assignedTo: employeeId, assignedToName: employee.name || '', assignedAt: FieldValue.serverTimestamp(), assignedTaskId: null, claimedBy: employeeId });
        }
        return st;
      });
    } catch (err) {
      out.errors.push(err.message);
      continue;
    }
    if (state === 'mine') out.alreadyMine += 1;
    if (state !== 'free' && state !== 'mine') { out.unavailable += 1; continue; }
    if (state === 'free') out.claimed += 1;
    const fresh = await ref.get();
    if (fresh.get('leadId')) continue;
    try {
      const r = await syncLead(companyId, fresh, { status: 'new', reason: '', email: '' }, actor, employee);
      if (r === 'created') { out.leadsCreated += 1; await ref.update({ status: 'new' }); }
    } catch (err) {
      out.errors.push(`${fresh.get('name') || id}: ${err.message}`);
    }
  }
  out.errors = out.errors.slice(0, 20);
  return out;
}

// My Data Center: businesses I found or was given. Full numbers never leave
// the server; the admin sees them in their own Data Center.
export async function listMyDataCenter(companyId, employeeId) {
  const [given, found] = await Promise.all([
    col(companyId).where('assignedTo', '==', employeeId).limit(2000).get(),
    col(companyId).where('foundById', '==', employeeId).limit(2000).get(),
  ]);
  const byId = new Map();
  [...given.docs, ...found.docs].forEach((d) => byId.set(d.id, d));
  const docs = [...byId.values()];
  const rows = await rowsWithLeads(companyId, employeeId, docs);
  const items = rows.map((row, i) => {
    const x = docs[i].data();
    const state = claimState(x, employeeId);
    return {
      ...row,
      category: x.category || '',
      source: x.source || 'google',
      demo: x.demo === true,
      foundByMe: x.foundById === employeeId,
      state,
      editable: state === 'mine' || (state === 'free' && x.foundById === employeeId),
      fromTask: Boolean(x.assignedTo === employeeId && x.assignedTaskId),
      firstSeenAt: toIso(x.firstSeenAt),
      assignedAt: x.assignedTo === employeeId ? toIso(x.assignedAt) : null,
    };
  }).sort((a, b) => String(b.assignedAt || b.firstSeenAt).localeCompare(String(a.assignedAt || a.firstSeenAt)));
  return { items, statuses: LEAD_STATUSES, truncated: given.size >= 2000 || found.size >= 2000 };
}

// Saves status / note / email for my businesses. Anything other than "New"
// becomes (or updates) a lead assigned to me, as in a task sheet.
export async function saveMyDataCenter(companyId, employeeId, rows, { actor, employee }) {
  if (!Array.isArray(rows) || !rows.length) throw badRequest('Nothing to save');
  if (rows.length > 200) throw badRequest('Too many rows');
  const clean = rows.map((r) => {
    const id = String(r?.id || '');
    if (!HEX.test(id)) throw badRequest('A business id is not valid');
    if (!STATUS_SET.has(r.status)) throw badRequest('Choose a valid status');
    const email = str(r.email, 254).toLowerCase();
    if (email && !EMAIL.test(email)) throw badRequest(`"${email}" is not a valid email`);
    return { id, status: r.status, reason: str(r.reason, 500), email };
  });
  const entries = await getCrmDb().getAll(...clean.map((r) => col(companyId).doc(r.id)));
  const summary = { saved: 0, leadsCreated: 0, leadsUpdated: 0, errors: [] };
  for (let i = 0; i < clean.length; i += 1) {
    const row = clean[i];
    let entry = entries[i];
    if (!entry.exists) continue;
    const d = entry.data();
    const state = claimState(d, employeeId);
    if (!(state === 'mine' || (state === 'free' && d.foundById === employeeId))) {
      summary.errors.push(`${d.name || row.id}: not yours to update`);
      continue;
    }
    const changed = (d.followStatus || 'new') !== row.status || (d.followReason || '') !== row.reason || (row.email && row.email !== (d.email || ''));
    if (!changed) continue;
    try {
      if (state === 'free') {
        await entry.ref.update({ assignedTo: employeeId, assignedToName: employee.name || '', assignedAt: FieldValue.serverTimestamp(), assignedTaskId: null, claimedBy: employeeId });
        entry = await entry.ref.get();
      }
      if (row.status !== 'new' || d.leadId) {
        const r = await syncLead(companyId, entry, row, actor, employee);
        if (r === 'created') summary.leadsCreated += 1;
        if (r === 'updated') summary.leadsUpdated += 1;
      }
      const update = { followStatus: row.status, followReason: row.reason, followBy: employeeId, followUpdatedAt: FieldValue.serverTimestamp() };
      if (row.email && row.email !== d.email) Object.assign(update, { email: row.email, emailSource: 'employee' });
      await entry.ref.update(update);
      summary.saved += 1;
    } catch (err) {
      summary.errors.push(`${d.name || row.id}: ${err.message}`);
    }
  }
  summary.errors = summary.errors.slice(0, 20);
  return summary;
}
