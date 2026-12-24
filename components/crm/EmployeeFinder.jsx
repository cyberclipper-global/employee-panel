// Find businesses (employees): the same Google Places search as the admin
// panel, using the key the admin set up once. Phone numbers are masked; new
// businesses go to the shared Data Center marked as found by this employee,
// and "Assign to me" turns them into a calling task (My Tasks → sheet).
import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { Button, ErrorBanner, EmptyState, Field, LoadingBlock, Badge, inputClass, useToast, cx } from './ui';
import { crmFetch } from '../../utils/crmClient';
import { tableWrap, tableCls, theadCls, thCls, tbodyCls, tdCls, rowCls, selectCls } from '../ui/saas';
import { CATEGORIES } from '../../lib/crm/finderCategories';

const MAX_AREAS = 3;
const STATE = {
  mine: ['In my task', 'bg-success-50 text-success-700 ring-success-600/20'],
  taken: ['Given to a colleague', 'bg-gray-100 text-gray-600 ring-gray-500/20'],
  lead: ['Already a lead', 'bg-gray-100 text-gray-600 ring-gray-500/20'],
};

function NotReady({ reason }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-8 text-center" data-testid="finder-not-ready">
      <div className="text-base font-semibold text-gray-900">{reason === 'disabled' ? 'Find businesses is turned off' : 'Find businesses is not set up yet'}</div>
      <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">
        {reason === 'disabled'
          ? 'Your admin has turned off business search for employees. Ask them to switch it on in Find businesses → Google Places settings.'
          : 'Your admin sets this up once in the admin panel (Find businesses → Google Places settings). After that you can search here.'}
      </p>
    </div>
  );
}

