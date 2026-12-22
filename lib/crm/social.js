// Social posting for employees the admin has allowed (Lead settings →
// Employee permissions → Social media posting). Copied from the admin panel's
// lib/crm/social.js: posting, images and posts only. Connecting or removing
// accounts and Ads stay in the admin panel. Page tokens are never sent to the
// browser.
import crypto from 'crypto';
import { refs, getCrmDb, FieldValue, Timestamp, toIso } from './firestore';
import { badRequest, notFound, forbidden, CrmError } from './errors';
import { openSecret } from '../auth/secrets';
import { requireEmployee } from './employeeAuth';

export const GRAPH = () => (process.env.META_GRAPH_URL || 'https://graph.facebook.com/v21.0').replace(/\/+$/, '');

const accounts = (cid) => refs.company(cid).collection('crmSocialAccounts');
const posts = (cid) => refs.company(cid).collection('crmSocialPosts');
const media = () => getCrmDb().collection('crmSocialMedia');

// ---- Access ----------------------------------------------------------------

export async function hasSocialAccess(companyId, employeeId) {
  const snap = await refs.settings(companyId).get();
  const list = (snap.exists && snap.get('socialEmployees')) || [];
  return Array.isArray(list) && list.includes(employeeId);
}

export async function requireSocialEmployee(req) {
  const ctx = await requireEmployee(req);
  if (!(await hasSocialAccess(ctx.companyId, ctx.employeeId))) {
    throw forbidden('Your admin has not given you social media access.');
  }
  return ctx;
}

// ---- Graph API -------------------------------------------------------------

export async function graph(method, path, params = {}, { timeoutMs = 15000 } = {}) {
  const url = new URL(`${GRAPH()}/${String(path).replace(/^\/+/, '')}`);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    if (method === 'GET') url.searchParams.set(k, String(v)); else body.set(k, String(v));
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      signal: ctrl.signal,
      headers: method === 'GET' ? undefined : { 'content-type': 'application/x-www-form-urlencoded' },
      body: method === 'GET' ? undefined : body,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      const msg = json?.error?.error_user_msg || json?.error?.message || `HTTP ${res.status}`;
      throw new CrmError(502, `Facebook: ${msg}`, 'meta_error');
    }
    return json;
  } catch (err) {
    if (err instanceof CrmError) throw err;
    throw new CrmError(502, `Facebook could not be reached (${err.name === 'AbortError' ? 'timeout' : err.message})`, 'meta_unreachable');
  } finally {
    clearTimeout(timer);
  }
}

export function serializeAccount(snap) {
  const d = snap.data() || {};
  return {
    id: snap.id,
    pageId: d.pageId,
    name: d.name,
    picture: d.picture || null,
    instagram: d.instagram || null,
    connectedAt: toIso(d.connectedAt),
  };
}

export async function listAccounts(companyId) {
  const snap = await accounts(companyId).limit(100).get();
  return snap.docs.map(serializeAccount);
}

// ---- Media (images) --------------------------------------------------------

const MAX_IMAGE_BYTES = 900 * 1024; // fits in one Firestore document
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' };

export async function saveImage(companyId, dataUrl) {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw badRequest('Upload a JPEG or PNG image');
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length) throw badRequest('The image is empty');
  if (bytes.length > MAX_IMAGE_BYTES) throw badRequest('The image is too large (max 900 KB after compression)');
  // Check the real file type, not just the label.
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng = bytes.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!(isJpeg && m[1] === 'image/jpeg') && !(isPng && m[1] === 'image/png')) throw badRequest('The file is not a valid JPEG or PNG image');
  const id = crypto.randomBytes(18).toString('base64url');
  await media().doc(id).set({ companyId, contentType: m[1], bytes, size: bytes.length, createdAt: FieldValue.serverTimestamp() });
  return { id, ext: IMAGE_TYPES[m[1]] };
}

export async function readImage(id) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(String(id || ''))) return null;
  const snap = await media().doc(id).get();
  return snap.exists ? { bytes: snap.get('bytes'), contentType: snap.get('contentType') } : null;
}

export const imageUrl = (baseUrl, id, ext = 'jpg') => `${baseUrl}/api/public/media/${id}.${ext}`;

