// Lead-calling tasks: the admin gives an employee a set of Data Center
// businesses (Data Center → Assign task). The employee works through them in
// a sheet (status + reason + email per business). Saving the sheet updates
// All Leads in the admin panel: every business with a status other than
// "New" becomes (or updates) a CRM lead assigned to that employee.
import { getCrmDb, refs, FieldValue, toIso } from './firestore';
import { createLead, addActivity, statusChangeActivity, serializeLead } from './leads';
import { protectPhone, normalizePhone, maskPhone } from './phone';
import { badRequest, notFound } from './errors';
import { LEAD_STATUSES } from './constants';

const STATUSES = new Set(LEAD_STATUSES.map((s) => s.value));
const LABEL = Object.fromEntries(LEAD_STATUSES.map((s) => [s.value, s.label]));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v, max) => String(v ?? '').trim().slice(0, max);

const taskBase = (cid, eid) => getCrmDb().collection('users').doc(cid).collection('employee_tasks').doc(eid);
const directory = (cid) => refs.company(cid).collection('crmDirectory');

async function loadTask(companyId, employeeId, taskId) {
  const id = str(taskId, 128);
  if (!id || id.includes('/')) throw notFound('Task not found');
  for (const list of ['pending_tasks', 'completed_tasks']) {
    const snap = await taskBase(companyId, employeeId).collection(list).doc(id).get();
    if (snap.exists) {
      const ids = snap.get('dataCenter.ids');
      if (!Array.isArray(ids) || !ids.length) throw badRequest('This task has no list of businesses');
      return { snap, list, ids: ids.map(String) };
    }
  }
  throw notFound('Task not found');
}

// Employees never get the business's number: only a mask, and whether the
// panel can call it (web calling dials it on the server).
function phoneView(raw) {
  if (!raw) return { phoneMasked: '', callable: false };
  try {
    return { phoneMasked: maskPhone(normalizePhone(raw)), callable: true };
  } catch {
    const digits = String(raw).replace(/\D/g, '');
    return { phoneMasked: digits.length > 2 ? `${'X'.repeat(Math.min(digits.length - 2, 10))}${digits.slice(-2)}` : 'XXXX', callable: false };
  }
}

function rowOf(snap, lead) {
  const d = snap.data() || {};
  return {
    id: snap.id,
    name: d.name || '',
    ...phoneView(d.phone),
    hasPhone: Boolean(d.phone),
    website: d.website || '',
    email: d.email || '',
    address: d.address || '',
    city: d.city || '',
    // A call outcome may have moved the lead on: the lead's status wins.
    status: lead && STATUSES.has(lead.get('status')) ? lead.get('status') : STATUSES.has(d.followStatus) ? d.followStatus : 'new',
    reason: d.followReason || '',
    leadId: d.leadId || null,
    updatedAt: toIso(d.followUpdatedAt),
    emailFromWebsite: d.emailSource === 'website',
    emailChecked: Boolean(d.emailCheckedAt),
  };
}

async function rowsWithLeads(companyId, employeeId, docs) {
  const linked = docs.filter((d) => d.get('leadId'));
  const leads = linked.length ? await getCrmDb().getAll(...linked.map((d) => refs.lead(companyId, String(d.get('leadId'))))) : [];
  const byDir = new Map(linked.map((d, i) => [d.id, leads[i]]));
  return docs.map((d) => {
    const lead = byDir.get(d.id);
    return rowOf(d, lead?.exists && lead.get('assignedTo') === employeeId ? lead : null);
  });
}

export async function getTaskSheet(companyId, employeeId, taskId) {
  const { snap, list, ids } = await loadTask(companyId, employeeId, taskId);
  const t = snap.data();
  const docs = await getCrmDb().getAll(...ids.map((id) => directory(companyId).doc(id)));
  return {
    task: {
      id: snap.id,
      name: t.taskName || 'Lead calls',
      category: t.dataCenter?.category || t.category || '',
      assignedBy: t.assignedBy || '',
      assignedAt: toIso(t.assignedAt) || null,
      dueDate: t.dueDate || '',
      submittedAt: toIso(t.submittedAt) || null,
      completed: list === 'completed_tasks',
      notes: t.notes || '',
    },
    // In the order the admin assigned them (no. 1 first).
    rows: await rowsWithLeads(companyId, employeeId, docs.filter((d) => d.exists)),
    // Businesses whose website can still be checked for an email.
    findable: docs.filter((d) => d.exists && canCheck(d)).length,
    statuses: LEAD_STATUSES,
  };
}

