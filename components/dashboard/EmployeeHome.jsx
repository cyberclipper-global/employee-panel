// Employee home: the same calm layout as the admin dashboard. Today's work
// (leads, follow-ups, tasks) first, then the profile, then recent items.
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { crmFetch } from "../../utils/crmClient";
import EmployeeCard from "../EmployeeCard";

const num = (v) => (v === null || v === undefined ? "–" : Number(v).toLocaleString("en-IN"));
const toDate = (v) => {
  if (!v) return null;
  const d = new Date(v.seconds ? v.seconds * 1000 : v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const shortDate = (v) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
};

function greeting() {
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function Section({ title, href, linkLabel = "View all", children }) {
  return (
    <section className="rounded-xl border border-gray-200/80 bg-white">
      <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <h2 className="text-[13px] font-semibold text-gray-900">{title}</h2>
        {href && <Link href={href} className="text-xs font-medium text-gray-500 hover:text-[var(--brand-ink)]">{linkLabel} →</Link>}
      </div>
      {children}
    </section>
  );
}

function Row({ primary, secondary, right, dot }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <div className="flex items-center gap-2 truncate text-sm font-medium text-gray-800">
          <span className="truncate">{primary}</span>
          {dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" title="Unread" />}
        </div>
        {secondary && <div className="truncate text-xs text-gray-500">{secondary}</div>}
      </div>
      {right && <div className="shrink-0 text-xs text-gray-500">{right}</div>}
    </li>
  );
}

const Empty = ({ children }) => <div className="px-4 pb-5 pt-2 text-sm text-gray-400">{children}</div>;

const PRIORITY = { high: "bg-red-50 text-red-700", medium: "bg-amber-50 text-amber-700", low: "bg-gray-100 text-gray-600" };

export default function EmployeeHome({ user, tasks, announcements, readStatus = {} }) {
  const [leads, setLeads] = useState(null);
  useEffect(() => {
    let live = true;
    crmFetch("/api/crm/my-leads", { query: { pageSize: 1 } })
      .then((r) => { if (live) setLeads({ total: r.total ?? null, pending: r.followups?.pending ?? null, overdue: r.followups?.overdue ?? null }); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  const [today, setToday] = useState("");
  useEffect(() => {
    setToday(new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }));
  }, []);

  const now = new Date();
  const open = tasks.filter((t) => t.completed !== true);
  const done = tasks.length - open.length;
  const overdueTasks = open.filter((t) => t.dueDate && new Date(t.dueDate) < now).length;
  const highTasks = open.filter((t) => t.priority === "High").length;
  const unread = announcements.filter((a) => !readStatus[a.id]).length;

  const stats = [
    { label: "My leads", value: leads?.total, href: "/my-leads" },
    { label: "Follow-ups due", value: leads?.pending, href: "/my-leads?tab=followups" },
    { label: "Overdue follow-ups", value: leads?.overdue, href: "/my-leads?tab=followups", warn: (leads?.overdue || 0) > 0 },
    { label: "Open tasks", value: open.length, href: "/notes-tasks", hint: tasks.length ? `${done} of ${tasks.length} done` : null },
    { label: "Overdue tasks", value: overdueTasks, href: "/notes-tasks", warn: overdueTasks > 0, hint: highTasks ? `${highTasks} high priority` : null },
  ];

  const recentTasks = tasks.slice(0, 5);
  const recentAnnouncements = announcements.slice(0, 5);
  const firstName = (user?.firstName || "").trim().split(/\s+/)[0];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5" data-testid="dashboard-home">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-gray-500" suppressHydrationWarning>{today}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-gray-900" suppressHydrationWarning>
            {greeting()}{firstName ? `, ${firstName}` : ""}
          </h1>
          {user?.companyName && <p className="text-sm text-gray-500">{user.companyName}</p>}
        </div>
        <div className="flex gap-2">
          <Link href="/notes-tasks" className="h-9 rounded-lg border border-gray-200 bg-white px-3.5 text-sm font-medium leading-9 text-gray-700 hover:bg-gray-50">My tasks</Link>
          <Link href="/my-leads" className="h-9 rounded-lg bg-[var(--brand)] px-3.5 text-sm font-medium leading-9 text-white hover:bg-[var(--brand-hover)]">My leads</Link>
        </div>
      </div>

      {/* Today's work */}
      <section className="overflow-hidden rounded-xl border border-gray-200/80 bg-white">
        <div className="px-4 pt-3.5">
          <h2 className="text-[13px] font-semibold text-gray-900">Today's work</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5">
          {stats.map((s, i) => (
            <Link key={s.label} href={s.href} className={`group px-4 pb-3.5 pt-2.5 hover:bg-gray-50/80 ${i ? "sm:border-l sm:border-gray-100" : ""} ${i >= 2 ? "border-t border-gray-100 sm:border-t-0" : ""}`}>
              <div className="text-xs text-gray-500">{s.label}</div>
              <div className={`mt-0.5 text-[22px] font-semibold tabular-nums ${s.warn ? "text-red-600" : "text-gray-900"}`}>{num(s.value)}</div>
              {s.hint && <div className="text-[11px] text-gray-400">{s.hint}</div>}
            </Link>
          ))}
        </div>
      </section>

      {/* Profile */}
      <EmployeeCard user={user} />

      {/* Recent */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Recent tasks" href="/notes-tasks">
          {recentTasks.length ? (
            <ul className="divide-y divide-gray-100 pb-1">
              {recentTasks.map((t) => {
                const late = t.dueDate && t.completed !== true && new Date(t.dueDate) < now;
                return (
                  <Row key={t.id} primary={t.task}
                    secondary={t.completed === true ? "Completed" : late ? <span className="text-red-600">Overdue · due {shortDate(t.dueDate)}</span> : t.dueDate ? `Due ${shortDate(t.dueDate)}` : "Pending"}
                    right={t.priority ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${PRIORITY[String(t.priority).toLowerCase()] || PRIORITY.low}`}>{t.priority}</span> : null} />
                );
              })}
            </ul>
          ) : <Empty>No tasks yet.</Empty>}
        </Section>
        <Section title={unread ? `Announcements · ${unread} unread` : "Announcements"} href="/announcements">
          {recentAnnouncements.length ? (
            <ul className="divide-y divide-gray-100 pb-1">
              {recentAnnouncements.map((a) => (
                <Row key={a.id} primary={a.title} dot={!readStatus[a.id]}
                  secondary={[a.type, shortDate(a.createdAt)].filter(Boolean).join(" · ")} />
              ))}
            </ul>
          ) : <Empty>No announcements yet.</Empty>}
        </Section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200/70 pt-4 text-xs text-gray-500">
        <span>New to the employee panel? <Link href="/playground" className="font-medium text-[var(--brand-ink)] hover:underline">Try it in the playground</Link></span>
        <span className="flex gap-4">
          <a href="mailto:info@cyberclipper.com" className="hover:text-gray-800">Email support</a>
          <Link href="/terms" className="hover:text-gray-800">Terms</Link>
          <Link href="/privacy" className="hover:text-gray-800">Privacy</Link>
        </span>
      </div>
    </div>
  );
}
