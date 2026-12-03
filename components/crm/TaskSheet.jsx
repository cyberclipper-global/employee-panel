// A lead-calling task as an editable sheet: one row per business, with the
// result of the call (status), the reason and the email. "Update sheet" saves;
// "Submit task" saves and marks the task done. Saved statuses update All Leads
// in the admin panel.
import React, { useEffect, useMemo, useState } from 'react';
import { Button, ErrorBanner, LoadingBlock, EmptyState, Modal, inputClass, useToast, cx, formatDate, formatDateTime } from './ui';
import { crmFetch } from '../../utils/crmClient';
import Dialer from './Dialer';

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
const base = 'w-full rounded border px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400 caret-gray-900 [color-scheme:light] focus:border-[#28BD78] focus:outline-none focus:ring-1 focus:ring-[#28BD78]/40';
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
      <button type="button" className="text-sm text-[#10784b] hover:underline" onClick={() => { if (!dirty || window.confirm('Leave without saving your changes?')) onBack(); }}>← All lead tasks</button>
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
              <button key={s.value} type="button" onClick={() => setFilter(filter === s.value ? '' : s.value)} className={cx('rounded-full border px-2 py-0.5', STATUS_STYLE[s.value], filter === s.value && 'ring-2 ring-[#28BD78]')}>{s.label}: {counts[s.value]}</button>
            ))}
          </div>
          {!t.completed && (data.findable > 0 || finding) && (
            <Button size="sm" variant="secondary" onClick={findEmails} loading={!!finding} disabled={!!finding || Boolean(busy)} data-testid="find-emails" title="Looks for a public email on each business's website (respects robots.txt)">
              {finding ? `Checking websites… ${finding.done}/${finding.total}` : `Find emails from websites (${data.findable})`}
            </Button>
          )}
          {dirty > 0 && <span className="ml-auto text-xs font-medium text-amber-700">{dirty} unsaved change{dirty === 1 ? '' : 's'}</span>}
        </div>
        <div className="px-3 pt-3"><ErrorBanner error={error} /></div>
        {!shown.length ? <EmptyState title="No businesses with this status" description="Choose another status in the filter." /> : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 text-xs uppercase text-white" style={{ background: 'linear-gradient(90deg, #16a34a 0%, #45CA8A 100%)' }}>
                <tr>
                  <th className="w-10 px-2 py-2">#</th><th className="px-2 py-2">Business name</th><th className="px-2 py-2">Phone</th><th className="px-2 py-2">Website</th>
                  <th className="w-56 px-2 py-2">Email</th><th className="w-40 px-2 py-2">Status</th><th className="w-80 px-2 py-2">Remarks / Client&apos;s request</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={cx('border-b border-gray-200 align-top', edits[r.id] ? 'bg-amber-50/60' : r.no % 2 ? 'bg-white' : 'bg-gray-50')}>
                    <td className="px-2 py-2 text-gray-500">{r.no}</td>
                    <td className="px-2 py-2"><div className="font-medium text-gray-900">{r.name}</div>{r.address && <div className="max-w-xs truncate text-xs text-gray-500" title={r.address}>{r.address}</div>}</td>
                    <td className="whitespace-nowrap px-2 py-2">
                      {r.hasPhone ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-gray-600" title="The number is hidden. Use Call to ring it from the panel.">{r.phoneMasked}</span>
                          {r.callable && callingEnabled && !t.completed && (
                            <button type="button" onClick={() => startCall(r)} disabled={calling === r.id || Boolean(dialLead)} className="rounded-full bg-[#28BD78] px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-[#21a467] disabled:opacity-60" aria-label={`Call ${r.name}`}>
                              {calling === r.id ? '…' : 'Call'}
                            </button>
                          )}
                        </div>
                      ) : <span className="text-gray-400">—</span>}
                      {r.hasPhone && !r.callable && <div className="text-[11px] text-gray-400">Not a mobile number</div>}
                    </td>
                    <td className="max-w-[200px] px-2 py-2">{r.website ? <a className="block truncate text-[#10784b] hover:underline" href={r.website} target="_blank" rel="noopener noreferrer" title={r.website}>{r.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : <span className="text-gray-400">—</span>}</td>
                    <td className="px-2 py-2"><input className={cell} type="email" value={r.email} placeholder="Add email" onChange={(e) => change(r, 'email', e.target.value)} aria-label={`Email of ${r.name}`} maxLength={254} />{r.emailFromWebsite && r.email && <div className="mt-0.5 text-[11px] text-[#10784b]">Found on website</div>}{!r.email && r.emailChecked && r.website && <div className="mt-0.5 text-[11px] text-gray-400">None on website</div>}</td>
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
          <Button variant="secondary" loading={busy === 'save'} disabled={!dirty || Boolean(busy)} onClick={() => save(false)}>Update sheet</Button>
          {!t.completed && <Button loading={busy === 'submit'} disabled={Boolean(busy)} onClick={() => setConfirm(true)}>Submit task</Button>}
        </div>
      </div>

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
        {counts.new > 0 && <p className="mt-2 text-sm text-amber-700">{counts.new} business{counts.new === 1 ? ' is' : 'es are'} still New.</p>}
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
        <thead className="text-xs uppercase text-white" style={{ background: 'linear-gradient(90deg, #16a34a 0%, #45CA8A 100%)' }}>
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
