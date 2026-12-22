// Video files for Reels / Stories / video posts. They are too large to pass
// through the server, so the browser uploads them straight to the admin
// project's Cloud Storage bucket with a short-lived signed URL. Facebook and
// Instagram then download them through another signed (read) URL.
import crypto from 'crypto';
import { getApps } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { getCrmDb, FieldValue } from './firestore';
import { badRequest, CrmError } from './errors';

export const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
export const MAX_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB (Instagram Reels limit)

const media = () => getCrmDb().collection('crmSocialMedia');

function bucket() {
  getCrmDb(); // makes sure the admin app exists
  const app = getApps().find((a) => a.name === 'crm-admin-db');
  const name = process.env.SOCIAL_STORAGE_BUCKET || `${app.options.projectId}.firebasestorage.app`;
  return getStorage(app).bucket(name);
}

// Lets the browser PUT files to the bucket from the admin site (best effort,
// once per server instance). Without it the upload fails with a CORS error.
const corsDone = new Set();
async function ensureCors(origin) {
  if (!origin || corsDone.has(origin) || process.env.SOCIAL_STORAGE_CORS === 'off') return;
  try {
    const b = bucket();
    const work = (async () => {
      const [meta] = await b.getMetadata();
      const cors = Array.isArray(meta.cors) ? meta.cors : [];
      if (cors.some((c) => (c.origin || []).includes(origin) && (c.method || []).includes('PUT'))) return;
      await b.setCorsConfiguration([...cors, { origin: [origin], method: ['PUT', 'GET', 'HEAD'], responseHeader: ['Content-Type'], maxAgeSeconds: 3600 }]);
    })();
    await Promise.race([work, new Promise((r) => setTimeout(r, 6000))]);
    corsDone.add(origin);
  } catch (err) {
    console.warn('[social] could not set storage CORS:', String(err.message || err).slice(0, 160));
  }
}

export async function createVideoUpload(companyId, { contentType, size }, origin) {
  const ext = VIDEO_TYPES[contentType];
  if (!ext) throw badRequest('Upload an MP4 or MOV video');
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) throw badRequest('Video size is missing');
  if (bytes > MAX_VIDEO_BYTES) throw badRequest('Video is too large (max 1 GB)');
  const id = crypto.randomBytes(18).toString('base64url');
  const path = `social/${companyId.replace(/[^A-Za-z0-9_-]/g, '_')}/${id}.${ext}`;
  await ensureCors(origin);
  let uploadUrl;
  try {
    [uploadUrl] = await bucket().file(path).getSignedUrl({ version: 'v4', action: 'write', expires: Date.now() + 30 * 60 * 1000, contentType });
  } catch (err) {
    throw new CrmError(500, `Video storage is not available (${String(err.message || err).slice(0, 120)}). Enable Firebase Storage in the admin Firebase project.`, 'storage_unavailable');
  }
  await media().doc(id).set({ companyId, kind: 'video', path, contentType, size: bytes, createdAt: FieldValue.serverTimestamp() });
  return { videoId: id, uploadUrl, contentType };
}

// Signed download link for Facebook / Instagram (valid 2 days).
export async function videoReadUrl(companyId, videoId) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(String(videoId || ''))) throw badRequest('Video is not valid');
  const snap = await media().doc(videoId).get();
  if (!snap.exists || snap.get('companyId') !== companyId || snap.get('kind') !== 'video') throw badRequest('Video not found; upload it again');
  const [url] = await bucket().file(snap.get('path')).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 2 * 24 * 3600 * 1000 });
  return url;
}
