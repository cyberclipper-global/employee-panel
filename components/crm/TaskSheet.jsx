// A lead-calling task as an editable sheet: one row per business, with the
// result of the call (status), the reason and the email. "Update sheet" saves;
// "Submit task" saves and marks the task done. Saved statuses update All Leads
// in the admin panel.
import React, { useEffect, useMemo, useState } from 'react';
import { Button, ErrorBanner, LoadingBlock, EmptyState, Modal, inputClass, useToast, cx, formatDate, formatDateTime } from './ui';
import { crmFetch } from '../../utils/crmClient';
import Dialer from './Dialer';
import { AttachmentPicker, useAttachments } from './Attachments';

const STATUS_STYLE = {
  new: 'border-gray-300 bg-white text-gray-900',
  contacted: 'border-blue-300 bg-blue-50 text-blue-900',
  interested: 'border-green-300 bg-green-50 text-green-900',
  follow_up: 'border-amber-300 bg-amber-50 text-amber-900',
  not_interested: 'border-red-300 bg-red-50 text-red-900',
  converted: 'border-emerald-400 bg-emerald-50 text-emerald-900',
  lost: 'border-gray-400 bg-gray-100 text-gray-900',
};
// Explicit colours: the panel's dark-mode text colour would otherwise make
// the typed text invisible on these white fields.
const base = 'w-full rounded border px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400 caret-gray-900 [color-scheme:light] focus:border-[var(--brand)] focus:outline-none focus:ring-1 focus:ring-[var(--brand)]/40';
const cell = `${base} border-gray-300 bg-white`;
// What to write in "Remarks / client's request", by status.
const REMARK_HINT = {
  new: 'Notes before calling (optional)',
  contacted: 'What was discussed?',
  interested: 'What do they want from us?',
  follow_up: 'When to call back, and why?',
  not_interested: 'Why not interested?',
  converted: 'What did they take / ask from us?',
  lost: 'Why was it lost?',
};

function Info({ label, children }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-gray-500">{label}</div>
      <div className="font-semibold text-gray-900">{children || '—'}</div>
    </div>
  );
}

const ago = (iso) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return formatDate(iso);
};

function IconBtn({ label, reason, onClick, busy, color, children, testId }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={Boolean(reason) || busy}
      title={reason || label}
      aria-label={label}
      data-testid={testId}
      className={cx('inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-50 disabled:text-gray-300', color)}
    >
      {busy ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : children}
    </button>
  );
}

function ContactButtons({ row, disabled, busy, callReason, waReason, mailReason, onCall, onWhatsapp, onEmail }) {
  const off = disabled ? 'This task is submitted' : '';
  const done = [row.lastCallAt && `Called ${ago(row.lastCallAt)}`, row.lastWhatsappAt && `WhatsApp ${ago(row.lastWhatsappAt)}`, row.lastEmailedAt && `Mailed ${ago(row.lastEmailedAt)}`].filter(Boolean);
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <IconBtn label={`Call ${row.name}`} reason={off || callReason} busy={busy} onClick={onCall} color="border-green-200 bg-green-50 text-green-700 hover:bg-green-100" testId="row-call">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>
        </IconBtn>
        <IconBtn label={`WhatsApp ${row.name}`} reason={off || waReason} onClick={onWhatsapp} color="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" testId="row-whatsapp">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 01-3.3-2.9c-.2-.4.2-.4.7-1.3a.4.4 0 000-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.8 11.9 11.9 0 004.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 001.8-1.3 2.3 2.3 0 00.2-1.3c-.1-.1-.3-.2-.5-.3z" /></svg>
        </IconBtn>
        <IconBtn label={`Email ${row.name}`} reason={off || mailReason} onClick={onEmail} color="border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100" testId="row-email">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="2" /><path d="M3 7l9 6 9-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </IconBtn>
      </div>
      {done.length > 0 && <div className="mt-1 max-w-[150px] whitespace-normal text-[11px] leading-tight text-gray-500">{done.join(' · ')}</div>}
    </div>
  );
}