function cleanRows(rows, allowed) {
  if (!Array.isArray(rows) || !rows.length) throw badRequest('Nothing to save');
  if (rows.length > 500) throw badRequest('Too many rows');
  return rows.map((r) => {
    const id = str(r?.id, 64);
    if (!allowed.has(id)) throw badRequest('A row does not belong to this task');
    const status = STATUSES.has(r.status) ? r.status : null;
    if (!status) throw badRequest('Choose a valid status');
    const email = str(r.email, 254).toLowerCase();
    if (email && !EMAIL.test(email)) throw badRequest(`"${email}" is not a valid email`);
    return { id, status, reason: str(r.reason, 500), email };
  });
}

// Makes or updates the CRM lead for one business. Returns 'created' | 'updated' | null.
async function syncLead(companyId, entry, row, actor, employee) {
  const d = entry.data();
  let leadId = d.leadId || null;
  const reasonText = row.reason ? ` (${row.reason})` : '';
  if (!leadId) {
    const website = /^https?:\/\//i.test(d.website || '') ? d.website : '';
    const fields = {
      fullName: str(d.name, 120) || 'Business',
      companyName: str(d.name, 120),
      email: row.email || d.email || '',
      location: str(d.address || d.city, 160),
      source: 'Data Center',
      product: '',
      additionalInfo: [d.category ? `Category: ${d.category}` : '', row.reason ? `Remarks: ${row.reason}` : ''].filter(Boolean).join('\n'),
      status: row.status,
      priority: 'warm',
      customFields: { ...(website ? { website } : {}), data_source: 'Data Center' },
    };
    const make = (phone) => createLead(companyId, { fields, phone, assignee: { id: employee.id, name: employee.name }, actor, allowNoPhone: !phone, extra: { directoryId: entry.id, ...(row.reason ? { remarks: row.reason, remarksBy: employee.name || null, remarksAt: FieldValue.serverTimestamp() } : {}) } });
    try {
      try {
        leadId = await make(d.phone || '');
      } catch (err) {
        // A landline or odd number: keep it in the notes, make the lead without it.
        if (err.code === 'duplicate_phone' || !d.phone || err.status !== 400) throw err;
        fields.additionalInfo = [`Phone: ${d.phone}`, fields.additionalInfo].filter(Boolean).join('\n');
        leadId = await make('');
      }
      await entry.ref.update({ leadId, status: row.status === 'not_interested' || row.status === 'lost' ? 'not_interested' : 'contacted', addedToLeadsAt: FieldValue.serverTimestamp() });
      if (row.reason) await addActivity(null, companyId, leadId, { type: 'note', description: `${LABEL[row.status]}: ${row.reason}`, actor });
      return 'created';
    } catch (err) {
      if (err.code !== 'duplicate_phone') throw err;
      // Already a lead with this number: update that one.
      const idx = await refs.phoneIndex(companyId, protectPhone(d.phone).phoneHash).get();
      leadId = idx.get('leadId');
      if (!leadId) throw err;
      await entry.ref.update({ leadId });
    }
  }
  const leadRef = refs.lead(companyId, leadId);
  let result = null;
  await getCrmDb().runTransaction(async (tx) => {
    const lead = await tx.get(leadRef);
    if (!lead.exists) return;
    const update = {};
    const from = lead.get('status') || 'new';
    if (from !== row.status) {
      update.status = row.status;
      statusChangeActivity(tx, companyId, leadId, from, row.status, actor, reasonText);
    } else if (row.reason && row.reason !== d.followReason) {
      addActivity(tx, companyId, leadId, { type: 'note', description: `${LABEL[row.status]}: ${row.reason}`, actor });
    }
    if (row.email && !lead.get('email')) update.email = row.email;
    if (row.reason !== (lead.get('remarks') || '') && (row.reason || lead.get('remarks'))) Object.assign(update, { remarks: row.reason, remarksBy: employee.name || null, remarksAt: FieldValue.serverTimestamp() });
    if (Object.keys(update).length) {
      update.updatedAt = FieldValue.serverTimestamp();
      update.lastContactedAt = FieldValue.serverTimestamp();
      tx.update(leadRef, update);
      result = 'updated';
    }
  });
  return result;
}

