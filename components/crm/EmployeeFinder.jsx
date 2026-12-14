// Find businesses (employees): the same Google Places search as the admin
// panel, using the key the admin set up once. Phone numbers are masked; new
// businesses go to the shared Data Center marked as found by this employee,
// and "Add to my leads" makes them leads assigned to them.
import React, { useEffect, useMemo, useState } from 'react';
import { Button, ErrorBanner, EmptyState, Field, LoadingBlock, Badge, inputClass, useToast, cx } from './ui';
import { crmFetch } from '../../utils/crmClient';
import { tableWrap, tableCls, theadCls, thCls, tbodyCls, tdCls, rowCls } from '../ui/saas';

const MAX_AREAS = 3;
const STATE = {
  mine: ['In my list', 'bg-success-50 text-success-700 ring-success-600/20'],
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
  const pickable = (b) => b.dirId && b.state === 'free' && (b.hasPhone || b.email);
  const allSel = rows.some(pickable) && rows.filter(pickable).every((b) => selected.has(b.dirId));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const claim = async () => {
    if (!selected.size) return;
    setClaiming(true);
    try {
      const r = await crmFetch('/api/crm/finder/my-data', { method: 'POST', body: { action: 'claim', ids: [...selected] } });
      toast(`${r.claimed} added to My Leads${r.unavailable ? `, ${r.unavailable} already taken` : ''}${r.errors?.length ? ` · ${r.errors[0]}` : ''}`);
      setResult((cur) => ({ ...cur, businesses: cur.businesses.map((b) => (selected.has(b.dirId) ? { ...b, state: 'mine' } : b)) }));
      setSelected(new Set());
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
            <Button disabled={!selected.size} loading={claiming} onClick={claim}>Add {selected.size || ''} to My Leads</Button>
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
          <div className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500">Phone numbers are hidden. Add a business to My Leads to call it from the panel.</div>
        </div>
      )}
    </div>
  );
}

// ---- My Data Center -----------------------------------------------------------

const VIEW = [
  { value: 'all', label: 'All' },
  { value: 'not', label: 'Not contacted' },
  { value: 'done', label: 'Contacted' },
  { value: 'found', label: 'Found by me' },
  { value: 'given', label: 'Given to me' },
];

