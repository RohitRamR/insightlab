import Link from "next/link";
import { all, get } from "@/lib/db";
import { currentProject, feedbackWhere, FEEDBACK_FROM, projectProducts, type FeedbackFilters } from "@/lib/project";
import { parseQuery } from "@/lib/nlquery";
import { TOPICS, type TopicKey } from "@/lib/analysis/lexicon";
import { addFeedbackManually } from "@/lib/actions";
import { Badge, Card, Empty, EvidenceTypeBadge, Field, fmtDate, PageHeader, Pct, SentimentBadge } from "@/components/ui";
import { NoProject } from "@/components/no-project";

export const metadata = { title: "Customer Voice" };

export default async function CustomerVoice({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Customer Voice" /><NoProject /></>;
  const sp = await searchParams;
  const products = projectProducts(p.id);
  const compProducts = all<{ id: string; name: string; competitor: string }>("SELECT cp.id, cp.name, c.name AS competitor FROM competitor_products cp JOIN competitors c ON c.id = cp.competitor_id ORDER BY c.name");
  const sources = all<{ id: string; source_name: string }>("SELECT id, source_name FROM feedback_sources ORDER BY source_name");
  const segments = all<{ s: string }>("SELECT DISTINCT customer_segment AS s FROM feedback_records WHERE project_id = ? AND customer_segment IS NOT NULL", p.id).map((r) => r.s);

  let filters: FeedbackFilters = { brand: sp.brand, product: sp.product, sentiment: sp.sentiment, topic: sp.topic, source: sp.source, from: sp.from, to: sp.to, rating: sp.rating, segment: sp.segment, type: sp.type, scope: sp.scope, q: sp.q };
  let chips: string[] = [];
  if (sp.ask) {
    const parsed = parseQuery(sp.ask, products);
    filters = { ...filters, ...parsed.filters, q: parsed.rest && parsed.rest.split(" ").length <= 3 ? parsed.rest : filters.q };
    chips = parsed.chips;
    if (parsed.rest && filters.q === parsed.rest) chips.push(`Text contains: “${parsed.rest}”`);
  }
  const w = feedbackWhere(p.id, filters);
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n ${FEEDBACK_FROM} WHERE ${w.sql}`, ...w.params)!.n;
  const projectTotal = get<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_records WHERE project_id = ? AND is_irrelevant = 0", p.id)!.n;
  const page = Math.max(1, Number(sp.page ?? 1));
  const rows = all<{ id: string; original_text: string; rating: number | null; feedback_date: string | null; evidence_type: string; source_name: string | null; product: string | null; comp: string | null; sentiment: string | null; aspects_json: string | null; verification_status: string; is_sample: number }>(
    `SELECT f.id, f.original_text, f.rating, f.feedback_date, f.evidence_type, s.source_name, p.name AS product, co.name || ' — ' || cp.name AS comp, a.sentiment, a.aspects_json, f.verification_status, f.is_sample
     ${FEEDBACK_FROM} WHERE ${w.sql} ORDER BY f.feedback_date DESC, f.created_at DESC LIMIT 50 OFFSET ?`, ...w.params, (page - 1) * 50);
  const keep = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);

  return (
    <>
      <PageHeader title="Customer Voice" subtitle="Search, filter and inspect customer feedback with its source. Natural-language questions are translated into explicit filters — the answer is always the matching records."
        actions={<><Link href="/customer-voice/import" className="btn-primary">Import CSV / Excel</Link><a href="#add" className="btn-secondary">Add manually</a></>} />

      <form method="get" className="card mb-4 space-y-3 p-3">
        <div className="flex gap-2">
          <input name="ask" defaultValue={sp.ask} className="input" placeholder="Ask, e.g. “negative feedback about packaging for Sample Hair Oil in the last 60 days”" aria-label="Natural-language evidence search" />
          <button className="btn-primary">Search</button>
        </div>
        {chips.length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">Interpreted as: {chips.map((c) => <Badge key={c} tone="blue">{c}</Badge>)}</div>}
        <details open={!sp.ask && Object.keys(sp).some((k) => !["page", "ask"].includes(k))}>
          <summary className="cursor-pointer text-xs font-medium text-muted">Filters</summary>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            <select name="scope" defaultValue={sp.scope ?? ""} className="input" aria-label="Scope"><option value="">Mosaic products</option><option value="competitor">Competitor products</option><option value="all">All</option></select>
            <select name="product" defaultValue={filters.product ?? ""} className="input" aria-label="Product"><option value="">All products</option>{products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <select name="sentiment" defaultValue={filters.sentiment ?? ""} className="input" aria-label="Sentiment"><option value="">Any sentiment</option>{["negative", "mixed", "neutral", "positive"].map((s) => <option key={s}>{s}</option>)}</select>
            <select name="topic" defaultValue={filters.topic ?? ""} className="input" aria-label="Topic"><option value="">Any topic</option>{Object.entries(TOPICS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select name="source" defaultValue={sp.source ?? ""} className="input" aria-label="Source"><option value="">Any source</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.source_name}</option>)}</select>
            <select name="rating" defaultValue={filters.rating ?? ""} className="input" aria-label="Rating"><option value="">Any rating</option><option value="low">≤ 2 stars</option><option value="high">≥ 4 stars</option></select>
            <select name="type" defaultValue={filters.type ?? ""} className="input" aria-label="Evidence type"><option value="">Any evidence type</option><option value="public">Public feedback</option><option value="survey">Survey</option><option value="direct">Direct</option></select>
            {segments.length > 0 && <select name="segment" defaultValue={sp.segment ?? ""} className="input" aria-label="Customer segment"><option value="">Any segment</option>{segments.map((s) => <option key={s}>{s}</option>)}</select>}
            <input type="date" name="from" defaultValue={filters.from} className="input" aria-label="From" />
            <input type="date" name="to" defaultValue={sp.to} className="input" aria-label="To" />
            <input name="q" defaultValue={sp.q} className="input" placeholder="Text contains…" aria-label="Text contains" />
            <div className="flex gap-2"><button className="btn-secondary flex-1">Apply</button><Link href="/customer-voice" className="btn-ghost">Reset</Link></div>
          </div>
        </details>
      </form>

      <div className="mb-2 text-sm text-muted">{total} matching record{total === 1 ? "" : "s"} — <Pct n={total} of={projectTotal} /> of relevant records in this project</div>
      {rows.length ? (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px]">
            <thead><tr className="border-b border-line"><th className="th">Feedback (original text)</th><th className="th">Product</th><th className="th">Sentiment · aspects</th><th className="th">Source</th><th className="th">Date</th><th className="th">Rating</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-subtle/60">
                <td className="td max-w-md"><Link href={`/evidence/${r.id}`} className="line-clamp-3 hover:underline">{r.original_text}</Link>{r.is_sample ? <Badge tone="warn" className="mt-1">synthetic</Badge> : null}</td>
                <td className="td text-muted">{r.product ?? r.comp ?? "—"}</td>
                <td className="td"><div className="flex flex-wrap gap-1"><SentimentBadge s={r.sentiment} />{(r.aspects_json ? JSON.parse(r.aspects_json) as { topic: TopicKey; sentiment: string }[] : []).map((a) => <Badge key={a.topic} tone={a.sentiment === "negative" ? "bad" : a.sentiment === "positive" ? "good" : "neutral"}>{TOPICS[a.topic]}</Badge>)}</div></td>
                <td className="td"><div className="text-xs">{r.source_name ?? "—"}</div><EvidenceTypeBadge type={r.evidence_type} /></td>
                <td className="td whitespace-nowrap text-muted">{fmtDate(r.feedback_date)}</td>
                <td className="td tabular-nums">{r.rating ?? "—"}</td>
              </tr>))}</tbody>
          </table>
          {total > 50 && (
            <div className="flex items-center justify-between border-t border-line p-3 text-sm">
              <span className="text-muted">Page {page} of {Math.ceil(total / 50)}</span>
              <div className="flex gap-2">
                {page > 1 && <Link className="btn-secondary" href={`?${keep}&page=${page - 1}`}>Previous</Link>}
                {page * 50 < total && <Link className="btn-secondary" href={`?${keep}&page=${page + 1}`}>Next</Link>}
              </div>
            </div>
          )}
        </div>
      ) : <Empty title="No matching feedback">{projectTotal ? "Try removing a filter." : "Import a CSV/Excel file or add feedback manually."}</Empty>}

      <Card title="Add feedback manually" className="mt-6" id="add">
        <form action={addFeedbackManually} className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="project_id" value={p.id} />
          <Field label="Customer feedback (original words)" className="sm:col-span-3"><textarea name="text" required rows={3} className="input" /></Field>
          <Field label="Product"><select name="product_id" className="input"><option value="">—</option>{products.map((x) => <option key={x.id} value={x.id}>{x.brand} · {x.name}</option>)}</select></Field>
          <Field label="…or competitor product"><select name="competitor_product_id" className="input"><option value="">—</option>{compProducts.map((x) => <option key={x.id} value={x.id}>{x.competitor} · {x.name}</option>)}</select></Field>
          <Field label="Source"><select name="source_id" className="input" required>{sources.map((s) => <option key={s.id} value={s.id}>{s.source_name}</option>)}</select></Field>
          <Field label="Rating (0–5, if available)"><input name="rating" type="number" min={0} max={5} step={0.5} className="input" /></Field>
          <Field label="Feedback date"><input name="feedback_date" type="date" className="input" /></Field>
          <Field label="Evidence type"><select name="evidence_type" className="input"><option value="public">Public feedback</option><option value="survey">Survey</option><option value="direct">Direct customer research</option></select></Field>
          <Field label="Customer segment (if known)"><input name="customer_segment" className="input" /></Field>
          <Field label="Verification"><select name="verification_status" className="input"><option value="unverified">Unverified</option><option value="reviewed">Reviewed</option></select></Field>
          <div className="flex items-end"><button className="btn-primary" disabled={!sources.length}>Add record</button></div>
          {!sources.length && <p className="text-xs text-warn sm:col-span-3">Create a feedback source in <Link href="/settings#sources" className="underline">Settings</Link> first so the record has provenance.</p>}
        </form>
      </Card>
    </>
  );
}