// ---- Posting ---------------------------------------------------------------
//
// Types: "post" (text / link / image / video), "reel" (video) and "story"
// (image or video), for Facebook Pages and Instagram.

export const POST_TYPES = ['post', 'reel', 'story'];
const ID_RE = /^[A-Za-z0-9_-]{20,40}$/;

export function sanitizePost(b = {}) {
  const type = POST_TYPES.includes(b.type) ? b.type : 'post';
  const message = String(b.message || '').replace(/\r\n/g, '\n').trim().slice(0, 5000);
  const link = String(b.link || '').trim();
  if (link && !/^https?:\/\/[^\s]+$/i.test(link)) throw badRequest('Link must start with http:// or https://');
  const mediaId = b.mediaId ? String(b.mediaId) : null;
  if (mediaId && !ID_RE.test(mediaId)) throw badRequest('Image is not valid');
  const videoId = b.videoId ? String(b.videoId) : null;
  if (videoId && !ID_RE.test(videoId)) throw badRequest('Video is not valid');
  if (mediaId && videoId) throw badRequest('Use either an image or a video, not both');
  const mediaExt = b.mediaExt === 'png' ? 'png' : 'jpg';
  const targets = Array.isArray(b.targets) ? b.targets.slice(0, 20).map((t) => ({ accountId: String(t.accountId || '').slice(0, 64), network: t.network })) : [];
  if (!targets.length) throw badRequest('Choose at least one Page or Instagram account');
  if (targets.some((t) => !t.accountId || !['facebook', 'instagram'].includes(t.network))) throw badRequest('A selected account is not valid');
  if (type === 'reel' && !videoId) throw badRequest('A Reel needs a video');
  if (type === 'story' && !mediaId && !videoId) throw badRequest('A Story needs an image or a video');
  if (type === 'post' && !message && !mediaId && !videoId && !link) throw badRequest('Write something or add an image or video');
  if (type === 'post' && targets.some((t) => t.network === 'instagram') && !mediaId && !videoId) throw badRequest('Instagram posts need an image or a video');
  let scheduleAt = null;
  if (b.scheduleAt) {
    const ms = Date.parse(b.scheduleAt);
    if (Number.isNaN(ms)) throw badRequest('Schedule time is not valid');
    if (type !== 'post') throw badRequest('Reels and Stories are published immediately');
    // Facebook accepts 10 minutes to 30 days ahead.
    if (ms < Date.now() + 10 * 60 * 1000) throw badRequest('Schedule at least 10 minutes ahead');
    if (ms > Date.now() + 29 * 24 * 3600 * 1000) throw badRequest('Schedule at most 29 days ahead');
    if (targets.some((t) => t.network === 'instagram')) throw badRequest('Instagram posts are published immediately; schedule only Facebook posts');
    scheduleAt = ms;
  }
  return { type, message, link, mediaId, mediaExt, videoId, targets, scheduleAt };
}

// Facebook's resumable upload endpoint, fed with a file URL (no bytes pass through us).
async function ruploadFromUrl(uploadUrl, token, fileUrl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(uploadUrl, { method: 'POST', signal: ctrl.signal, headers: { Authorization: `OAuth ${token}`, file_url: fileUrl } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false || json.error) throw new CrmError(502, `Facebook: ${json?.error?.message || json?.debug_info?.message || `video upload failed (HTTP ${res.status})`}`, 'meta_error');
  } finally {
    clearTimeout(timer);
  }
}

async function facebookVideoUpload(edge, acct, token, fileUrl) {
  const start = await graph('POST', `${acct.pageId}/${edge}`, { access_token: token, upload_phase: 'start' });
  await ruploadFromUrl(start.upload_url, token, fileUrl);
  return start.video_id;
}