export async function saveTaskSheet(companyId, employeeId, taskId, body, { actor, employee }) {
  const { snap, list, ids } = await loadTask(companyId, employeeId, taskId);
  // Submitting without changes sends no rows.
  const rows = !body?.rows?.length && body?.submit === true ? [] : cleanRows(body?.rows, new Set(ids));
  const entries = rows.length ? await getCrmDb().getAll(...rows.map((r) => directory(companyId).doc(r.id))) : [];
  const summary = { saved: 0, leadsCreated: 0, leadsUpdated: 0, errors: [] };
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const entry = entries[i];
    if (!entry.exists) continue;
    const d = entry.data();
    const changed = (d.followStatus || 'new') !== row.status || (d.followReason || '') !== row.reason || (row.email && row.email !== (d.email || ''));
    if (!changed) continue;
    try {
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

  if (body?.submit === true && list === 'pending_tasks') {
    const fresh = (await snap.ref.get()).data() || {};
    const counts = {};
    const all = await getCrmDb().getAll(...ids.map((id) => directory(companyId).doc(id)));
    all.filter((e) => e.exists).forEach((e) => { const s = e.get('followStatus') || 'new'; counts[s] = (counts[s] || 0) + 1; });
    const now = new Date().toISOString();
    const done = { ...fresh, status: 'completed', submittedAt: now, completedAt: now, lastUpdated: now, source: 'employee-panel', employeeId, leadSummary: counts };
    const batch = getCrmDb().batch();
    batch.set(taskBase(companyId, employeeId).collection('completed_tasks').doc(snap.id), done);
    batch.delete(snap.ref);
    await batch.commit();
    summary.submitted = true;
  }
  summary.errors = summary.errors.slice(0, 20);
  return summary;
}

// ---- "Find emails from websites" for the businesses in a task ----------------
// Same finder and same daily limit as the admin's Data Center button.
const FINDER_DAILY = Number(process.env.EMAIL_FINDER_DAILY_LIMIT || 300);
const FINDER_BATCH = 6;
const finderUsage = (cid) => getCrmDb().collection('crmEmailFinderUsage').doc(cid.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100));
const today = () => new Date().toISOString().slice(0, 10);

async function takeFinderQuota(companyId, n) {
  const ref = finderUsage(companyId);
  return getCrmDb().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const used = s.exists && s.get('day') === today() ? s.get('count') || 0 : 0;
    const allowed = Math.max(0, Math.min(n, FINDER_DAILY - used));
    if (allowed) tx.set(ref, { day: today(), count: used + allowed });
    return allowed;
  });
}