export function MyDataCenter() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [edits, setEdits] = useState({});
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const load = () => crmFetch('/api/crm/finder/my-data').then((r) => { setData(r); setEdits({}); }, setError);
  useEffect(() => { load(); }, []);

  const items = data?.items || [];
  const rowOf = (it) => ({ ...it, ...(edits[it.id] || {}) });
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items.filter((it) => {
      if (view === 'not' && it.status !== 'new') return false;
      if (view === 'done' && it.status === 'new') return false;
      if (view === 'found' && !it.foundByMe) return false;
      if (view === 'given' && !(it.state === 'mine' && !it.foundByMe)) return false;
      return !term || `${it.name} ${it.city} ${it.category} ${it.address}`.toLowerCase().includes(term);
    });
  }, [items, view, q]);
  const counts = {
    all: items.length,
    not: items.filter((i) => i.status === 'new').length,
    done: items.filter((i) => i.status !== 'new').length,
    found: items.filter((i) => i.foundByMe).length,
    given: items.filter((i) => i.state === 'mine' && !i.foundByMe).length,
  };
  const dirty = Object.keys(edits).length;
  const edit = (id, k, v) => setEdits((e) => ({ ...e, [id]: { ...(e[id] || {}), [k]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      const out = Object.entries(edits).map(([id, ch]) => { const it = items.find((x) => x.id === id); return { id, status: ch.status ?? it.status, reason: ch.reason ?? it.reason, email: ch.email ?? '' }; });
      const r = await crmFetch('/api/crm/finder/my-data', { method: 'PUT', body: { rows: out } });
      toast(`${r.saved} saved${r.leadsCreated ? `, ${r.leadsCreated} new leads` : ''}${r.errors?.length ? ` · ${r.errors[0]}` : ''}`, r.errors?.length ? 'error' : undefined);
      await load();
    } catch (err) { toast(err.message, 'error'); } finally { setSaving(false); }
  };

  if (error) return <ErrorBanner error={error} />;
  if (!data) return <LoadingBlock />;
  return (
    <div data-testid="my-data-center">
      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-100 sm:grid-cols-4">
        {[['My businesses', counts.all], ['Not contacted', counts.not], ['Contacted', counts.done], ['Found by me', counts.found]].map(([l, v]) => (
          <div key={l} className="bg-white px-4 py-3"><div className="text-xs text-gray-500">{l}</div><div className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">{v}</div></div>
        ))}
      </div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="max-w-full overflow-x-auto">
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
            {VIEW.map((o) => (
              <button key={o.value} type="button" onClick={() => setView(o.value)} className={cx('inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium', view === o.value ? 'bg-[var(--brand-soft)] text-[var(--brand-ink)]' : 'text-gray-600 hover:bg-gray-50')}>
                {o.label}<span className="rounded bg-gray-100 px-1.5 text-xs tabular-nums text-gray-500">{counts[o.value]}</span>
              </button>
            ))}
          </div>
        </div>
        <input className={cx(inputClass, 'h-9 py-0 sm:ml-auto sm:w-56')} placeholder="Search name, city…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <Button disabled={!dirty} loading={saving} onClick={save}>Save {dirty || ''}</Button>
      </div>
      <div className={cx(tableWrap, 'overflow-x-auto')}>
        <table className={tableCls} data-testid="my-data-table">
          <thead className={theadCls}>
            <tr><th className={thCls}>Business</th><th className={thCls}>Phone</th><th className={thCls}>Email</th><th className={thCls}>City</th><th className={thCls}>How</th><th className={thCls}>Status</th><th className={thCls}>Note</th><th className={thCls}>Updated</th></tr>
          </thead>
          <tbody className={tbodyCls}>
            {rows.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-gray-400">{items.length ? 'Nothing matches.' : 'Nothing here yet. Use Find businesses, or wait for your admin to give you a list.'}</td></tr>}
            {rows.slice(0, 500).map((raw) => {
              const it = rowOf(raw);
              return (
                <tr key={it.id} className={cx(rowCls, edits[it.id] && 'bg-amber-50/40')}>
                  <td className={cx(tdCls, 'max-w-[240px] whitespace-normal')}>
                    <div className="font-medium text-gray-900">{it.name}</div>
                    <div className="text-xs text-gray-500">{it.category}{it.demo ? ' · demo' : ''}</div>
                  </td>
                  <td className={cx(tdCls, 'font-mono text-xs')}>{it.phoneMasked || '—'}</td>
                  <td className={tdCls}>{it.editable && !raw.email ? <input className={cx(inputClass, 'h-8 !w-48 py-0 text-xs')} placeholder="Add email" value={it.email} onChange={(e) => edit(it.id, 'email', e.target.value)} aria-label={`Email for ${it.name}`} /> : (it.email || '—')}</td>
                  <td className={tdCls}>{it.city || '—'}</td>
                  <td className={cx(tdCls, 'text-xs text-gray-600')}>{it.fromTask ? 'Task from admin' : it.state === 'mine' && !it.foundByMe ? 'Given to me' : it.foundByMe ? 'Found by me' : '—'}{it.state === 'taken' && <div className="text-gray-400">Given to a colleague</div>}{it.state === 'lead' && <div className="text-gray-400">Already a lead</div>}</td>
                  <td className={tdCls}>
                    <select className={cx(inputClass, 'h-8 !w-40 py-0 text-xs')} disabled={!it.editable} value={it.status} onChange={(e) => edit(it.id, 'status', e.target.value)} aria-label={`Status for ${it.name}`}>
                      {data.statuses.map((s) => <option key={s.value} value={s.value}>{s.value === 'new' ? 'Not contacted' : s.label}</option>)}
                    </select>
                  </td>
                  <td className={tdCls}><input className={cx(inputClass, 'h-8 w-48 py-0 text-xs')} disabled={!it.editable} placeholder="Note" value={it.reason} maxLength={500} onChange={(e) => edit(it.id, 'reason', e.target.value)} aria-label={`Note for ${it.name}`} /></td>
                  <td className={cx(tdCls, 'text-xs text-gray-500')}>{it.updatedAt ? new Date(it.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">Phone numbers are hidden. Any status other than &quot;Not contacted&quot; adds the business to My Leads, where you can call it. Your admin sees these updates.</p>
    </div>
  );
}