// WhatsApp (approved template or free text) or email, sent from the company.
// "Email all": one email to every business in the current list that has an
// email (skips ones emailed in the last 24 hours). Sent a few at a time.
const DAY = 24 * 60 * 60 * 1000;
function BulkEmailModal({ rows, taskId, options, onClose, onDone }) {
  const toast = useToast();
  const mail = options?.email;
  // Fixed when the window opens: the sheet refreshes after sending.
  const [{ targets, recent, total }] = useState(() => {
    const list = rows.filter((r) => r.email && !(r.lastEmailedAt && Date.now() - new Date(r.lastEmailedAt).getTime() < DAY));
    return { targets: list, recent: rows.filter((r) => r.email).length - list.length, total: rows.length };
  });
  const [tplId, setTplId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [progress, setProgress] = useState(null); // { sent, skipped, failed, done, errors, test }
  const running = progress && !progress.done;
  const att = useAttachments();
  const pick = (id) => {
    setTplId(id);
    const t = mail?.templates.find((x) => x.id === id);
    if (t) { setSubject(t.subject); setBody(t.body); }
  };
  const send = async () => {
    const p = { sent: 0, skipped: 0, failed: 0, done: false, errors: [], test: false };
    setProgress({ ...p });
    try {
      for (let i = 0; i < targets.length; i += 8) {
        // eslint-disable-next-line no-await-in-loop
        const r = await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`, { method: 'POST', body: { action: 'bulk-email', rowIds: targets.slice(i, i + 8).map((x) => x.id), subject, body, attachmentIds: att.ids } });
        p.sent += r.sent; p.skipped += r.skipped; p.failed += r.failed; p.test = r.test;
        p.errors.push(...r.results.filter((x) => x.status === 'failed').map((x) => x.reason));
        setProgress({ ...p });
      }
      toast(`Email sent to ${p.sent} business${p.sent === 1 ? '' : 'es'}${p.test ? ' (test mode: sent to the test address)' : ''}`, p.failed ? 'error' : 'success');
    } catch (err) {
      p.errors.push(err.message);
      toast(err.message, 'error');
    }
    setProgress({ ...p, done: true });
    onDone();
  };
  return (
    <Modal open onClose={running ? undefined : onClose} title="Email all" size="md"
      footer={progress?.done ? <Button onClick={onClose}>Close</Button> : (
        <>
          <Button variant="secondary" onClick={onClose} disabled={running}>Cancel</Button>
          <Button onClick={send} loading={running} disabled={!mail?.configured || !targets.length || !subject.trim() || !body.trim() || att.uploading} data-testid="send-bulk-email">Send to {targets.length}</Button>
        </>
      )}>
      {!options ? <LoadingBlock label="Loading…" /> : progress ? (
        <div className="space-y-2 py-4 text-center" data-testid="bulk-progress">
          <div className="text-3xl font-bold text-[var(--brand-ink)]">{progress.sent}<span className="text-lg font-normal text-gray-400"> / {targets.length}</span></div>
          <div className="text-sm text-gray-600">{progress.done ? 'Done. Each business is now a lead assigned to you; replies show as Hot leads. Set each status in the sheet.' : 'Sending… keep this window open.'}</div>
          <div className="mx-auto h-2 max-w-sm overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-[var(--brand)] transition-all" style={{ width: `${Math.round(((progress.sent + progress.failed + progress.skipped) / Math.max(1, targets.length)) * 100)}%` }} /></div>
          {(progress.failed > 0 || progress.skipped > 0) && <div className="text-xs text-gray-500">{progress.failed ? `${progress.failed} failed` : ''}{progress.failed && progress.skipped ? ' · ' : ''}{progress.skipped ? `${progress.skipped} skipped` : ''}</div>}
          {progress.errors.length > 0 && <ul className="mx-auto max-h-28 max-w-md overflow-auto text-left text-xs text-red-600">{progress.errors.slice(0, 10).map((e, i) => <li key={i}>{e}</li>)}</ul>}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          {!mail.configured && <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">Email is not set up yet. Ask your admin to set the SMTP settings.</div>}
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-gray-700" data-testid="bulk-count">
            <strong>{targets.length}</strong> of the {total} business{total === 1 ? '' : 'es'} in this list {targets.length === 1 ? 'has' : 'have'} an email.
            {recent > 0 && <> {recent} emailed in the last 24 hours {recent === 1 ? 'is' : 'are'} left out.</>}
            <div className="mt-0.5 text-xs text-gray-500">Use the status filter to email only some (e.g. New). Sent from the company email; each business becomes a lead assigned to you.</div>
          </div>
          {mail.templates.length > 0 && (
            <select className={inputClass} value={tplId} onChange={(e) => pick(e.target.value)} aria-label="Email template">
              <option value="">Write my own</option>
              {mail.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          <input className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="Subject" aria-label="Subject" />
          <textarea className={cx(inputClass, 'min-h-[10rem]')} value={body} onChange={(e) => setBody(e.target.value)} maxLength={20000} placeholder="Message" aria-label="Message" />
          <AttachmentPicker att={att} disabled={Boolean(running)} onError={(m) => toast(m, 'error')} />
          <p className="text-xs text-gray-500">Placeholders: {'{{name}}'}, {'{{first_name}}'}, {'{{company}}'}, {'{{employee}}'}. Replies come to the company inbox and the lead becomes Hot.</p>
        </div>
      )}
    </Modal>
  );
}

function MessageModal({ kind, row, taskId, options, onClose, onSent }) {
  const toast = useToast();
  const wa = options?.whatsapp;
  const mail = options?.email;
  const [tplId, setTplId] = useState(() => (kind === 'whatsapp' && wa?.templates[0]?.id) || '');
  const [params, setParams] = useState([]);
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const att = useAttachments();
  const waTpl = kind === 'whatsapp' ? wa?.templates.find((t) => t.id === tplId) : null;

  useEffect(() => {
    if (!waTpl) return;
    setParams(Array.from({ length: waTpl.params }, (_, i) => (i === 0 ? row.name : '')));
  }, [waTpl, row.name]);
  const pickMail = (id) => {
    setTplId(id);
    const t = mail?.templates.find((x) => x.id === id);
    if (t) { setSubject(t.subject); setBody(t.body); }
  };

  const send = async () => {
    setBusy(true); setError('');
    try {
      const payload = kind === 'whatsapp'
        ? { action: 'whatsapp', rowId: row.id, ...(waTpl ? { template: { name: waTpl.name, language: waTpl.language, params } } : { text }) }
        : { action: 'email', rowId: row.id, to: row.email, subject, body, attachmentIds: att.ids };
      await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`, { method: 'POST', body: payload });
      toast(kind === 'whatsapp' ? 'WhatsApp message sent' : `Email sent to ${row.email}${att.ids.length ? ` with ${att.ids.length} attachment${att.ids.length === 1 ? '' : 's'}` : ''}`);
      onSent();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const preview = waTpl ? waTpl.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, i) => params[Number(i) - 1] || `{{${i}}}`) : '';
  const title = kind === 'whatsapp' ? `WhatsApp ${row.name}` : `Email ${row.name}`;
  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={title}
      size="md"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={send} loading={busy} disabled={att.uploading} data-testid="send-message">{att.uploading ? 'Uploading…' : 'Send'}</Button></>}
    >
      {!options ? <LoadingBlock label="Loading…" /> : kind === 'whatsapp' ? (
        <div className="space-y-3 text-sm">
          <p className="text-gray-600">Sent from the company&apos;s WhatsApp Business number to {row.phoneMasked}. The number stays hidden.</p>
          {wa.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{wa.error}</p>}
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">Message</span>
            <select className={inputClass} value={tplId} onChange={(e) => setTplId(e.target.value)} aria-label="WhatsApp template">
              {wa.templates.map((t) => <option key={t.id} value={t.id}>{t.name.replace(/_/g, ' ')} ({t.language})</option>)}
              <option value="">Free text — only if they replied in the last 24 hours</option>
            </select>
          </label>
          {waTpl ? (
            <>
              {params.map((p, i) => (
                <label key={i} className="block">
                  <span className="mb-1 block text-xs text-gray-500">{`Value {{${i + 1}}}`}{i === 0 ? ' (business name)' : ''}</span>
                  <input className={inputClass} value={p} onChange={(e) => setParams((arr) => arr.map((x, j) => (j === i ? e.target.value : x)))} maxLength={500} aria-label={`Template value ${i + 1}`} />
                </label>
              ))}
              <div className="whitespace-pre-line rounded-xl bg-[var(--brand-e7fbe9)] p-3 text-gray-800" data-testid="wa-preview">
                {waTpl.header && <div className="mb-1 font-semibold">{waTpl.header}</div>}
                {preview}
                {waTpl.footer && <div className="mt-1 text-xs text-gray-500">{waTpl.footer}</div>}
              </div>
            </>
          ) : (
            <>
              <textarea className={cx(inputClass, 'min-h-[7rem]')} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Your message" aria-label="WhatsApp message" />
              <p className="text-xs text-amber-700">WhatsApp only delivers free text if this business messaged your number in the last 24 hours. For a first message, use a template.</p>
            </>
          )}
          {!wa.templates.length && !wa.error && <p className="text-xs text-gray-500">No approved templates yet. Your admin can create them in WhatsApp Manager.</p>}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-gray-600">To <strong>{row.email}</strong>, sent from the company email. Replies show up in the admin panel&apos;s Hot leads.</p>
          {mail.templates.length > 0 && (
            <select className={inputClass} value={tplId} onChange={(e) => pickMail(e.target.value)} aria-label="Email template">
              <option value="">Write my own</option>
              {mail.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          <input className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" maxLength={200} aria-label="Subject" />
          <textarea className={cx(inputClass, 'min-h-[10rem]')} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" maxLength={20000} aria-label="Email message" />
          <AttachmentPicker att={att} disabled={busy} onError={setError} />
          <p className="text-xs text-gray-500">{'{{name}}'}, {'{{first_name}}'}, {'{{company}}'} and {'{{employee}}'} are filled in when sending.</p>
        </div>
      )}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
    </Modal>
  );
}

export function TaskSheet({ taskId, onBack, callingEnabled = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [edits, setEdits] = useState({});
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(false);
  const toast = useToast();

  const load = async () => {
    setError(null);
    try { setData(await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`)); setEdits({}); } catch (err) { setError(err); }
  };
  useEffect(() => { setData(null); load(); }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = Object.keys(edits).length;
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const rows = useMemo(() => (data?.rows || []).map((r, i) => ({ ...r, no: i + 1, ...(edits[r.id] || {}) })), [data, edits]);
  const shown = filter ? rows.filter((r) => r.status === filter) : rows;
  const counts = useMemo(() => rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {}), [rows]);
  const label = (v) => data?.statuses.find((s) => s.value === v)?.label || v;
  // Submit stays off until every business has a status other than New.
  const left = counts.new || 0;

  const change = (row, k, v) => setEdits((e) => {
    const orig = data.rows.find((r) => r.id === row.id);
    const next = { ...(e[row.id] || {}), [k]: v };
    Object.keys(next).forEach((key) => { if (next[key] === orig[key]) delete next[key]; });
    const out = { ...e };
    if (Object.keys(next).length) out[row.id] = next; else delete out[row.id];
    return out;
  });

  const save = async (submit) => {
    const changed = rows.filter((r) => edits[r.id]);
    if (!changed.length && !submit) { toast('Nothing changed'); return; }
    setBusy(submit ? 'submit' : 'save');
    try {
      const body = { rows: changed.map((r) => ({ id: r.id, status: r.status, reason: r.reason, email: r.email })), submit };
      const r = await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`, { method: 'PUT', body });
      const leads = r.leadsCreated + r.leadsUpdated;
      toast(`${submit ? 'Task submitted. ' : 'Sheet updated. '}${r.saved} row${r.saved === 1 ? '' : 's'} saved${leads ? `, ${leads} lead${leads === 1 ? '' : 's'} updated in All Leads` : ''}${r.errors.length ? ` · ${r.errors.length} could not be saved` : ''}`, r.errors.length ? 'error' : 'success');
      if (r.errors.length) setError(new Error(r.errors.join(' · ')));
      setConfirm(false);
      await load();
    } catch (err) { setError(err); setConfirm(false); } finally { setBusy(''); }
  };

  // Checks business websites for an email, a few at a time, and fills them in
  // without touching unsaved edits.
  const [finding, setFinding] = useState(null); // { done, total }
  const findEmails = async () => {
    const total = data.findable;
    let done = 0;
    let found = 0;
    setFinding({ done, total });
    try {
      for (let i = 0; i < 50; i += 1) {
        const r = await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`, { method: 'POST', body: { action: 'find-emails' } });
        done += r.checked;
        found += r.found;
        const byId = Object.fromEntries(r.results.map((x) => [x.id, x]));
        setData((d) => ({
          ...d,
          findable: r.remaining,
          rows: d.rows.map((row) => (byId[row.id] ? { ...row, emailChecked: true, ...(byId[row.id].email && !row.email ? { email: byId[row.id].email, emailFromWebsite: true } : {}) } : row)),
        }));
        setFinding({ done, total });
        if (!r.remaining || !r.checked) break;
      }
      toast(found ? `Found ${found} email${found === 1 ? '' : 's'} on ${done} website${done === 1 ? '' : 's'}` : `No emails found on ${done} website${done === 1 ? '' : 's'}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setFinding(null);
    }
  };

  // Web calling: the business becomes a lead assigned to you; the number is
  // dialled on the server and never shown.
  const [calling, setCalling] = useState('');
  const [dialLead, setDialLead] = useState(null);
  const [dialBusy, setDialBusy] = useState(false);
  // WhatsApp / email: templates and whether each is set up.
  const [outreach, setOutreach] = useState(null);
  const [messaging, setMessaging] = useState(null); // { kind, row }
  const [bulk, setBulk] = useState(false);
  useEffect(() => {
    crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`, { method: 'POST', body: { action: 'outreach-options' } }).then(setOutreach).catch(() => {});
  }, [taskId]);
  const startCall = async (row) => {
    if (dirty && edits[row.id]) { toast('Save the sheet first (Update sheet), then call.', 'error'); return; }
    setCalling(row.id);
    try {
      const r = await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`, { method: 'POST', body: { action: 'call', rowId: row.id } });
      setDialLead(r.lead);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCalling('');
    }
  };
  const refreshAfterCall = async () => {
    try {
      const fresh = await crmFetch(`/api/crm/task-leads/${encodeURIComponent(taskId)}`);
      setData(fresh); // keeps unsaved edits (they are stored separately)
    } catch { /* keep the current view */ }
  };

  if (error && !data) return <ErrorBanner error={error} onRetry={load} />;
  if (!data) return <LoadingBlock label="Loading the task…" />;
  const t = data.task;
  return (
    <div className="space-y-4">
      <button type="button" className="text-sm text-[var(--brand-ink)] hover:underline" onClick={() => { if (!dirty || window.confirm('Leave without saving your changes?')) onBack(); }}>← All lead tasks</button>
      <div className="rounded-xl bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold text-gray-900">{t.name}</h2>
          <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', t.completed ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800')}>{t.completed ? 'Submitted' : 'Pending'}</span>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Info label="Category">{t.category}</Info>
          <Info label="Assigned by">{t.assignedBy}</Info>
          <Info label="Submit by">{t.dueDate ? formatDate(t.dueDate) : 'No due date'}</Info>
          <Info label="Submitted on">{t.submittedAt ? formatDateTime(t.submittedAt) : 'Not yet'}</Info>
        </div>
        {t.notes && <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{t.notes}</p>}
      </div>

      <div className="rounded-xl bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 p-3">
          <select className={cx(inputClass, 'sm:w-56')} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses ({rows.length})</option>
            {data.statuses.map((s) => <option key={s.value} value={s.value}>{s.label} ({counts[s.value] || 0})</option>)}
          </select>
          <div className="flex flex-wrap gap-1 text-xs">
            {data.statuses.filter((s) => counts[s.value]).map((s) => (
              <button key={s.value} type="button" onClick={() => setFilter(filter === s.value ? '' : s.value)} className={cx('rounded-full border px-2 py-0.5', STATUS_STYLE[s.value], filter === s.value && 'ring-2 ring-[var(--brand)]')}>{s.label}: {counts[s.value]}</button>
            ))}
          </div>
          {!t.completed && (data.findable > 0 || finding) && (
            <Button size="sm" variant="secondary" onClick={findEmails} loading={!!finding} disabled={!!finding || Boolean(busy)} data-testid="find-emails" title="Looks for a public email on each business's website (respects robots.txt)">
              {finding ? `Checking websites… ${finding.done}/${finding.total}` : `Find emails from websites (${data.findable})`}
            </Button>
          )}
          {!t.completed && (
            <Button size="sm" variant="secondary" onClick={() => (dirty ? toast('Save the sheet first (Update sheet), then email.', 'error') : setBulk(true))} disabled={Boolean(busy) || !shown.some((r) => r.email)} data-testid="bulk-email" title="One email to every business in this list that has an email">
              ✉ Email all ({shown.filter((r) => r.email).length})
            </Button>
          )}
          {dirty > 0 && <span className="ml-auto text-xs font-medium text-amber-700">{dirty} unsaved change{dirty === 1 ? '' : 's'}</span>}
        </div>
        <div className="px-3 pt-3"><ErrorBanner error={error} /></div>
        {!shown.length ? <EmptyState title="No businesses with this status" description="Choose another status in the filter." /> : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full min-w-[1120px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 text-xs uppercase text-white" style={{ background: 'linear-gradient(90deg, var(--brand-strong) 0%, var(--brand-active) 100%)' }}>
                <tr>
                  <th className="w-10 px-2 py-2">#</th><th className="px-2 py-2">Business name</th><th className="px-2 py-2">Phone</th><th className="px-2 py-2">Contact</th><th className="px-2 py-2">Website</th>
                  <th className="w-56 px-2 py-2">Email</th><th className="w-40 px-2 py-2">Status</th><th className="w-80 px-2 py-2">Remarks / Client&apos;s request</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={cx('border-b border-gray-200 align-top', edits[r.id] ? 'bg-amber-50/60' : r.no % 2 ? 'bg-white' : 'bg-gray-50')}>
                    <td className="px-2 py-2 text-gray-500">{r.no}</td>
                    <td className="px-2 py-2"><div className="font-medium text-gray-900">{r.name}</div>{r.address && <div className="max-w-xs truncate text-xs text-gray-500" title={r.address}>{r.address}</div>}</td>
                    <td className="whitespace-nowrap px-2 py-2">
                      {r.hasPhone ? <span className="font-mono text-xs text-gray-600" title="The number is hidden. Use Call or WhatsApp to reach them from the panel.">{r.phoneMasked}</span> : <span className="text-gray-400">—</span>}
                      {r.hasPhone && !r.callable && <div className="text-[11px] text-gray-400">Not a mobile number</div>}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <ContactButtons
                        row={r}
                        disabled={t.completed}
                        busy={calling === r.id}
                        callReason={!r.callable ? (r.hasPhone ? 'Not a mobile number' : 'No phone number') : !callingEnabled ? 'Calling is not set up yet (ask your admin to configure Plivo)' : ''}
                        waReason={!r.callable ? (r.hasPhone ? 'Not a mobile number' : 'No phone number') : !outreach ? 'Loading…' : !outreach.whatsapp.configured ? 'WhatsApp is not set up yet (ask your admin)' : ''}
                        mailReason={!r.email ? 'Add an email first' : !outreach ? 'Loading…' : !outreach.email.configured ? 'Email is not set up yet (ask your admin)' : ''}
                        onCall={() => startCall(r)}
                        onWhatsapp={() => setMessaging({ kind: 'whatsapp', row: r })}
                        onEmail={() => { if (edits[r.id]?.email) { toast('Save the sheet first (Update sheet), then email.', 'error'); return; } setMessaging({ kind: 'email', row: r }); }}
                      />
                    </td>
                    <td className="max-w-[200px] px-2 py-2">{r.website ? <a className="block truncate text-[var(--brand-ink)] hover:underline" href={r.website} target="_blank" rel="noopener noreferrer" title={r.website}>{r.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : <span className="text-gray-400">—</span>}</td>
                    <td className="px-2 py-2"><input className={cell} type="email" value={r.email} placeholder="Add email" onChange={(e) => change(r, 'email', e.target.value)} aria-label={`Email of ${r.name}`} maxLength={254} />{r.emailFromWebsite && r.email && <div className="mt-0.5 text-[11px] text-[var(--brand-ink)]">Found on website</div>}{!r.email && r.emailChecked && r.website && <div className="mt-0.5 text-[11px] text-gray-400">None on website</div>}</td>
                    <td className="px-2 py-2">
                      <select className={cx(base, STATUS_STYLE[r.status] || STATUS_STYLE.new)} value={r.status} onChange={(e) => change(r, 'status', e.target.value)} aria-label={`Status of ${r.name}`}>
                        {data.statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2"><textarea className={cx(cell, 'min-h-[4.75rem] resize-y leading-snug')} rows={3} value={r.reason} placeholder={REMARK_HINT[r.status] || ''} onChange={(e) => change(r, 'reason', e.target.value)} aria-label={`Remarks for ${r.name}`} maxLength={500} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 p-3">
          <span className="mr-auto text-xs text-gray-500">Businesses with a status other than New are added to All Leads (assigned to you) with that status and your remarks.</span>
          {!t.completed && left > 0 && <span className="text-xs font-medium text-amber-700" data-testid="submit-hint">Update all statuses to submit · {left} still New</span>}
          <Button variant="secondary" loading={busy === 'save'} disabled={!dirty || Boolean(busy)} onClick={() => save(false)}>Update sheet</Button>
          {!t.completed && <Button data-testid="submit-task" loading={busy === 'submit'} disabled={Boolean(busy) || left > 0} title={left > 0 ? `${left} business${left === 1 ? ' is' : 'es are'} still New` : undefined} onClick={() => setConfirm(true)}>Submit task</Button>}
        </div>
      </div>

      {bulk && <BulkEmailModal rows={shown} taskId={taskId} options={outreach} onClose={() => setBulk(false)} onDone={refreshAfterCall} />}
      {messaging && (
        <MessageModal
          kind={messaging.kind}
          row={messaging.row}
          taskId={taskId}
          options={outreach}
          onClose={() => setMessaging(null)}
          onSent={() => { setMessaging(null); refreshAfterCall(); }}
        />
      )}
      <Modal open={!!dialLead} onClose={() => { if (!dialBusy) { setDialLead(null); refreshAfterCall(); } }} title="Web call" size="sm">
        {dialLead && (
          <div className="space-y-2">
            <Dialer lead={dialLead} callingEnabled={callingEnabled} onBusyChange={setDialBusy} onCallFinished={refreshAfterCall} />
            <p className="text-xs text-gray-500">The number stays hidden. After the call, save what happened; the status updates in this sheet and in All Leads.</p>
          </div>
        )}
      </Modal>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Submit this task?" size="sm" footer={<><Button variant="secondary" onClick={() => setConfirm(false)} disabled={busy === 'submit'}>Cancel</Button><Button loading={busy === 'submit'} onClick={() => save(true)}>Submit task</Button></>}>
        <p className="text-sm text-gray-700">Your sheet is saved and the task is marked as done for {t.assignedBy || 'your admin'}.</p>
        <ul className="mt-2 text-sm text-gray-600">{data.statuses.filter((s) => counts[s.value]).map((s) => <li key={s.value}>{label(s.value)}: {counts[s.value]}</li>)}</ul>
      </Modal>
    </div>
  );
}

// List of lead-calling tasks (from My Tasks).
export function LeadTasks({ onOpen }) {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState(null);
  const load = async () => {
    setError(null);
    try {
      const r = await crmFetch('/api/my-tasks');
      setTasks((r.tasks || []).filter((t) => t.dataCenter?.ids?.length));
    } catch (err) { setError(err); }
  };
  useEffect(() => { load(); }, []);
  if (error) return <ErrorBanner error={error} onRetry={load} />;
  if (!tasks) return <LoadingBlock label="Loading lead tasks…" />;
  if (!tasks.length) return <div className="rounded-xl bg-white shadow-sm"><EmptyState title="No lead tasks" description="When your admin assigns you businesses to call, they appear here." /></div>;
  return (
    <div className="overflow-hidden rounded-xl bg-white shadow-sm">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-white" style={{ background: 'linear-gradient(90deg, var(--brand-strong) 0%, var(--brand-active) 100%)' }}>
          <tr><th className="px-3 py-2.5">Task</th><th className="px-3 py-2.5">Category</th><th className="px-3 py-2.5">Businesses</th><th className="px-3 py-2.5">Assigned by</th><th className="px-3 py-2.5">Due</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5" /></tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.id} className="cursor-pointer border-b border-gray-200 hover:bg-green-50" onClick={() => onOpen(t.id)}>
              <td className="px-3 py-2.5 font-medium text-gray-900">{t.taskName}</td>
              <td className="px-3 py-2.5 text-gray-700">{t.dataCenter.category || t.category || '—'}</td>
              <td className="px-3 py-2.5 text-gray-700">{t.dataCenter.ids.length}</td>
              <td className="px-3 py-2.5 text-gray-700">{t.assignedBy || '—'}</td>
              <td className="px-3 py-2.5 text-gray-700">{t.dueDate ? formatDate(t.dueDate) : '—'}</td>
              <td className="px-3 py-2.5"><span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', t.status === 'completed' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800')}>{t.status === 'completed' ? 'Submitted' : 'Pending'}</span></td>
              <td className="px-3 py-2.5 text-right"><Button size="sm" onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>Open sheet</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