// A website as a URL the finder can open ('' if none).
const siteUrl = (w) => { const v = String(w || '').trim(); if (!v || /\s/.test(v)) return ''; if (/^https?:\/\//i.test(v)) return v; return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(v) ? `https://${v}` : ''; };
const canCheck = (d) => Boolean(siteUrl(d.get('website')) && !d.get('email') && !d.get('emailCheckedAt'));

const SEGMENT = ({ phone, email, website }) => (phone && email ? 'complete' : phone && website ? 'phone_website' : phone ? 'phone_only' : email ? 'email_only' : website ? 'website_only' : 'none');

// Checks the next few businesses that have a website, no email and were not
// checked yet. Call again while `remaining` > 0.
export async function findTaskEmails(companyId, employeeId, taskId) {
  const { ids } = await loadTask(companyId, employeeId, taskId);
  const docs = (await getCrmDb().getAll(...ids.map((id) => directory(companyId).doc(id)))).filter((d) => d.exists);
  const todo = docs.filter(canCheck);
  if (!todo.length) return { checked: 0, found: 0, results: [], remaining: 0 };
  const allowed = await takeFinderQuota(companyId, Math.min(FINDER_BATCH, todo.length));
  if (!allowed) throw badRequest(`Today's limit of ${FINDER_DAILY} website checks is used up. It resets at midnight (UTC).`);
  const { findEmailOnWebsite } = await import('./emailFinder');
  const results = await Promise.all(todo.slice(0, allowed).map(async (snap) => {
    const d = snap.data();
    let r;
    try { r = await findEmailOnWebsite(siteUrl(d.website)); } catch { r = { status: 'error' }; }
    const update = { emailCheckDue: false, emailCheckedAt: FieldValue.serverTimestamp(), emailCheckResult: r.status };
    if (r.status === 'found') {
      Object.assign(update, { email: r.email, emailSource: 'website', emailCandidates: r.emails, segment: SEGMENT({ ...d, email: r.email }) });
      if (d.leadId) {
        const lead = await refs.lead(companyId, d.leadId).get();
        if (lead.exists && !lead.get('email')) await lead.ref.update({ email: r.email, updatedAt: FieldValue.serverTimestamp() });
      }
    }
    await snap.ref.update(update);
    return { id: snap.id, status: r.status, email: update.email || null };
  }));
  return { checked: results.length, found: results.filter((r) => r.status === 'found').length, results, remaining: todo.length - results.length };
}

// "Call" on a sheet row: makes sure the business is a lead assigned to this
// employee (with its number saved encrypted), so web calling can dial it.
// The number itself never reaches the browser.
export async function prepareCall(companyId, employeeId, taskId, rowId, { actor, employee }) {
  const { ids } = await loadTask(companyId, employeeId, taskId);
  const id = str(rowId, 64);
  if (!ids.includes(id)) throw badRequest('This business is not in the task');
  const entry = await directory(companyId).doc(id).get();
  if (!entry.exists) throw notFound('Business not found');
  const d = entry.data();
  if (!d.phone) throw badRequest('This business has no phone number');
  try { normalizePhone(d.phone); } catch { throw badRequest('This number cannot be called from the panel (it is not a mobile number).'); }

  let lead = d.leadId ? await refs.lead(companyId, d.leadId).get() : null;
  if (!lead?.exists) {
    let leadId;
    try {
      const website = /^https?:\/\//i.test(d.website || '') ? d.website : '';
      leadId = await createLead(companyId, {
        fields: {
          fullName: str(d.name, 120) || 'Business', companyName: str(d.name, 120), email: d.email || '', location: str(d.address || d.city, 160),
          source: 'Data Center', product: '', additionalInfo: d.category ? `Category: ${d.category}` : '',
          status: STATUSES.has(d.followStatus) ? d.followStatus : 'new', priority: 'warm',
          customFields: { ...(website ? { website } : {}), data_source: 'Data Center' },
        },
        phone: d.phone,
        assignee: { id: employee.id, name: employee.name },
        actor,
        extra: { directoryId: id },
      });
    } catch (err) {
      if (err.code !== 'duplicate_phone') throw err;
      // Already a lead with this number: use it (unchanged).
      leadId = (await refs.phoneIndex(companyId, protectPhone(d.phone).phoneHash).get()).get('leadId');
      if (!leadId) throw err;
    }
    await entry.ref.update({ leadId, addedToLeadsAt: FieldValue.serverTimestamp() });
    lead = await refs.lead(companyId, leadId).get();
  }
  if (!lead.exists) throw notFound('Lead not found');
  if (lead.get('assignedTo') !== employeeId) throw badRequest('This business is already a lead assigned to someone else.');
  if (!lead.get('phoneEnc')) throw badRequest('This lead has no mobile number saved.');
  return { lead: serializeLead(lead, 'employee') };
}
