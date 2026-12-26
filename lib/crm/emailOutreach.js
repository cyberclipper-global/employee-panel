// Email from the employee panel: one email from the lead sheet, or an email
// campaign to the employee's own leads in one click.
//
// Every email gets Reply-To: mailbox+crm-<code>@domain. The admin panel reads
// that mailbox (Lead Inbox → Hot leads → Email replies): a reply makes the lead
// Hot there and here. The code is stored in crmReplyTokens (server-only), the
// same collection the admin panel uses for its own emails.
import crypto from 'crypto';
import { getCrmDb, refs, FieldValue } from './firestore';
import { addActivity } from './leads';
import { badRequest, forbidden, notFound, CrmError } from './errors';
import { LEAD_STATUSES, LEAD_PRIORITIES } from './constants';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CHUNK = 25; // emails per request
export const MAX_CAMPAIGN = 500; // Gmail allows about 500 emails a day
const campaigns = (cid) => refs.company(cid).collection('crmEmailCampaigns');
const tokens = () => getCrmDb().collection('crmReplyTokens');

export const smtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

function tagSecret() {
  return process.env.CRM_UNSUBSCRIBE_SECRET || process.env.AUTH_SESSION_SECRET || process.env.SESSION_SECRET || process.env.INTERNAL_API_SECRET || '';
}

function mailboxAddress() {
  const a = String(process.env.IMAP_USER || process.env.SMTP_USER || process.env.CRM_FROM_EMAIL || '').trim();
  return /^[^\s@+]+@[^\s@]+\.[^\s@]+$/.test(a) ? a : null;
}

// Reply-To for an email to a lead. Never fails the send.
export async function replyToFor(companyId, leadId, email, sentBy) {
  const box = mailboxAddress();
  if (!box || process.env.CRM_REPLY_TAG === '0') return undefined;
  const s = tagSecret();
  const token = s
    ? crypto.createHmac('sha256', s).update(`emp-tok:${companyId}:${leadId}`).digest('hex').slice(0, 16)
    : crypto.randomBytes(8).toString('hex');
  try {
    await tokens().doc(token).set({ companyId, leadId, email: String(email || '').toLowerCase().slice(0, 254) || null, lastSentAt: FieldValue.serverTimestamp(), sentBy: sentBy || null }, { merge: true });
  } catch (err) {
    console.warn('[email] reply tag not saved:', err.message);
    return undefined;
  }
  const [local, domain] = box.split('@');
  return `${local}+crm-${token}@${domain}`;
}

export const renderVars = (text, vars) => String(text || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, k) => (vars[k.toLowerCase()] ?? ''));
const str = (v, max) => String(v ?? '').trim().slice(0, max);

async function companyName(companyId) {
  const s = await refs.company(companyId).get();
  const d = s.exists ? s.data() : {};
  return d.company || d.companyName || d.name || '';
}

// Email test mode (admin: Automation → Email sequence): send to the test address.
export async function testRecipient(companyId) {
  const s = await refs.settings(companyId).get();
  return String((s.exists && s.get('emailSequence.testRecipient')) || '');
}

export async function emailTemplates(companyId) {
  const tpl = await refs.company(companyId).collection('crmEmailTemplates').limit(100).get();
  return tpl.docs.map((t) => ({ id: t.id, name: t.get('name') || 'Template', subject: t.get('subject') || '', body: t.get('body') || '' })).sort((a, b) => a.name.localeCompare(b.name));
}

function cleanFilters(f = {}) {
  const out = {};
  if (f.status && LEAD_STATUSES.some((s) => s.value === f.status)) out.status = f.status;
  if (f.priority && LEAD_PRIORITIES.some((p) => p.value === f.priority)) out.priority = f.priority;
  return out;
}

function audienceQuery(companyId, employeeId, filters) {
  let q = refs.leads(companyId).where('assignedTo', '==', employeeId);
  for (const [k, v] of Object.entries(filters)) q = q.where(k, '==', v);
  return q;
}
const canEmail = (d) => d.email && EMAIL.test(d.email) && d.emailOptOut !== true;

// How many of the employee's leads (matching the filters) can be emailed.
export async function emailAudience(companyId, employeeId, rawFilters) {
  const filters = cleanFilters(rawFilters);
  const snap = await audienceQuery(companyId, employeeId, filters).select('email', 'emailOptOut').limit(2000).get();
  const withEmail = snap.docs.filter((d) => canEmail(d.data())).length;
  return { filters, total: snap.size, withEmail, max: MAX_CAMPAIGN, configured: smtpConfigured(), testRecipient: Boolean(await testRecipient(companyId)) };
}

