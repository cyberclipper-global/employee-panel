// Attachments for emails employees send (screenshots and PDFs of their
// findings). The browser uploads each file once; sends then refer to it by id.
// Files are kept in the CRM database in pieces of up to 700 KB (a Firestore
// document holds at most 1 MB), only for the employee who uploaded them.
import crypto from 'crypto';
import { refs, getCrmDb, FieldValue } from './firestore';
import { badRequest } from './errors';

export const ATTACH_TYPES = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_FILES = 5;
export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const PART = 700 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{20,40}$/;

const col = (cid) => refs.company(cid).collection('crmEmailAttachments');

// The real file type, read from the first bytes (not the name or label).
function sniff(bytes) {
  if (bytes.slice(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (bytes.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.slice(0, 4).toString('latin1') === 'RIFF' && bytes.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function cleanName(name, type) {
  const ext = ATTACH_TYPES[type];
  const base = String(name || '').split(/[\\/]/).pop()
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'attachment';
  return `${base}.${ext}`;
}

// { name, dataUrl } -> { id, name, size, contentType }
export async function saveAttachment(companyId, employeeId, { name, dataUrl } = {}) {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ''));
  if (!m) throw badRequest('Attach a PDF or an image (PNG, JPG or WebP)');
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length) throw badRequest('The file is empty');
  if (bytes.length > MAX_FILE_BYTES) throw badRequest('The file is too large (max 3 MB)');
  const type = sniff(bytes);
  if (!type) throw badRequest('Only PDF, PNG, JPG and WebP files can be attached');
  const id = crypto.randomBytes(18).toString('base64url');
  const ref = col(companyId).doc(id);
  const parts = Math.ceil(bytes.length / PART);
  const batch = getCrmDb().batch();
  for (let i = 0; i < parts; i += 1) {
    batch.set(ref.collection('parts').doc(String(i)), { bytes: bytes.subarray(i * PART, (i + 1) * PART) });
  }
  const meta = { employeeId, name: cleanName(name, type), contentType: type, size: bytes.length, parts };
  batch.set(ref, { ...meta, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { id, name: meta.name, size: meta.size, contentType: type };
}

// Checks the ids (this employee's files, limits) without loading the bytes.
export async function checkAttachments(companyId, employeeId, ids) {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids)) throw badRequest('Attachments are not valid');
  const list = [...new Set(ids.map(String))];
  if (!list.length) return [];
  if (list.length > MAX_FILES) throw badRequest(`Up to ${MAX_FILES} attachments`);
  if (list.some((id) => !ID_RE.test(id))) throw badRequest('Attachments are not valid');
  const snaps = await getCrmDb().getAll(...list.map((id) => col(companyId).doc(id)));
  if (snaps.some((s) => !s.exists || s.get('employeeId') !== employeeId)) throw badRequest('An attachment was not found; attach it again');
  const total = snaps.reduce((n, s) => n + (s.get('size') || 0), 0);
  if (total > MAX_TOTAL_BYTES) throw badRequest('Attachments are too large together (max 10 MB)');
  return snaps.map((s) => ({ id: s.id, name: s.get('name'), size: s.get('size'), contentType: s.get('contentType'), parts: s.get('parts') || 1 }));
}

// Loads the files for sending (nodemailer attachments).
export async function loadAttachments(companyId, employeeId, ids) {
  const metas = await checkAttachments(companyId, employeeId, ids);
  return Promise.all(metas.map(async (a) => {
    const parts = await col(companyId).doc(a.id).collection('parts').get();
    const content = Buffer.concat(parts.docs
      .sort((x, y) => Number(x.id) - Number(y.id))
      .map((p) => Buffer.from(p.get('bytes'))));
    if (content.length !== a.size) throw badRequest('An attachment could not be read; attach it again');
    return { filename: a.name, content, contentType: a.contentType };
  }));
}

export const attachmentNames = (files) => files.map((f) => f.filename).join(', ');