async function publishFacebook(acct, token, post, m) {
  const caption = [post.message, post.link].filter(Boolean).join('\n\n');
  if (post.type === 'reel') {
    const videoId = await facebookVideoUpload('video_reels', acct, token, m.videoUrl);
    await graph('POST', `${acct.pageId}/video_reels`, { access_token: token, upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: caption || undefined });
    return { id: videoId, url: `https://www.facebook.com/reel/${videoId}` };
  }
  if (post.type === 'story') {
    if (m.videoUrl) {
      const videoId = await facebookVideoUpload('video_stories', acct, token, m.videoUrl);
      const r = await graph('POST', `${acct.pageId}/video_stories`, { access_token: token, upload_phase: 'finish', video_id: videoId });
      return { id: r.post_id || videoId, url: `https://www.facebook.com/${acct.pageId}` };
    }
    const photo = await graph('POST', `${acct.pageId}/photos`, { access_token: token, url: m.imageUrl, published: 'false' });
    const r = await graph('POST', `${acct.pageId}/photo_stories`, { access_token: token, photo_id: photo.id });
    return { id: r.post_id || photo.id, url: `https://www.facebook.com/${acct.pageId}` };
  }
  const schedule = post.scheduleAt ? { published: 'false', scheduled_publish_time: Math.floor(post.scheduleAt / 1000) } : {};
  if (m.videoUrl) {
    const r = await graph('POST', `${acct.pageId}/videos`, { access_token: token, file_url: m.videoUrl, description: caption || undefined, ...schedule }, { timeoutMs: 60000 });
    return { id: r.id, url: `https://www.facebook.com/${acct.pageId}/videos/${r.id}` };
  }
  if (m.imageUrl) {
    const r = await graph('POST', `${acct.pageId}/photos`, { access_token: token, url: m.imageUrl, caption, ...schedule });
    const id = r.post_id || r.id;
    return { id, url: `https://www.facebook.com/${id}` };
  }
  const r = await graph('POST', `${acct.pageId}/feed`, { access_token: token, message: post.message || undefined, link: post.link || undefined, ...schedule });
  return { id: r.id, url: `https://www.facebook.com/${r.id}` };
}

async function igFinish(igId, token, containerId) {
  const r = await graph('POST', `${igId}/media_publish`, { access_token: token, creation_id: containerId });
  let url = null;
  try { url = (await graph('GET', r.id, { access_token: token, fields: 'permalink' })).permalink || null; } catch { /* optional */ }
  return { id: r.id, url };
}

// Images are ready within seconds; videos can take minutes, so they are
// returned as "pending" and finished later by checkPost().
async function publishInstagram(acct, token, post, m) {
  if (!acct.instagram?.id) throw badRequest('This Page has no linked Instagram business account');
  const ig = acct.instagram.id;
  const caption = [post.message, post.link].filter(Boolean).join('\n\n').slice(0, 2200);
  const params = { access_token: token };
  if (post.type === 'story') {
    params.media_type = 'STORIES';
    if (m.videoUrl) params.video_url = m.videoUrl; else params.image_url = m.imageUrl;
  } else if (m.videoUrl) {
    Object.assign(params, { media_type: 'REELS', video_url: m.videoUrl, caption, share_to_feed: 'true' });
  } else {
    Object.assign(params, { image_url: m.imageUrl, caption });
  }
  const container = await graph('POST', `${ig}/media`, params);
  if (m.videoUrl) return { pending: true, containerId: container.id };
  for (let i = 0; i < 20; i += 1) {
    const s = await graph('GET', container.id, { access_token: token, fields: 'status_code' });
    if (s.status_code === 'FINISHED' || !s.status_code) break;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new CrmError(502, 'Instagram could not process the image (use a JPEG between 4:5 and 1.91:1)', 'ig_media_error');
    await new Promise((r) => setTimeout(r, Number(process.env.IG_POLL_MS || 1000)));
  }
  return igFinish(ig, token, container.id);
}

function postStatus(results, scheduled) {
  const ok = results.filter((r) => r.ok).length;
  if (results.some((r) => r.pending)) return 'processing';
  if (ok === results.length) return scheduled ? 'scheduled' : 'published';
  return ok ? 'partial' : 'failed';
}

