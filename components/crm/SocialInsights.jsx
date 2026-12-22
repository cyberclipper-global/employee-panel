// Social → Insights: Facebook Page and Instagram numbers for one account.
import React, { useEffect, useMemo, useState } from 'react';
import { Button, ErrorBanner, LoadingBlock, EmptyState, inputClass, cx, formatDate } from './ui';
import { crmFetch } from '../../utils/crmClient';

const BRAND = 'var(--brand)';
const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-IN') : '—');

// Single-series daily bar chart: one axis, recessive grid, hover tooltip,
// and a table view so the numbers are never only in the picture.
function DailyBars({ title, series, hint }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const W = 640; const H = 160; const PAD_L = 36; const PAD_B = 18; const PAD_T = 8;
  const max = Math.max(1, ...series.map((p) => p.value));
  const n = series.length || 1;
  const slot = (W - PAD_L) / n;
  const bw = Math.max(2, slot - 2); // 2px surface gap between bars
  const y = (v) => PAD_T + (H - PAD_T - PAD_B) * (1 - v / max);
  const total = series.reduce((a, p) => a + p.value, 0);
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-gray-800">{title}</div>
          <div className="text-xs text-gray-500">{fmt(total)} in total{hint ? ` · ${hint}` : ''}</div>
        </div>
        <button type="button" className="text-xs text-[var(--brand-ink)] underline" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show table'}</button>
      </div>
      {table ? (
        <div className="max-h-48 overflow-y-auto">
          <table className="w-full text-xs"><thead><tr className="text-left text-gray-500"><th className="py-1">Date</th><th className="py-1 text-right">{title}</th></tr></thead>
            <tbody>{series.slice().reverse().map((p) => <tr key={p.date} className="border-t border-gray-100"><td className="py-1">{p.date}</td><td className="py-1 text-right tabular-nums">{fmt(p.value)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" role="img" aria-label={`${title}, daily`} onMouseLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={PAD_L} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="#e5e7eb" strokeWidth="1" />
                <text x={PAD_L - 6} y={y(max * f) + 3} textAnchor="end" fontSize="10" fill="#6b7280">{fmt(Math.round(max * f))}</text>
              </g>
            ))}
            {series.map((p, i) => {
              const x = PAD_L + i * slot + 1;
              const top = y(p.value);
              const h = Math.max(0, H - PAD_B - top);
              const r = Math.min(4, bw / 2, h);
              return (
                <g key={p.date} onMouseEnter={() => setHover(i)}>
                  <rect x={PAD_L + i * slot} y={PAD_T} width={slot} height={H - PAD_T - PAD_B} fill="transparent" />
                  {h > 0 && <path d={`M${x},${H - PAD_B} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - PAD_B} Z`} fill={BRAND} opacity={hover === null || hover === i ? 1 : 0.45} />}
                </g>
              );
            })}
            <line x1={PAD_L} x2={W} y1={H - PAD_B} y2={H - PAD_B} stroke="#d1d5db" />
            {series.length > 0 && <>
              <text x={PAD_L} y={H - 4} fontSize="10" fill="#6b7280">{series[0].date}</text>
              <text x={W} y={H - 4} fontSize="10" fill="#6b7280" textAnchor="end">{series[series.length - 1].date}</text>
            </>}
          </svg>
          {hover !== null && series[hover] && (
            <div className="pointer-events-none absolute top-0 rounded-md bg-gray-900 px-2 py-1 text-xs text-white shadow" style={{ left: `${Math.min(80, ((PAD_L + hover * slot) / W) * 100)}%` }}>
              {series[hover].date}: <strong>{fmt(series[hover].value)}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// All numbers for one account in one compact grid (no big boxes).
// cells: [{ label, value, unavailable?, hint? }]
function MetricGrid({ cells }) {
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="grid grid-cols-2 gap-px bg-gray-100 sm:grid-cols-3 lg:grid-cols-4">
        {cells.map((c) => (
          <div key={c.label} className="bg-white px-4 py-3" title={c.unavailable ? 'Not available from Facebook for this account' : c.hint || undefined}>
            <div className="truncate text-xs text-gray-500">{c.label}</div>
            <div className={cx('mt-1 text-xl font-semibold tabular-nums', c.unavailable ? 'text-gray-300' : 'text-gray-900')}>{c.unavailable ? '—' : fmt(c.value)}</div>
            {c.unavailable ? <div className="text-[11px] text-gray-400">Not available</div> : c.hint ? <div className="truncate text-[11px] text-gray-400">{c.hint}</div> : null}
          </div>
        ))}
        {/* Fill the last row so the grid has no grey holes. */}
        {Array.from({ length: (4 - (cells.length % 4)) % 4 }).map((_, i) => <div key={`f${i}`} className="hidden bg-white lg:block" />)}
      </div>
    </div>
  );
}
const metricCells = (metrics) => (metrics || []).map((m) => ({ label: m.label, value: m.total, unavailable: m.unavailable, hint: m.hint }));

// Recent posts as a table: post, date, numbers.
function PostsTable({ title, rows, cols, error }) {
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="border-b border-gray-100 px-4 py-2.5 text-sm font-semibold text-gray-900">{title}</div>
      {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
      {!rows.length && !error ? <p className="px-4 py-6 text-center text-sm text-gray-400">No posts yet.</p> : rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50/80 text-left text-[11px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-2 font-medium">Post</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Date</th>
                {cols.map((c) => <th key={c} className="px-4 py-2 text-right font-medium">{c}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => (
                <tr key={r.id} className={cx('hover:bg-gray-50/70', r.url && 'cursor-pointer')} onClick={() => r.url && window.open(r.url, '_blank', 'noopener')}>
                  <td className="px-4 py-2">
                    <div className="flex min-w-0 items-center gap-3">
                      {r.image ? <img src={r.image} alt="" className="h-9 w-9 flex-none rounded object-cover" /> : <div className="h-9 w-9 flex-none rounded bg-gray-100" />}
                      <span className="line-clamp-1 max-w-[420px] text-gray-800">{r.text || <span className="text-gray-400">No text</span>}</span>
                      {r.type && <span className="flex-none rounded bg-gray-100 px-1.5 text-[10px] font-medium uppercase text-gray-600">{r.type}</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-gray-500">{r.date ? formatDate(r.date) : '—'}</td>
                  {r.stats.map((v, i) => <td key={cols[i]} className="px-4 py-2 text-right tabular-nums text-gray-800">{fmt(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const unavailableNote = (list) => {
  const off = (list || []).filter((m) => m.unavailable);
  if (!off.length) return null;
  return <p className="text-xs text-gray-500">Not available for this account: {off.map((m) => m.label).join(', ')}. This usually means a missing permission (read_insights / instagram_manage_insights) or a metric Meta has retired.</p>;
};

export default function SocialInsights({ accounts }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [days, setDays] = useState(28);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = useMemo(() => async () => {
    if (!accountId) return;
    setLoading(true); setError(null);
    try { setData(await crmFetch('/api/crm/social/insights', { query: { accountId, days } })); } catch (err) { setError(err); } finally { setLoading(false); }
  }, [accountId, days]);
  useEffect(() => { load(); }, [load]);

  if (!accounts.length) return <EmptyState title="No accounts yet" description="Your admin has not connected a Facebook Page yet." />;
  const fb = data?.facebook;
  const ig = data?.instagram;
  const metric = (list, key) => (list || []).find((m) => m.key === key);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={cx(inputClass, 'h-9 py-0 text-sm sm:w-auto')} value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Account">
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.instagram ? ` + @${a.instagram.username}` : ''}</option>)}
        </select>
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5" role="tablist" aria-label="Period">
          {[7, 28, 90].map((d) => <button key={d} type="button" role="tab" aria-selected={days === d} onClick={() => setDays(d)} className={cx('h-8 rounded-md px-3 text-sm font-medium', days === d ? 'bg-[var(--brand-soft)] text-[var(--brand-ink)]' : 'text-gray-600 hover:bg-gray-50')}>{d} days</button>)}
        </div>
        <Button variant="ghost" size="sm" onClick={load} loading={loading}>Refresh</Button>
        {data && <span className="ml-auto text-xs text-gray-500">{formatDate(data.since)} – {formatDate(data.until)}</span>}
      </div>
      <ErrorBanner error={error} onRetry={load} />
      {!data && !error && <LoadingBlock label="Loading insights from Facebook…" />}
      {data && (
        <>
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              {fb.picture && <img src={fb.picture} alt="" className="h-6 w-6 rounded-full" />}
              <h3 className="text-sm font-semibold text-gray-900">Facebook · {fb.name}</h3>
              {fb.link && <a href={fb.link} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--brand-ink)] underline">Open Page</a>}
            </div>
            {fb.error && <ErrorBanner error={fb.error} />}
            <MetricGrid
              cells={[
                { label: 'Followers', value: fb.followers },
                { label: 'Page likes', value: fb.likes },
                ...['page_impressions_unique', 'page_post_engagements'].map((k) => metric(fb.metrics, k)).filter(Boolean).map((m) => ({ label: `${m.label} (${days} days)`, value: m.total, unavailable: m.unavailable })),
                ...metricCells(fb.metrics.filter((m) => !['page_impressions_unique', 'page_post_engagements'].includes(m.key))),
              ]}
            />
            <div className="grid gap-3 lg:grid-cols-2">
              {fb.metrics.filter((m) => !m.unavailable && m.series?.length).slice(0, 4).map((m) => <DailyBars key={m.key} title={m.label} series={m.series} hint={m.hint} />)}
            </div>
            {unavailableNote(fb.metrics)}
            <PostsTable
              title="Recent Facebook posts"
              error={fb.postsError}
              cols={['Reactions', 'Comments', 'Shares']}
              rows={fb.posts.map((p) => ({ id: p.id, image: p.image, text: p.message, date: p.createdAt, url: p.url, stats: [p.reactions, p.comments, p.shares] }))}
            />
          </section>

          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              {ig?.picture && <img src={ig.picture} alt="" className="h-6 w-6 rounded-full" />}
              Instagram{ig ? ` · @${ig.username}` : ''}
            </h3>
            {!ig ? (
              <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-500">No Instagram business account is linked to this Page. Link it in the Instagram app (Settings → Account type → Business, then link the Facebook Page) and add the Page again.</p>
            ) : (
              <>
                {ig.error && <ErrorBanner error={ig.error} />}
                <MetricGrid
                  cells={[
                    { label: 'Followers', value: ig.followers },
                    { label: 'Following', value: ig.following },
                    { label: 'Posts', value: ig.posts },
                    ...metricCells(ig.metrics),
                  ]}
                />
                {ig.followerSeries && !ig.followerSeries.unavailable && ig.followerSeries.series.length > 0 && (
                  <DailyBars title="New followers per day" series={ig.followerSeries.series} hint={ig.followerSeries.days < days ? `Instagram shows the last ${ig.followerSeries.days} days` : ''} />
                )}
                {unavailableNote([...ig.metrics, ...(ig.followerSeries ? [ig.followerSeries] : [])])}
                <PostsTable
                  title="Recent Instagram posts and Reels"
                  error={ig.mediaError}
                  cols={['Likes', 'Comments']}
                  rows={ig.media.map((m) => ({ id: m.id, image: m.image, text: m.caption, date: m.createdAt, url: m.url, type: m.type, stats: [m.likes, m.comments] }))}
                />
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
