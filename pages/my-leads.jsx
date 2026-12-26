import React, { useCallback, useEffect, useRef, useState } from 'react';
import SideMenu from '../components/sidemenu';
import Header from '../components/header';
import { useSidebar } from '../context/SidebarContext';
import {
  ToastProvider, Button, StatusBadge, LoadingBlock, ErrorBanner, EmptyState, Pagination,
  Modal, Field, inputClass, formatDateTime, useCursorPager, useDebounced, useToast, cx,
} from '../components/crm/ui';
import { FollowupList, CallList } from '../components/crm/Sections';
import MyLeadDrawer from '../components/crm/MyLeadDrawer';
import LeadFormModal from '../components/crm/LeadFormModal';
import { TaskSheet, LeadTasks } from '../components/crm/TaskSheet';
import { AttachmentPicker, useAttachments } from '../components/crm/Attachments';
import { useRouter } from 'next/router';
import { crmFetch } from '../utils/crmClient';
import { LEAD_STATUSES, LEAD_PRIORITIES } from '../lib/crm/constants';
import { Search, Mail, Plus, ChevronRight, X } from 'lucide-react';

// ------------------------------------------------------------ small UI bits

const PRIORITY_DOT = { hot: 'bg-red-500', warm: 'bg-amber-400', cold: 'bg-sky-400' };
const AVATAR_COLORS = ['bg-emerald-100 text-emerald-700', 'bg-sky-100 text-sky-700', 'bg-violet-100 text-violet-700', 'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700', 'bg-teal-100 text-teal-700'];
const toolbarInput = 'h-9 rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20';

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
function avatarColor(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function Avatar({ id, name }) {
  return <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold', avatarColor(id))}>{initials(name)}</span>;
}

function Priority({ value }) {
  const label = LEAD_PRIORITIES.find((x) => x.value === value)?.label || value || 'Warm';
  return <span className="inline-flex items-center gap-1.5 text-sm text-gray-700"><span className={cx('h-2 w-2 rounded-full', PRIORITY_DOT[value] || PRIORITY_DOT.warm)} />{label}</span>;
}

// "Today, 3:49 pm" / "Tomorrow, 10:00 am" / "5 Dec, 3:49 pm"
function shortWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date())) / 86400000);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Tomorrow, ${time}`;
  if (diff === -1) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })}, ${time}`;
}
function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  if (m < 43200) return `${Math.round(m / 1440)}d ago`;
  return formatDateTime(iso).split(',')[0];
}