export async function createPost(companyId, body, actor, baseUrl) {
  const post = sanitizePost(body);
  const m = {};
  if (post.mediaId) {
    const img = await media().doc(post.mediaId).get();
    if (!img.exists || img.get('companyId') !== companyId) throw badRequest('Image not found; upload it again');
    m.imageUrl = imageUrl(baseUrl, post.mediaId, post.mediaExt);
  }
  if (post.videoId) {
    const { videoReadUrl } = await import('./socialVideo');
    m.videoUrl = await videoReadUrl(companyId, post.videoId);
  }
  const accountSnaps = new Map();
  for (const t of post.targets) {
    if (!accountSnaps.has(t.accountId)) {
      const s = await accounts(companyId).doc(t.accountId).get();
      if (!s.exists) throw badRequest('A selected account is no longer connected');
      accountSnaps.set(t.accountId, s);
    }
  }
  const results = await Promise.all(post.targets.map(async (t) => {
    const acct = accountSnaps.get(t.accountId).data();
    const label = t.network === 'instagram' ? `@${acct.instagram?.username || 'instagram'}` : acct.name;
    try {
      const token = openSecret(acct.tokenEnc);
      const r = t.network === 'instagram' ? await publishInstagram(acct, token, post, m) : await publishFacebook(acct, token, post, m);
      if (r.pending) return { ...t, label, ok: false, pending: true, containerId: r.containerId };
      return { ...t, label, ok: true, postId: r.id, url: r.url };
    } catch (err) {
      return { ...t, label, ok: false, error: err instanceof CrmError ? err.message : 'Publishing failed' };
    }
  }));
  const ref = posts(companyId).doc();
  await ref.set({
    type: post.type, message: post.message, link: post.link,
    mediaId: post.mediaId, mediaExt: post.mediaExt, videoId: post.videoId,
    results,
    status: postStatus(results, post.scheduleAt),
    scheduledAt: post.scheduleAt ? Timestamp.fromMillis(post.scheduleAt) : null,
    createdBy: { type: actor.type, id: actor.id, name: actor.name },
    createdAt: FieldValue.serverTimestamp(),
  });
  return serializePost(await ref.get(), baseUrl);
}

// Finishes Instagram videos once Instagram has processed them.
export async function checkPost(companyId, postId, baseUrl) {
  const ref = posts(companyId).doc(String(postId).slice(0, 64));
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Post not found');
  const d = snap.data();
  if (!(d.results || []).some((r) => r.pending)) return serializePost(snap, baseUrl);
  const results = await Promise.all(d.results.map(async (r) => {
    if (!r.pending) return r;
    try {
      const acct = (await accounts(companyId).doc(r.accountId).get()).data();
      if (!acct) return { ...r, pending: false, error: 'Account was disconnected' };
      const token = openSecret(acct.tokenEnc);
      const s = await graph('GET', r.containerId, { access_token: token, fields: 'status_code' });
      if (s.status_code === 'IN_PROGRESS') return r;
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') {
        return { ...r, pending: false, error: 'Instagram could not process the video (MP4/MOV, H.264, 3-90 s for Reels, 9:16 recommended)' };
      }
      const done = await igFinish(acct.instagram.id, token, r.containerId);
      return { ...r, pending: false, ok: true, postId: done.id, url: done.url };
    } catch (err) {
      return { ...r, pending: false, error: err instanceof CrmError ? err.message : 'Publishing failed' };
    }
  }));
  await ref.update({ results, status: postStatus(results, d.scheduledAt) });
  return serializePost(await ref.get(), baseUrl);
}

export function serializePost(snap, baseUrl) {
  const d = snap.data() || {};
  return {
    id: snap.id,
    type: d.type || 'post',
    message: d.message || '',
    link: d.link || '',
    imageUrl: d.mediaId && baseUrl ? imageUrl(baseUrl, d.mediaId, d.mediaExt) : null,
    hasVideo: Boolean(d.videoId),
    results: (d.results || []).map(({ containerId, ...r }) => r),
    status: d.status,
    scheduledAt: toIso(d.scheduledAt),
    createdAt: toIso(d.createdAt),
    createdBy: d.createdBy?.name || '',
  };
}

export async function listPosts(companyId, baseUrl) {
  const snap = await posts(companyId).orderBy('createdAt', 'desc').limit(50).get();
  return snap.docs.map((d) => serializePost(d, baseUrl));
}

// Public address of this panel, used in image links Facebook downloads.
export function publicBaseUrl(req) {
  if (process.env.EMPLOYEE_PUBLIC_URL) return process.env.EMPLOYEE_PUBLIC_URL.replace(/\/+$/, '');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const local = /^(localhost|127\.)/.test(host);
  const proto = String(req.headers['x-forwarded-proto'] || (local ? 'http' : 'https')).split(',')[0].trim();
  return `${proto}://${host}`;
}