// Creates the campaign (shown in the admin's Email campaigns, "by <employee>").
export async function startEmployeeCampaign(companyId, session, body = {}) {
  if (!smtpConfigured()) throw new CrmError(503, 'Email is not set up yet. Ask your admin to set the SMTP settings.', 'email_not_configured');
  const subject = str(body.subject, 200);
  const text = String(body.body || '').replace(/\r\n/g, '\n').trim().slice(0, 20000);
  if (!subject) throw badRequest('Write a subject.');
  if (!text) throw badRequest('Write a message.');
  const { filters, withEmail } = await emailAudience(companyId, session.employeeId, body.filters);
  if (!withEmail) throw badRequest('None of these leads has an email address.');
  const { checkAttachments } = await import('./emailAttachments');
  const files = await checkAttachments(companyId, session.employeeId, body.attachmentIds);
  const ref = campaigns(companyId).doc();
  await ref.set({
    name: str(body.name, 120) || `${session.employee.name}: ${subject}`.slice(0, 120),
    subject,
    body: text,
    filters,
    attachmentIds: files.map((f) => f.id),
    attachmentNames: files.map((f) => f.name),
    // Never picked up by the admin's campaign sender: no audience of its own.
    status: 'sent',
    manualOnly: true,
    manualEmails: [],
    byEmployee: { id: session.employeeId, name: session.employee.name || '' },
    audience: Math.min(withEmail, MAX_CAMPAIGN),
    sent: 0,
    skipped: 0,
    failed: 0,
    cursor: null,
    createdAt: FieldValue.serverTimestamp(),
    startedAt: FieldValue.serverTimestamp(),
    finishedAt: null,
  });
  return { campaignId: ref.id, audience: Math.min(withEmail, MAX_CAMPAIGN) };
}

// Sends the next few emails of an employee campaign. Call until done.
export async function sendEmployeeCampaignChunk(companyId, session, campaignId) {
  const ref = campaigns(companyId).doc(String(campaignId || '').slice(0, 128) || 'x');
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Campaign not found');
  const c = snap.data();
  if (c.byEmployee?.id !== session.employeeId) throw forbidden('This is not your campaign');
  if (c.finishedAt) return { done: true, sent: c.sent, skipped: c.skipped, failed: c.failed, audience: c.audience };
  const [company, testTo] = await Promise.all([companyName(companyId), testRecipient(companyId)]);
  // Emails with attachments are bigger and slower to send: fewer per request.
  const chunk = c.attachmentIds?.length ? 8 : CHUNK;
  let q = audienceQuery(companyId, session.employeeId, c.filters || {}).orderBy('__name__').limit(chunk);
  if (c.cursor) q = q.startAfter(refs.lead(companyId, c.cursor));
  const page = await q.get();
  let { sent = 0, skipped = 0, failed = 0 } = c;
  const { sendMail, escapeHtml } = await import('../auth/mailer');
  const { loadAttachments } = await import('./emailAttachments');
  const attachments = page.size ? await loadAttachments(companyId, session.employeeId, c.attachmentIds || []) : [];
  const batch = getCrmDb().batch();
  let wrote = false;
  for (const doc of page.docs) {
    const d = doc.data();
    if (!canEmail(d) || sent >= c.audience || (testTo && sent >= 10)) { skipped += 1; continue; }
    const name = d.fullName || d.companyName || '';
    const vars = { name, first_name: String(name).split(' ')[0], company, product: d.product || '', employee: session.employee.name || '' };
    const subject = renderVars(c.subject, vars).trim().slice(0, 200);
    const text = renderVars(c.body, vars).trim();
    try {
      await sendMail({
        to: testTo || d.email,
        subject: testTo ? `[TEST → ${d.email}] ${subject}` : subject,
        text: `${text}\n\n—\nReply STOP if you do not want these emails.`,
        html: `${escapeHtml(text).replace(/\n/g, '<br>')}<hr style="margin-top:24px;border:none;border-top:1px solid #ddd"><p style="font-size:12px;color:#888">Reply STOP if you do not want these emails.</p>`,
        replyTo: await replyToFor(companyId, doc.id, d.email, session.employeeId),
        attachments,
      });
      sent += 1;
      batch.update(doc.ref, { lastEmailedAt: FieldValue.serverTimestamp(), lastContactedAt: FieldValue.serverTimestamp() });
      addActivity(batch, companyId, doc.id, { type: 'email_sent', description: `Email campaign "${c.name}" sent by ${session.employee.name}`, actor: session.actor, meta: { emailCampaignId: ref.id } });
      wrote = true;
    } catch (err) {
      console.error('[email] campaign email failed:', err.code || err.message);
      failed += 1;
    }
  }
  if (wrote) await batch.commit();
  const done = page.size < chunk || sent >= c.audience;
  const cursor = page.size ? page.docs[page.size - 1].id : c.cursor;
  await ref.update({ sent, skipped, failed, cursor, ...(done ? { finishedAt: FieldValue.serverTimestamp() } : {}) });
  return { done, sent, skipped, failed, audience: c.audience, test: Boolean(testTo) };
}

