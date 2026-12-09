"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import clsx from "clsx";
import {
  LayoutDashboard, FolderKanban, Building2, Package, MessageSquareText, Mic, AlertTriangle, Users, Swords, Radar,
  FlaskConical, BrainCircuit, MessagesSquare, TrendingUp, FileText, Library, Settings, Menu, X, Search, Plus, PlugZap, Scale,
} from "lucide-react";
import { setCurrentProject } from "@/lib/actions";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/projects", label: "Research Projects", icon: FolderKanban },
  { href: "/brands", label: "Brands", icon: Building2 },
  { href: "/products", label: "Products", icon: Package },
  { href: "/customer-voice", label: "Customer Voice", icon: MessageSquareText },
  { href: "/connectors", label: "Data Connectors", icon: PlugZap },
  { href: "/research", label: "Customer Research", icon: Mic },
  { href: "/problems", label: "Problem Discovery", icon: AlertTriangle },
  { href: "/personas", label: "Customer Segments", icon: Users },
  { href: "/competitors", label: "Competitors", icon: Swords },
  { href: "/benchmark", label: "Brand Benchmark", icon: Scale },
  { href: "/opportunities", label: "Opportunity Radar", icon: Radar },
  { href: "/solution-lab", label: "Solution Lab", icon: FlaskConical },
  { href: "/ml", label: "ML Lab", icon: BrainCircuit },
  { href: "/copilot", label: "Comment Copilot", icon: MessagesSquare },
  { href: "/trends", label: "Market Trends", icon: TrendingUp },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/evidence", label: "Evidence Library", icon: Library },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Shell({ children, projects, current, sample, provider }: {
  children: React.ReactNode; projects: { id: string; name: string; is_sample: number }[]; current: string | null; sample: boolean; provider: string;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  if (path.startsWith("/reports/") && path.endsWith("/print")) return <>{children}</>;
  const nav = (
    <nav className="flex flex-col gap-0.5 p-3" aria-label="Main">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = path === href || path.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
            className={clsx("flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm", active ? "bg-primary-soft font-medium text-primary" : "text-muted hover:bg-subtle hover:text-ink")}>
            <Icon size={16} aria-hidden /> {label}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <div className="min-h-screen">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-line bg-surface lg:block">
        <Brand />
        <div className="h-[calc(100vh-57px)] overflow-y-auto">{nav}<Footer provider={provider} /></div>
      </aside>
      {open && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 overflow-y-auto bg-surface shadow-xl">
            <div className="flex items-center justify-between pr-2"><Brand /><button className="btn-ghost" onClick={() => setOpen(false)} aria-label="Close navigation"><X size={18} /></button></div>
            {nav}<Footer provider={provider} />
          </div>
        </div>
      )}
      <div className="lg:pl-60">
        <TopBar projects={projects} current={current} onMenu={() => setOpen(true)} />
        {process.env.NEXT_PUBLIC_INSIGHTLAB_READONLY === "1" && (
          <div className="no-print border-b border-primary/20 bg-primary-soft px-4 py-2 text-center text-xs font-medium text-primary">
            Read-only demo: a snapshot of the research database. Changes, syncs and training are switched off. Independent student project — not affiliated with Mosaic Wellness.
          </div>
        )}
        {sample && (
          <div className="no-print border-b border-warn/30 bg-warn-soft px-4 py-2 text-center text-xs font-medium text-[#7a4a0e]">
            Synthetic sample data is loaded. It is invented for demonstration and is not customer research. Remove it in <Link href="/settings#sample" className="underline">Settings</Link>.
          </div>
        )}
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <Link href="/dashboard" className="flex h-[57px] items-center gap-2 border-b border-line px-4">
      <span className="grid size-7 place-items-center rounded-md bg-ink text-[11px] font-bold text-white">MI</span>
      <span className="leading-tight"><span className="block text-sm font-semibold">Mosaic InsightLab</span><span className="block text-[11px] text-faint">Customer intelligence</span></span>
    </Link>
  );
}

function Footer({ provider }: { provider: string }) {
  return (
    <div className="mx-3 mt-4 rounded-md border border-line bg-subtle p-2.5 text-[11px] leading-4 text-muted">
      <div className="font-medium text-ink">Local mode</div>
      Single analyst workspace · analysis: {provider === "claude" ? "Claude" : "heuristic (no LLM)"}
    </div>
  );
}

function TopBar({ projects, current, onMenu }: { projects: { id: string; name: string; is_sample: number }[]; current: string | null; onMenu: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  return (
    <header className="no-print sticky top-0 z-20 flex h-[57px] items-center gap-2 border-b border-line bg-surface/95 px-3 backdrop-blur sm:px-6">
      <button className="btn-ghost lg:hidden" onClick={onMenu} aria-label="Open navigation"><Menu size={18} /></button>
      <label className="sr-only" htmlFor="project-select">Current research project</label>
      <select id="project-select" className="input h-9 max-w-[46vw] py-1 sm:max-w-xs" value={current ?? ""} disabled={pending}
        onChange={(e) => { const v = e.target.value; if (v === "__new") { router.push("/projects?new=1"); return; } start(async () => { await setCurrentProject(v); router.refresh(); }); }}>
        {!projects.length && <option value="">No project yet</option>}
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="__new">+ New research project…</option>
      </select>
      <form className="ml-auto hidden flex-1 justify-end md:flex" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`); }} role="search">
        <div className="relative w-full max-w-sm">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-faint" aria-hidden />
          <input className="input h-9 pl-8" placeholder="Search records, problems, opportunities…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Global search" />
        </div>
      </form>
      <Link href="/search" className="btn-ghost ml-auto md:hidden" aria-label="Search"><Search size={18} /></Link>
      <QuickCreate />
    </header>
  );
}

function QuickCreate() {
  const [open, setOpen] = useState(false);
  const items = [
    ["/customer-voice/import", "Import feedback"], ["/research?new=1", "New interview"], ["/projects?new=1", "New project"],
    ["/products?new=1", "New product"], ["/competitors", "Add competitor"], ["/reports", "Generate report"],
  ];
  return (
    <div className="relative">
      <button className="btn-primary h-9" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu"><Plus size={16} /><span className="hidden sm:inline">Create</span></button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-30 w-52 rounded-md border border-line bg-surface p-1 shadow-lg" onMouseLeave={() => setOpen(false)}>
          {items.map(([href, label]) => <Link role="menuitem" key={href} href={href} onClick={() => setOpen(false)} className="block rounded px-3 py-2 text-sm hover:bg-subtle">{label}</Link>)}
        </div>
      )}
    </div>
  );
}