// Underlined tabs, like most CRMs.
function LineTabs({ tabs, value, onChange }) {
  return (
    <div className="mb-4 flex gap-6 overflow-x-auto border-b border-gray-200" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={cx('-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-0.5 pb-2.5 pt-1 text-sm font-medium transition-colors', value === t.value ? 'border-[var(--brand)] text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800')}>
          {t.label}
          {t.count ? <span className="rounded-full bg-red-50 px-1.5 text-xs font-semibold text-red-600">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

// One slim strip instead of three big cards.
function KpiStrip({ items }) {
  return (
    <div className="mb-5 grid grid-cols-3 divide-x divide-gray-100 rounded-lg border border-gray-200 bg-white">
      {items.map((k) => (
        <button key={k.label} type="button" onClick={k.onClick} disabled={!k.onClick} className={cx('px-4 py-3 text-left', k.onClick && 'hover:bg-gray-50')}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{k.label}</div>
          <div className={cx('mt-0.5 text-xl font-semibold', k.tone || 'text-gray-900')}>{k.value}</div>
        </button>
      ))}
    </div>
  );
}

// One-click email campaign to the employee's own leads. Replies come back to
// the company mailbox and make the lead Hot (admin: Lead Inbox → Hot leads).
function EmailMyLeads({ open, onClose, filters, onSent }) {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [tplId, setTplId] = useState('');
  const [onlyFiltered, setOnlyFiltered] = useState(true);
  const [progress, setProgress] = useState(null);
  const att = useAttachments();
  const hasFilter = Boolean(filters.status || filters.priority);
  const used = onlyFiltered && hasFilter ? { status: filters.status || '', priority: filters.priority || '' } : {};

  useEffect(() => {
    if (!open) return;
    setInfo(null); setError(null);
    crmFetch('/api/crm/my-leads/email', { query: used }).then(setInfo, setError);
  }, [open, onlyFiltered, filters.status, filters.priority]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) { setProgress(null); att.clear(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (id) => {
    setTplId(id);
    const t = info?.templates.find((x) => x.id === id);
    if (t) { setSubject(t.subject); setBody(t.body); }
  };
  const running = progress && !progress.done;
  const send = async () => {
    setProgress({ sent: 0, skipped: 0, failed: 0, audience: 0, done: false });
    try {
      const start = await crmFetch('/api/crm/my-leads/email', { method: 'POST', body: { action: 'start', subject, body, filters: used, attachmentIds: att.ids } });
      let r = { done: false };
      while (!r.done) {
        // eslint-disable-next-line no-await-in-loop
        r = await crmFetch('/api/crm/my-leads/email', { method: 'POST', body: { action: 'send', campaignId: start.campaignId } });
        setProgress(r);
      }
      toast(`Email sent to ${r.sent} lead${r.sent === 1 ? '' : 's'}${r.test ? ' (test mode: sent to the test address)' : ''}`);
      onSent?.();
    } catch (err) {
      toast(err.message, 'error');
      setProgress((p) => (p ? { ...p, done: true, error: err.message } : null));
    }
  };
  const count = Math.min(info?.withEmail || 0, info?.max || 500);
  return (
    <Modal open={open} onClose={running ? undefined : onClose} title="Email my leads" size="md"
      footer={progress?.done ? <Button onClick={onClose}>Close</Button> : (
        <>
          <Button variant="secondary" onClick={onClose} disabled={running}>Cancel</Button>
          <Button onClick={send} loading={running} disabled={!info?.configured || !count || !subject.trim() || !body.trim() || att.uploading} data-testid="send-my-leads-email">Send to {count} lead{count === 1 ? '' : 's'}</Button>
        </>
      )}>
      <div className="space-y-4">
        <ErrorBanner error={error} />
        {info && !info.configured && <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Email is not set up yet. Ask your admin to set the SMTP settings.</div>}
        {info?.testRecipient && <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Test mode is on (set by your admin): up to 10 emails go to the test address instead of your leads.</div>}
        {progress ? (
          <div className="space-y-2 py-4 text-center" data-testid="email-progress">
            <div className="text-3xl font-bold text-[var(--brand-ink)]">{progress.sent}<span className="text-lg font-normal text-gray-400"> / {progress.audience || count}</span></div>
            <div className="text-sm text-gray-600">{progress.done ? (progress.error ? `Stopped: ${progress.error}` : 'Done. Replies will show as Hot leads.') : 'Sending… keep this window open.'}</div>
            <div className="mx-auto h-2 max-w-sm overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-[var(--brand)] transition-all" style={{ width: `${Math.min(100, Math.round(((progress.sent + progress.failed) / Math.max(1, progress.audience || count)) * 100))}%` }} /></div>
            {(progress.failed > 0 || progress.skipped > 0) && <div className="text-xs text-gray-500">{progress.failed ? `${progress.failed} failed` : ''}{progress.failed && progress.skipped ? ' · ' : ''}{progress.skipped ? `${progress.skipped} skipped (no email or unsubscribed)` : ''}</div>}
          </div>
        ) : (
          <>
            <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
              {!info ? 'Counting your leads…' : <><strong>{count}</strong> of your {info.total} lead{info.total === 1 ? '' : 's'} {hasFilter && onlyFiltered ? 'in this filter ' : ''}have an email address.{info.withEmail > info.max ? ` Max ${info.max} per campaign.` : ''}</>}
              {hasFilter && <label className="mt-1 flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={onlyFiltered} onChange={(e) => setOnlyFiltered(e.target.checked)} /> Only leads in the current filter ({[filters.status, filters.priority].filter(Boolean).join(', ')})</label>}
            </div>
            {info?.templates?.length > 0 && (
              <Field label="Template">
                <select className={inputClass} value={tplId} onChange={(e) => pick(e.target.value)} aria-label="Email template">
                  <option value="">Write my own</option>
                  {info.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Subject"><input className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} aria-label="Subject" /></Field>
            <Field label="Message" hint="Placeholders: {{first_name}}, {{name}}, {{company}}, {{product}}, {{employee}}. Replies come to the company inbox and the lead becomes Hot.">
              <textarea className={cx(inputClass, 'min-h-[10rem]')} value={body} onChange={(e) => setBody(e.target.value)} maxLength={20000} aria-label="Message" />
            </Field>
            <AttachmentPicker att={att} disabled={Boolean(running)} onError={(m) => toast(m, 'error')} />
          </>
        )}
      </div>
    </Modal>
  );
}

function LeadsList({ onOpen, reloadKey, onMeta, onAdd, canCreate }) {
  const [filters, setFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(undefined);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const pager = useCursorPager();
  const [emailing, setEmailing] = useState(false);

  useEffect(() => { pager.reset(); }, [filters, search]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await crmFetch('/api/crm/my-leads', { query: { ...filters, search, cursor: pager.cursor, pageSize: 25 } });
      setRows(res.leads);
      setNextCursor(res.nextCursor);
      if (typeof res.total === 'number') setTotal(res.total);
      if (res.followups || res.permissions) onMeta({ followups: res.followups, permissions: res.permissions, total: res.total });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [filters, search, pager.cursor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load, reloadKey]);

  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const anyFilter = filters.status || filters.priority || search;

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-2.5">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input className={cx(toolbarInput, 'w-full pl-8')} placeholder="Search name, company, email…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} aria-label="Search my leads" />
        </div>
        <select className={toolbarInput} value={filters.status || ''} onChange={setF('status')} aria-label="Status filter">
          <option value="">All statuses</option>{LEAD_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
        <select className={toolbarInput} value={filters.priority || ''} onChange={setF('priority')} aria-label="Priority filter">
          <option value="">All priorities</option>{LEAD_PRIORITIES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
        {anyFilter && <button type="button" className="inline-flex h-9 items-center gap-1 px-2 text-sm text-gray-500 hover:text-gray-800" onClick={() => { setFilters({}); setSearchInput(''); }}><X className="h-3.5 w-3.5" />Clear</button>}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setEmailing(true)} data-testid="email-my-leads"><Mail className="h-4 w-4" />Email my leads</button>
          {canCreate && <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--brand)] px-3 text-sm font-medium text-white hover:bg-[var(--brand-22a86a)]" onClick={onAdd}><Plus className="h-4 w-4" />Add lead</button>}
        </div>
      </div>
      <EmailMyLeads open={emailing} onClose={() => setEmailing(false)} filters={filters} onSent={load} />
      {error && <div className="p-3 pb-0"><ErrorBanner error={error} onRetry={load} /></div>}
      {rows === null ? <LoadingBlock /> : rows.length === 0 ? (
        <EmptyState title={anyFilter ? 'No leads match these filters' : 'No leads assigned to you yet'} description={anyFilter ? 'Try clearing the filters.' : 'Leads your admin assigns to you will show up here.'} />
      ) : (
        <div className={cx('overflow-x-auto', loading && 'opacity-60')}>
          <table className="w-full min-w-[880px] text-left text-sm" data-testid="my-leads-table">
            <thead className="border-b border-gray-200 bg-gray-50/80 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-2.5">Lead</th>
                <th className="px-3 py-2.5">Phone</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Priority</th>
                <th className="px-3 py-2.5">Product / source</th>
                <th className="px-3 py-2.5">Last contact</th>
                <th className="px-3 py-2.5">Next follow-up</th>
                <th className="w-10 px-3 py-2.5"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((l) => {
                const overdue = l.nextFollowUpAt && Date.parse(l.nextFollowUpAt) < Date.now();
                const sub = [l.companyName, l.email || l.location].filter(Boolean).join(' · ');
                return (
                  <tr key={l.id} className="group cursor-pointer hover:bg-[var(--brand-f3fbf6)]" onClick={() => onOpen(l.id)}>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <Avatar id={l.id} name={l.fullName} />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-gray-900">{l.fullName}</div>
                          {sub && <div className="max-w-[260px] truncate text-xs text-gray-500">{sub}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-gray-600">{l.phoneMasked || '—'}</td>
                    <td className="px-3 py-2.5"><StatusBadge value={l.status} /></td>
                    <td className="px-3 py-2.5"><Priority value={l.priority} /></td>
                    <td className="px-3 py-2.5">
                      <div className="max-w-[180px] truncate text-gray-700">{l.product || '—'}</div>
                      {(l.campaignName || l.source) && <div className="max-w-[180px] truncate text-xs text-gray-400">{l.campaignName || l.source}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-gray-500">{(l.lastContactedAt || l.lastCallAt) ? ago(l.lastContactedAt || l.lastCallAt) : <span className="text-gray-300">Never</span>}{l.callCount ? <div className="text-xs text-gray-400">{l.callCount} call{l.callCount === 1 ? '' : 's'}</div> : null}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {l.nextFollowUpAt ? (
                        <span className={overdue ? 'font-medium text-red-600' : 'text-gray-700'}>
                          {overdue && <span className="mr-1.5 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-red-600">Overdue</span>}
                          {shortWhen(l.nextFollowUpAt)}
                        </span>
                      ) : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button type="button" aria-label={`Open ${l.fullName}`} className="rounded p-1 text-gray-400 group-hover:text-[var(--brand)]" onClick={(e) => { e.stopPropagation(); onOpen(l.id); }}><ChevronRight className="h-4 w-4" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={pager.page} hasNext={!!nextCursor} total={total} loading={loading} onPrev={pager.prev} onNext={() => pager.next(nextCursor)} />
    </div>
  );
}

function MyFollowups({ onOpen, reloadKey }) {
  const [view, setView] = useState('pending');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await crmFetch('/api/crm/followups', { query: { view, limit: 100 } })); } catch (err) { setError(err); }
  }, [view]);
  useEffect(() => { setData(null); load(); }, [load, reloadKey]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {['pending', 'overdue', 'completed'].map((v) => (
          <Button key={v} size="sm" variant={view === v ? 'primary' : 'secondary'} onClick={() => setView(v)}>
            {v[0].toUpperCase() + v.slice(1)}{data?.counts && v !== 'completed' ? ` (${v === 'pending' ? data.counts.pending : data.counts.overdue})` : ''}
          </Button>
        ))}
      </div>
      <ErrorBanner error={error} onRetry={load} />
      {!data && !error ? <LoadingBlock /> : data && (
        <FollowupList followups={data.followups} showLead onOpenLead={onOpen} onUpdate={async (id, action, note) => { await crmFetch(`/api/crm/followups/${encodeURIComponent(id)}`, { method: 'PATCH', body: { action, note } }); await load(); }} />
      )}
    </div>
  );
}

function MyCalls({ onOpen, onCallingEnabled }) {
  const [rows, setRows] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const pager = useCursorPager();
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await crmFetch('/api/crm/calls', { query: { cursor: pager.cursor, pageSize: 25 } });
      setRows(res.calls); setNextCursor(res.nextCursor); onCallingEnabled(res.callingEnabled);
    } catch (err) { setError(err); } finally { setLoading(false); }
  }, [pager.cursor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-3">
      <ErrorBanner error={error} onRetry={load} />
      {rows === null ? <LoadingBlock /> : (
        <>
          <CallList calls={rows} showLead onOpenLead={onOpen} />
          <div className="rounded-xl bg-white shadow-sm"><Pagination page={pager.page} hasNext={!!nextCursor} loading={loading} onPrev={pager.prev} onNext={() => pager.next(nextCursor)} /></div>
        </>
      )}
    </div>
  );
}

function Workspace() {
  const router = useRouter();
  // ?task=<id> opens that lead task's sheet (from My Tasks).
  const taskId = typeof router.query.task === 'string' ? router.query.task : '';
  const [tab, setTab] = useState('leads');
  useEffect(() => { if (taskId) setTab('tasks'); }, [taskId]);
  const tabParam = typeof router.query.tab === 'string' ? router.query.tab : '';
  useEffect(() => { if (['leads', 'followups', 'calls', 'tasks'].includes(tabParam)) setTab(tabParam); }, [tabParam]);
  const openTask = (id) => router.push({ pathname: router.pathname, query: { ...router.query, task: id } }, undefined, { shallow: true });
  const closeTask = () => { const { task, ...rest } = router.query; router.push({ pathname: router.pathname, query: rest }, undefined, { shallow: true }); };
  const [openId, setOpenId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [meta, setMeta] = useState({ followups: null, permissions: null, total: undefined });
  const [callingEnabled, setCallingEnabled] = useState(false);
  const [adding, setAdding] = useState(false);
  const toast = useToast();

  useEffect(() => {
    crmFetch('/api/crm/calls', { query: { pageSize: 1 } }).then((r) => setCallingEnabled(r.callingEnabled)).catch(() => {});
  }, []);

  const onMeta = useCallback((m) => setMeta((prev) => ({ ...prev, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) })), []);
  const reload = () => setReloadKey((k) => k + 1);

  return (
    <>
      <KpiStrip items={[
        { label: 'My leads', value: meta.total ?? '—', onClick: () => setTab('leads') },
        { label: 'Pending follow-ups', value: meta.followups?.pending ?? '—', tone: 'text-violet-600', onClick: () => setTab('followups') },
        { label: 'Overdue', value: meta.followups?.overdue ?? '—', tone: meta.followups?.overdue ? 'text-red-600' : 'text-gray-900', onClick: () => setTab('followups') },
      ]} />
      <LineTabs value={tab} onChange={setTab} tabs={[
        { value: 'leads', label: 'My leads' },
        { value: 'followups', label: 'Follow-ups', count: meta.followups?.overdue },
        { value: 'calls', label: 'Call history' },
        { value: 'tasks', label: 'Lead tasks' },
      ]} />
      {tab === 'tasks' && (taskId ? <TaskSheet taskId={taskId} onBack={closeTask} callingEnabled={callingEnabled} /> : <LeadTasks onOpen={openTask} />)}
      {tab === 'leads' && <LeadsList onOpen={setOpenId} reloadKey={reloadKey} onMeta={onMeta} canCreate={meta.permissions?.canCreate} onAdd={() => setAdding(true)} />}
      {tab === 'followups' && <MyFollowups onOpen={setOpenId} reloadKey={reloadKey} />}
      {tab === 'calls' && <MyCalls onOpen={setOpenId} onCallingEnabled={setCallingEnabled} />}
      <MyLeadDrawer leadId={openId} onClose={() => setOpenId(null)} onChanged={reload} callingEnabled={callingEnabled} canDelete={meta.permissions?.canDelete} />
      <LeadFormModal
        open={adding}
        onClose={() => setAdding(false)}
        showAssignment={false}
        onSubmit={async (payload) => {
          const res = await crmFetch('/api/crm/my-leads', { method: 'POST', body: payload });
          toast('Lead added');
          reload();
          setOpenId(res.lead.id);
        }}
      />
    </>
  );
}

export default function MyLeadsPage() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  useEffect(() => {
    const update = () => headerRef.current && setHeaderHeight(headerRef.current.offsetHeight);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const marginLeft = !isHydrated ? 270 : isMobile ? 0 : isOpen ? 232 : 64;

  return (
    <div className="bg-[#f7f8fa] min-h-screen flex relative">
      <div className="hidden sm:block fixed top-0 left-0 h-full z-40" style={{ width: 232 }}><SideMenu /></div>
      {mobileSidebarOpen && (
        <div className="sm:hidden fixed inset-0 z-50 bg-white">
          <button className="absolute top-4 right-4 z-60 text-3xl text-gray-500" aria-label="Close sidebar" onClick={() => setMobileSidebarOpen(false)}>&times;</button>
          <SideMenu mobileOverlay />
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen transition-all duration-300" style={{ marginLeft }}>
        <Header ref={headerRef} onMobileSidebarToggle={() => setMobileSidebarOpen((v) => !v)} mobileSidebarOpen={mobileSidebarOpen} />
        <main className="px-3 sm:px-6 pb-12" style={{ paddingTop: headerHeight + 20 }}>
          <div className="max-w-7xl mx-auto">
            <div className="mb-4">
              <h1 className="text-xl font-semibold text-gray-900">My Leads</h1>
              <p className="text-sm text-gray-500">Leads assigned to you. Call, take notes and schedule follow-ups.</p>
            </div>
            <ToastProvider><Workspace /></ToastProvider>
          </div>
        </main>
      </div>
    </div>
  );
}
