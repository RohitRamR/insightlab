import Link from "next/link";
import clsx from "clsx";
import { Sparkles, Quote, Info } from "lucide-react";
import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-medium text-faint">{eyebrow}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, pad = true, id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean; id?: string }) {
  return (
    <section id={id} className={clsx("card", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {actions}
        </div>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: ReactNode; href?: string; tone?: "bad" | "warn" | "good" }) {
  const body = (
    <div className={clsx("card h-full p-4 transition-colors", href && "hover:border-primary/40")}>
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={clsx("mt-1 text-2xl font-semibold tabular-nums", tone === "bad" && "text-bad", tone === "warn" && "text-warn", tone === "good" && "text-good")}>{value}</div>
      {hint && <div className="mt-1 text-xs text-faint">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

const tones = {
  neutral: "bg-subtle text-muted border-line",
  blue: "bg-primary-soft text-primary border-primary/20",
  good: "bg-good-soft text-good border-good/20",
  warn: "bg-warn-soft text-warn border-warn/25",
  bad: "bg-bad-soft text-bad border-bad/20",
  ai: "bg-ai-soft text-ai border-ai/20",
};
export type Tone = keyof typeof tones;

export function Badge({ children, tone = "neutral", title, className }: { children: ReactNode; tone?: Tone; title?: string; className?: string }) {
  return <span title={title} className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium leading-4", tones[tone], className)}>{children}</span>;
}

export function SentimentBadge({ s }: { s?: string | null }) {
  if (!s) return <Badge>not analysed</Badge>;
  const t: Record<string, Tone> = { positive: "good", negative: "bad", mixed: "warn", neutral: "neutral" };
  return <Badge tone={t[s] ?? "neutral"}>{s}</Badge>;
}

export function EvidenceTypeBadge({ type }: { type?: string | null }) {
  if (type === "direct") return <Badge tone="blue" title="Direct customer research (interview)">Direct interview</Badge>;
  if (type === "survey") return <Badge tone="blue" title="Structured survey response">Survey</Badge>;
  return <Badge title="Public or imported digital feedback">Public feedback</Badge>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [Tone, string]> = {
    needs_review: ["warn", "Needs review"], approved: ["good", "Approved"], rejected: ["bad", "Rejected"],
    discovered: ["blue", "Discovered"], validation_needed: ["warn", "Validation needed"], testing: ["ai", "Testing"], validated: ["good", "Validated"],
    hypothesis: ["ai", "AI-inferred hypothesis"], proposed: ["ai", "Proposed"], accepted: ["good", "Accepted"],
    queued: ["neutral", "Queued"], processing: ["blue", "Processing"], completed: ["good", "Completed"], failed: ["bad", "Failed"],
    permitted: ["good", "Permitted"], unverified: ["warn", "Unverified"], not_permitted: ["bad", "Not permitted"], pending: ["warn", "Pending"],
    given: ["good", "Consent given"], declined: ["bad", "Declined"], withdrawn: ["bad", "Withdrawn"], reviewed: ["good", "Reviewed"], active: ["good", "Active"], archived: ["neutral", "Archived"],
  };
  const [tone, label] = map[status] ?? ["neutral", status.replace(/_/g, " ")];
  return <Badge tone={tone}>{label}</Badge>;
}

/** Evidence strength indicator. A heuristic of volume, diversity and direct support — not a statistical confidence. */
export function Strength({ value, compact }: { value: number; compact?: boolean }) {
  const label = value >= 70 ? "Strong" : value >= 45 ? "Moderate" : value >= 25 ? "Limited" : "Weak";
  const tone = value >= 70 ? "bg-good" : value >= 45 ? "bg-primary" : value >= 25 ? "bg-warn" : "bg-bad";
  return (
    <span className="inline-flex items-center gap-2" title={`Evidence strength ${value}/100 — based on number of records, source diversity and direct-interview support. Not a statistical confidence.`}>
      <span className="flex gap-0.5" aria-hidden>
        {[25, 45, 70, 90].map((t) => <span key={t} className={clsx("h-2.5 w-1.5 rounded-sm", value >= t - 20 ? tone : "bg-line")} />)}
      </span>
      {!compact && <span className="text-xs text-muted">{label} evidence</span>}
    </span>
  );
}

/** Wrapper that marks content as AI/heuristic-generated, visually distinct from evidence. */
export function AIBlock({ children, label = "AI-generated", provider, className }: { children: ReactNode; label?: string; provider?: string; className?: string }) {
  return (
    <div className={clsx("rounded-md border border-dashed border-ai/40 bg-ai-soft/50 p-3", className)}>
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ai">
        <Sparkles size={12} aria-hidden /> {label}{provider ? ` · ${provider}` : ""}
      </div>
      <div className="text-sm text-ink">{children}</div>
    </div>
  );
}

export function EvidenceQuote({ text, meta, href, highlight }: { text: string; meta?: ReactNode; href?: string; highlight?: string }) {
  let body: ReactNode = text;
  if (highlight) {
    const i = text.toLowerCase().indexOf(highlight.toLowerCase());
    if (i >= 0) body = <>{text.slice(0, i)}<mark className="rounded bg-warn-soft px-0.5 text-ink">{text.slice(i, i + highlight.length)}</mark>{text.slice(i + highlight.length)}</>;
  }
  return (
    <figure className="rounded-md border border-line bg-surface p-3">
      <blockquote className="flex gap-2 text-sm text-ink">
        <Quote size={14} className="mt-0.5 shrink-0 text-faint" aria-hidden />
        <span>{body}</span>
      </blockquote>
      {(meta || href) && (
        <figcaption className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-xs text-muted">
          {meta}
          {href && <Link href={href} className="link">Open record</Link>}
        </figcaption>
      )}
    </figure>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-surface px-6 py-12 text-center">
      <div className="text-sm font-semibold text-ink">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Note({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "warn" | "bad" }) {
  return (
    <div className={clsx("flex gap-2 rounded-md border px-3 py-2 text-sm", tone === "warn" ? "border-warn/25 bg-warn-soft text-[#7a4a0e]" : tone === "bad" ? "border-bad/20 bg-bad-soft text-bad" : "border-line bg-subtle text-muted")}>
      <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

/** Never show a percentage without its denominator. */
export function Pct({ n, of, className }: { n: number; of: number; className?: string }) {
  if (!of) return <span className={clsx("text-faint", className)}>— (0 records)</span>;
  return <span className={clsx("tabular-nums", className)}>{Math.round((100 * n) / of)}% <span className="text-faint">({n} of {of})</span></span>;
}

export function Meter({ value, max = 100, tone = "primary" }: { value: number; max?: number; tone?: "primary" | "bad" | "warn" | "good" }) {
  const w = max ? Math.max(2, Math.min(100, (100 * value) / max)) : 0;
  return (
    <div className="h-1.5 w-full rounded-full bg-subtle" aria-hidden>
      <div className={clsx("h-1.5 rounded-full", { primary: "bg-primary", bad: "bg-bad", warn: "bg-warn", good: "bg-good" }[tone])} style={{ width: `${w}%` }} />
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function fmtDate(d?: string | null) {
  if (!d) return "—";
  const x = new Date(d.length === 10 ? `${d}T00:00:00Z` : d);
  return isNaN(+x) ? d : x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
