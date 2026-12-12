// Shared building blocks for the compact "SaaS" page layout used across the
// admin panel: a small page heading, one KPI strip, a slim toolbar and tables
// with a light header. Colours come from the theme variables so the green and
// blue themes both apply.

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const COLS = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4", 5: "sm:grid-cols-5", 6: "sm:grid-cols-6" };

// items: [{ label, value, hint?, tone? }] where tone is "brand" | "success" | "warn" | "danger"
export function KpiStrip({ items }) {
  const tone = {
    brand: "text-[var(--brand-strong)]",
    success: "text-success-700",
    warn: "text-amber-600",
    danger: "text-red-600",
  };
  return (
    <div className="mb-5 overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className={`grid grid-cols-2 gap-px bg-gray-100 ${COLS[items.length] || "sm:grid-cols-4"}`}>
        {items.map((it) => (
          <div key={it.label} className="bg-white px-4 py-3">
            <div className="text-xs text-gray-500">{it.label}</div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone[it.tone] || "text-gray-900"}`}>{it.value}</div>
            {it.hint && <div className="mt-0.5 text-xs text-gray-400">{it.hint}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

export const inputCls =
  "h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 placeholder-gray-400 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-soft)]";
export const selectCls =
  "h-9 rounded-lg border border-gray-300 bg-white px-2.5 text-sm text-gray-700 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-soft)]";
export const primaryBtn =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-sm font-medium text-white hover:bg-[var(--brand-strong)] disabled:opacity-50";
export const secondaryBtn =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

export function SearchInput({ value, onChange, placeholder }) {
  return (
    <div className="relative min-w-0 flex-1">
      <svg className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <circle cx="11" cy="11" r="7" />
        <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
      </svg>
      <input type="text" className={`${inputCls} pl-8`} placeholder={placeholder} value={value} onChange={onChange} />
    </div>
  );
}

export function Toolbar({ children }) {
  return <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">{children}</div>;
}

// Segmented control: options [{ value, label, count? }]
export function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors ${
              on ? "bg-[var(--brand-soft)] text-[var(--brand-ink)]" : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            {o.label}
            {o.count != null && (
              <span className={`rounded px-1.5 text-xs tabular-nums ${on ? "bg-white/70" : "bg-gray-100 text-gray-500"}`}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const tableWrap = "overflow-hidden rounded-xl border border-gray-200 bg-white";
export const tableCls = "min-w-full text-sm";
export const theadCls = "bg-gray-50/80 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500";
export const thCls = "whitespace-nowrap px-4 py-2.5 font-medium";
export const tbodyCls = "divide-y divide-gray-100";
export const tdCls = "whitespace-nowrap px-4 py-2.5 text-gray-700";
export const rowCls = "hover:bg-gray-50/70";

const CHIP = {
  success: "bg-success-50 text-success-700 ring-success-600/20",
  warn: "bg-amber-50 text-amber-700 ring-amber-600/20",
  danger: "bg-red-50 text-red-700 ring-red-600/20",
  info: "bg-[var(--brand-soft)] text-[var(--brand-ink)] ring-[var(--brand)]/20",
  neutral: "bg-gray-50 text-gray-600 ring-gray-500/20",
};

export function Chip({ tone = "neutral", children }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${CHIP[tone] || CHIP.neutral}`}>
      {children}
    </span>
  );
}

export function statusTone(status) {
  const s = String(status || "").toLowerCase();
  if (["active", "completed", "approved", "done", "submitted", "in stock"].includes(s)) return "success";
  if (["pending", "in progress", "reported", "on leave", "low stock"].includes(s)) return "warn";
  if (["inactive", "terminated", "employment cancelled", "rejected", "overdue", "out of stock", "cancelled"].includes(s)) return "danger";
  return "neutral";
}

export function IconBtn({ title, onClick, danger, children }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 [&>svg]:h-4 [&>svg]:w-4 ${
        danger ? "hover:text-red-600" : "hover:text-gray-900"
      }`}
    >
      {children}
    </button>
  );
}

export function Avatar({ src, name }) {
  if (src) return <img src={src} alt="" className="h-8 w-8 shrink-0 rounded-full border border-gray-200 object-cover" />;
  const initials = String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-xs font-semibold text-[var(--brand-ink)]">
      {initials || "?"}
    </div>
  );
}

export function EmptyRow({ colSpan, children }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-gray-400">
        {children}
      </td>
    </tr>
  );
}