export default function EmployeeFinder() {
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);
  const [f, setF] = useState({ category: 'restaurant', keyword: '', areas: '', onlyWithContact: true });
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [claiming, setClaiming] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const toast = useToast();

  useEffect(() => { crmFetch('/api/crm/finder/search').then(setMeta, setError); }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const areas = f.areas.split(/\n|;/).map((a) => a.trim()).filter(Boolean);
  const body = (city, pageToken) => ({ category: f.category, keyword: f.keyword, city, onlyWithContact: f.onlyWithContact, ...(pageToken ? { pageToken } : {}) });

  const search = async (e) => {
    e?.preventDefault();
    if (!areas.length) { setError('Enter at least one city or area'); return; }
    if (areas.length > MAX_AREAS) { setError(`Up to ${MAX_AREAS} areas at a time`); return; }
    setError(null); setSelected(new Set()); setResult(null);
    const merged = new Map();
    const warnings = [];
    const directory = { added: 0, skipped: 0 };
    let nextPage = null; let demo = false;
    for (let k = 0; k < areas.length; k += 1) {
      setProgress({ n: k + 1, of: areas.length, area: areas[k] });
      try {
        const r = await crmFetch('/api/crm/finder/search', { method: 'POST', body: body(areas[k]) });
        setMeta((m) => (m ? { ...m, usedToday: r.usage?.today ?? m.usedToday } : m));
        demo = demo || r.demo;
        directory.added += r.directory?.added || 0;
        directory.skipped += r.directory?.skipped || 0;
        if (r.directory?.error) directory.error = true;
        nextPage = areas.length === 1 && r.nextPageToken ? { token: r.nextPageToken, area: areas[k] } : null;
        r.businesses.forEach((b) => { if (!merged.has(b.id)) merged.set(b.id, { ...b, area: areas[k] }); });
      } catch (err) {
        warnings.push(`${areas[k]}: ${err.message}`);
        if (['google_daily_limit', 'google_off', 'finder_disabled'].includes(err.body?.code)) break;
      }
    }
    setProgress(null);
    const businesses = [...merged.values()];
    if (!businesses.length && warnings.length) setError(warnings.join(' · '));
    setResult({ businesses, warnings, directory, nextPage, demo });
  };

  const loadMore = async () => {
    if (!result?.nextPage) return;
    setMoreBusy(true);
    try {
      const r = await crmFetch('/api/crm/finder/search', { method: 'POST', body: body(result.nextPage.area, result.nextPage.token) });
      setResult((cur) => {
        const ids = new Set(cur.businesses.map((b) => b.id));
        return {
          ...cur,
          businesses: [...cur.businesses, ...r.businesses.filter((b) => !ids.has(b.id)).map((b) => ({ ...b, area: cur.nextPage.area }))],
          directory: { added: cur.directory.added + (r.directory?.added || 0), skipped: cur.directory.skipped + (r.directory?.skipped || 0) },
          nextPage: r.nextPageToken ? { token: r.nextPageToken, area: cur.nextPage.area } : null,
        };
      });
    } catch (err) { toast(err.message, 'error'); } finally { setMoreBusy(false); }
  };

  const rows = result?.businesses || [];
  const pickable = (b) => b.dirId && b.state === 'free' && b.foundByMe;
  const allSel = rows.some(pickable) && rows.filter(pickable).every((b) => selected.has(b.dirId));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const router = useRouter();
  const claim = async () => {
    if (!selected.size) return;
    setClaiming(true);
    try {
      const r = await assignToMe([...selected]);
      toast(`Task created with ${r.assigned} business${r.assigned === 1 ? '' : 'es'}${r.skipped ? ` (${r.skipped} skipped)` : ''}. Opening the sheet…`);
      router.push({ pathname: '/my-leads', query: { ...(router.query.token ? { token: router.query.token } : {}), task: r.taskId } });
    } catch (err) { toast(err.message, 'error'); } finally { setClaiming(false); }
  };

  if (!meta && !error) return <LoadingBlock />;
  if (meta && !meta.available) return <NotReady reason={meta.reason} />;

  return (
    <div className="space-y-4">
      <form onSubmit={search} className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-gray-500">New businesses go to your Data Center. Ones already in the company&apos;s Data Center are skipped.</span>
          {meta && <span className="text-xs text-gray-500" data-testid="finder-usage">{meta.demo ? 'Demo data · ' : ''}{meta.usedToday} of {meta.dailyLimit} company searches used today</span>}
        </div>
        <ErrorBanner error={error} />
        <div className="grid gap-3 md:grid-cols-[1.1fr_1fr_1.4fr]">
          <Field label="Business type">
            <select className={inputClass} value={f.category} onChange={set('category')}>
              <option value="">Any (use keyword)</option>
              {(meta?.categories || []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Keyword (optional)"><input className={inputClass} value={f.keyword} onChange={set('keyword')} placeholder="e.g. pizza, dental" maxLength={40} /></Field>
          <Field label="Cities or areas" required hint={`One per line, up to ${MAX_AREAS}`}>
            <textarea className={inputClass} rows={Math.min(3, Math.max(1, areas.length || 1))} value={f.areas} onChange={set('areas')} placeholder={'e.g. Baner, Pune'} maxLength={300} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.onlyWithContact} onChange={set('onlyWithContact')} /> Only businesses with a phone, email or website</label>
          <Button type="submit" loading={Boolean(progress)}>{progress ? `Searching ${progress.n} of ${progress.of}…` : 'Search'}</Button>
        </div>
      </form>

      {result && (
        <div className={tableWrap}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 p-3">
            <div className="text-sm text-gray-700">
              <strong>{rows.length}</strong> businesses{result.demo && <span className="ml-1 text-xs text-gray-500">(demo data, not real businesses)</span>}
              <div className="mt-0.5 text-xs text-[var(--brand-ink)]" data-testid="employee-directory-result">{result.directory.added} new added to Data Center{result.directory.skipped ? `, ${result.directory.skipped} already there` : ''} · <a className="underline" href="/my-data-center">Open my Data Center</a></div>
              {result.directory.error && <div className="mt-0.5 text-xs text-red-600" data-testid="directory-save-error">These results could not be saved to the Data Center, so your admin will not see them. Please tell your admin.</div>}
            </div>
            <Button disabled={!selected.size} loading={claiming} onClick={claim} data-testid="finder-assign">Assign {selected.size || ''} to me</Button>
          </div>
          {result.warnings.length > 0 && <div className="border-b border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">{result.warnings.join(' · ')}</div>}
          {!rows.length ? (
            <EmptyState title="No businesses found" description="Try another type, a keyword or another area." />
          ) : (
            <div className="overflow-x-auto">
              <table className={tableCls} data-testid="employee-finder-table">
                <thead className={theadCls}>
                  <tr>
                    <th className={thCls}><input type="checkbox" checked={allSel} onChange={() => setSelected(allSel ? new Set() : new Set(rows.filter(pickable).map((b) => b.dirId)))} aria-label="Select all" /></th>
                    <th className={thCls}>Business</th><th className={thCls}>Phone</th><th className={thCls}>Email</th><th className={thCls}>Website</th><th className={thCls}>Address</th>
                  </tr>
                </thead>
                <tbody className={tbodyCls}>
                  {rows.map((b) => (
                    <tr key={b.id} className={cx(rowCls, 'align-top')}>
                      <td className={tdCls}><input type="checkbox" disabled={!pickable(b)} checked={selected.has(b.dirId)} onChange={() => toggle(b.dirId)} aria-label={`Select ${b.name}`} /></td>
                      <td className={cx(tdCls, 'whitespace-normal')}>
                        <div className="font-medium text-gray-900">{b.name}</div>
                        <div className="text-xs capitalize text-gray-500">{b.type}{areas.length > 1 && b.area ? ` · ${b.area}` : ''}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {b.demo && <Badge className="bg-purple-50 text-purple-700 ring-purple-600/20">Demo</Badge>}
                          {typeof b.rating === 'number' && <Badge className="bg-yellow-50 text-yellow-800 ring-yellow-600/20">★ {b.rating.toFixed(1)}</Badge>}
                          {STATE[b.state] && <Badge className={STATE[b.state][1]}>{STATE[b.state][0]}</Badge>}
                          {b.state === 'free' && !b.foundByMe && <Badge className="bg-gray-100 text-gray-600 ring-gray-500/20">Found by a colleague</Badge>}
                        </div>
                      </td>
                      <td className={cx(tdCls, 'font-mono text-xs')}>{b.phoneMasked || <span className="text-gray-300">—</span>}</td>
                      <td className={tdCls}>{b.email || <span className="text-gray-300">—</span>}</td>
                      <td className={cx(tdCls, 'max-w-[200px] truncate')}>{b.website ? <a className="text-[var(--brand-ink)] underline" href={b.website} target="_blank" rel="noopener noreferrer nofollow">{b.website.replace(/^https?:\/\/(www\.)?/, '')}</a> : <span className="text-gray-300">—</span>}</td>
                      <td className={cx(tdCls, 'min-w-[200px] whitespace-normal text-xs text-gray-600')}>{b.address || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result.nextPage && <div className="border-t border-gray-100 p-3 text-center"><Button variant="secondary" loading={moreBusy} onClick={loadMore}>Load 20 more</Button></div>}
          <div className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500">Phone numbers are hidden. Select businesses and use Assign to me: they become a task in My Tasks, where you call them and update each one.</div>
        </div>
      )}
    </div>
  );
}

// ---- My Data Center -----------------------------------------------------------

// "Assign to me": makes a calling task from businesses I found.
const assignToMe = (ids) => crmFetch('/api/crm/finder/my-data', { method: 'POST', body: { action: 'assign', ids } });

const VIEW = [
  { value: 'all', label: 'All' },
  { value: 'free', label: 'Not assigned' },
  { value: 'task', label: 'In my tasks' },
  { value: 'other', label: 'Taken / lead' },
];
const viewOf = (it) => (it.assignable ? 'free' : it.state === 'mine' ? 'task' : 'other');
const STATUS_BADGE = {
  new: 'bg-gray-100 text-gray-700 ring-gray-500/20',
  contacted: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  interested: 'bg-success-50 text-success-700 ring-success-600/20',
  follow_up: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  not_interested: 'bg-red-50 text-red-700 ring-red-600/20',
  converted: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  lost: 'bg-gray-100 text-gray-600 ring-gray-500/20',
};

// Calendar day (YYYY-MM-DD) in this computer's time zone.
const localDay = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label]));
const categoryLabel = (v) => CATEGORY_LABEL[v] || v || 'Other';
const dayLabel = (v) => new Date(`${v}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function MyDataCenter() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const [day, setDay] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();
  useEffect(() => { crmFetch('/api/crm/finder/my-data').then(setData, setError); }, []);
  // Selections are cleared when the filters change, so nothing hidden stays ticked.
  useEffect(() => { setSelected(new Set()); }, [view, q, day, category]);

  const items = data?.items || [];
  // Each filter's list is counted with the OTHER filters applied, so picking
  // a date shows only the categories found that day (and the other way round).
  const term = q.trim().toLowerCase();
  const tests = {
    view: (it) => view === 'all' || viewOf(it) === view,
    day: (it) => !day || localDay(it.firstSeenAt) === day,
    category: (it) => !category || (it.category || '') === category,
    q: (it) => !term || `${it.name} ${it.city} ${it.category} ${categoryLabel(it.category)} ${it.address}`.toLowerCase().includes(term),
  };
  const matches = (it, except) => Object.entries(tests).every(([k, fn]) => k === except || fn(it));
  const rows = useMemo(() => items.filter((it) => matches(it)), [items, view, term, day, category]); // eslint-disable-line react-hooks/exhaustive-deps
  const tally = (key, valueOf) => items.reduce((m, it) => { if (matches(it, key)) { const v = valueOf(it); m.set(v, (m.get(v) || 0) + 1); } return m; }, new Map());
  const dayCounts = tally('day', (it) => localDay(it.firstSeenAt));
  if (day && !dayCounts.has(day)) dayCounts.set(day, 0);
  const days = [...dayCounts].filter(([v]) => v).sort((a, b) => b[0].localeCompare(a[0]));
  const catCounts = tally('category', (it) => it.category || '');
  if (category && !catCounts.has(category)) catCounts.set(category, 0);
  const cats = [...catCounts].filter(([v]) => v).sort((a, b) => categoryLabel(a[0]).localeCompare(categoryLabel(b[0])));
  const counts = items.filter((it) => matches(it, 'view')).reduce((m, it) => ({ ...m, all: m.all + 1, [viewOf(it)]: (m[viewOf(it)] || 0) + 1 }), { all: 0 });
  const shown = rows.slice(0, 500);
  const free = shown.filter((it) => it.assignable);
  const allSel = free.length > 0 && free.every((it) => selected.has(it.id));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const label = (v) => (v === 'new' ? 'Not contacted' : data?.statuses.find((s) => s.value === v)?.label || v);
  const openTask = (taskId) => router.push({ pathname: '/my-leads', query: { ...(router.query.token ? { token: router.query.token } : {}), task: taskId } });

  const assign = async () => {
    if (!selected.size) return;
    if (selected.size > 200) { toast('Up to 200 businesses per task', 'error'); return; }
    setBusy(true);
    try {
      const r = await assignToMe([...selected]);
      toast(`Task created with ${r.assigned} business${r.assigned === 1 ? '' : 'es'}${r.skipped ? ` (${r.skipped} skipped)` : ''}. Opening the sheet…`);
      openTask(r.taskId);
    } catch (err) { toast(err.message, 'error'); setBusy(false); }
  };

  if (error) return <ErrorBanner error={error} />;
  if (!data) return <LoadingBlock />;
  return (
    <div data-testid="my-data-center">
      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-100 sm:grid-cols-4">
        {[['Found by me', counts.all], ['Not assigned', counts.free || 0], ['In my tasks', counts.task || 0], ['Contacted', items.filter((i) => matches(i, 'view') && i.status !== 'new').length]].map(([l, v]) => (
          <div key={l} className="bg-white px-4 py-3"><div className="text-xs text-gray-500">{l}</div><div className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">{v}</div></div>
        ))}
      </div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="max-w-full overflow-x-auto">
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
            {VIEW.map((o) => (
              <button key={o.value} type="button" onClick={() => setView(o.value)} className={cx('inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium', view === o.value ? 'bg-[var(--brand-soft)] text-[var(--brand-ink)]' : 'text-gray-600 hover:bg-gray-50')}>
                {o.label}<span className="rounded bg-gray-100 px-1.5 text-xs tabular-nums text-gray-500">{counts[o.value] || 0}</span>
              </button>
            ))}
          </div>
        </div>
        <select className={cx(selectCls, 'sm:ml-auto')} value={day} onChange={(e) => setDay(e.target.value)} aria-label="Found on" data-testid="filter-day">
          <option value="">All dates</option>
          {days.map(([v, n]) => <option key={v} value={v}>{dayLabel(v)} ({n})</option>)}
        </select>
        <select className={selectCls} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" data-testid="filter-category">
          <option value="">All categories</option>
          {cats.map(([v, n]) => <option key={v} value={v}>{categoryLabel(v)} ({n})</option>)}
        </select>
        {(day || category) && <button type="button" className="text-sm text-gray-500 underline hover:text-gray-800" onClick={() => { setDay(''); setCategory(''); }}>Clear</button>}
        <input className={cx(inputClass, 'h-9 py-0 sm:w-52')} placeholder="Search name, city…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <Button className="whitespace-nowrap" disabled={!selected.size} loading={busy} onClick={assign} data-testid="assign-to-me">Assign {selected.size || ''} to me</Button>
      </div>
      <div className={cx(tableWrap, 'overflow-x-auto')}>
        <table className={tableCls} data-testid="my-data-table">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}><input type="checkbox" disabled={!free.length} checked={allSel} onChange={() => setSelected(allSel ? new Set() : new Set(free.map((it) => it.id)))} aria-label="Select all not assigned" /></th>
              <th className={thCls}>Business</th><th className={thCls}>Phone</th><th className={thCls}>Email</th><th className={thCls}>City</th><th className={thCls}>Status</th><th className={thCls}>Task</th><th className={thCls}>Found on</th>
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {shown.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-gray-400">{items.length ? 'Nothing matches.' : 'Nothing here yet. Businesses you find with Find businesses show up here.'}</td></tr>}
            {shown.map((it) => (
              <tr key={it.id} className={cx(rowCls, selected.has(it.id) && 'bg-[var(--brand-f0fbf5)]')}>
                <td className={tdCls}><input type="checkbox" disabled={!it.assignable} checked={selected.has(it.id)} onChange={() => toggle(it.id)} aria-label={`Select ${it.name}`} /></td>
                <td className={cx(tdCls, 'max-w-[260px] whitespace-normal')}>
                  <div className="font-medium text-gray-900">{it.name}</div>
                  <div className="text-xs text-gray-500">{categoryLabel(it.category)}{it.demo ? ' · demo' : ''}</div>
                </td>
                <td className={cx(tdCls, 'font-mono text-xs')}>{it.phoneMasked || '—'}</td>
                <td className={tdCls}>{it.email || '—'}</td>
                <td className={tdCls}>{it.city || '—'}</td>
                <td className={tdCls}><Badge className={STATUS_BADGE[it.status] || STATUS_BADGE.new}>{label(it.status)}</Badge></td>
                <td className={cx(tdCls, 'text-xs')}>
                  {it.taskId ? <button type="button" className="font-medium text-[var(--brand-ink)] underline" onClick={() => openTask(it.taskId)}>Open sheet</button>
                    : it.assignable ? <span className="text-gray-500">Not assigned</span>
                      : it.state === 'mine' ? <span className="text-gray-500">In My Leads</span>
                        : <span className="text-gray-400">{it.state === 'taken' ? 'Given to a colleague' : 'Already a lead'}</span>}
                </td>
                <td className={cx(tdCls, 'text-xs text-gray-500')}>{it.firstSeenAt ? new Date(it.firstSeenAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">Only businesses you found are listed. Select the ones not assigned yet and click Assign to me: they become a task in My Tasks, where you call them and set a status for each. You can submit the task once every business has a status.</p>
    </div>
  );
}
