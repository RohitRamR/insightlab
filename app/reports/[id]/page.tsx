import Link from "next/link";
import { notFound } from "next/navigation";
import { get } from "@/lib/db";
import { deleteReport } from "@/lib/actions";
import type { Snapshot } from "@/lib/reports";
import { Badge, EvidenceTypeBadge, fmtDate, Note, Pct, StatusBadge } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Report" };

const SECTION_TITLES: Record<string, string> = {
  summary: "Summary of findings", methodology: "Research methodology", understanding: "Customer understanding", products: "Product performance",
  problems: "Key problems", contradictions: "Conflicting feedback", personas: "Customer personas", competitors: "Competitor comparison",
  interviews: "Interview findings", opportunities: "Opportunities", recommendations: "Recommendations and next steps", appendix: "Evidence appendix",
};

function H({ n, children }: { n: number; children: React.ReactNode }) {
  return <h2 className="mb-3 mt-8 border-b border-line pb-1 text-lg font-semibold text-ink">{n}. {children}</h2>;
}

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = get<{ id: string; snapshot_json: string; created_at: string }>("SELECT id, snapshot_json, created_at FROM reports WHERE id = ?", id);
  if (!row) notFound();
  const r = JSON.parse(row.snapshot_json) as Snapshot;
  const m = r.meta;
  const del = deleteReport.bind(null, id);

  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href="/reports" className="link text-sm">← All reports</Link>
        <div className="flex flex-wrap gap-2">
          <PrintButton />
          <a className="btn-secondary" href={`/api/reports/${id}/export?format=csv`}>CSV</a>
          <a className="btn-secondary" href={`/api/reports/${id}/export?format=xlsx`}>Excel</a>
          <form action={del}><button className="btn-danger">Delete</button></form>
        </div>
      </div>

      <article className="card p-6 sm:p-10 print:border-0 print:p-0 print:shadow-none">
        {m.contains_sample && <div className="mb-4 rounded border border-warn bg-warn-soft p-3 text-sm font-semibold text-warn">SYNTHETIC SAMPLE DATA — for demonstration only. Nothing in this report is a research finding.</div>}
        <div className="text-xs uppercase tracking-wide text-muted">Mosaic InsightLab · {m.typeLabel}</div>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{m.title}</h1>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-muted">Generated: </dt><dd className="inline">{fmtDate(m.generated_at)}</dd></div>
          <div><dt className="inline text-muted">Data cut-off: </dt><dd className="inline">{fmtDate(m.data_cutoff)}</dd></div>
          <div><dt className="inline text-muted">Analysis method: </dt><dd className="inline">{m.method}</dd></div>
          <div><dt className="inline text-muted">Interview excerpts: </dt><dd className="inline">{m.include_interview_excerpts ? "included (consented only)" : "excluded"}</dd></div>
          {m.research_question && <div className="sm:col-span-2"><dt className="inline text-muted">Research question: </dt><dd className="inline">{m.research_question}</dd></div>}
          {m.objective && <div className="sm:col-span-2"><dt className="inline text-muted">Objective: </dt><dd className="inline">{m.objective}</dd></div>}
        </dl>
        <p className="mt-3 text-xs text-faint">This report contains no customer names, contact details or account identifiers. Findings describe the collected sample and do not establish causes.</p>

        {m.sections.map((sec, idx) => {
          const n = idx + 1;
          const title = SECTION_TITLES[sec] ?? sec;
          switch (sec) {
            case "summary":
              return <section key={sec}><H n={n}>{title}</H>{r.summary.findings.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{r.summary.findings.map((f, k) => <li key={k}>{f}</li>)}</ul> : <p className="text-sm text-muted">No analysed evidence yet.</p>}</section>;
            case "methodology": {
              const t = r.methodology.totals;
              return (
                <section key={sec}><H n={n}>{title}</H>
                  <p className="text-sm">{t.total ?? 0} feedback records ({t.own ?? 0} about our products, {t.comp ?? 0} about competitors; {t.irrelevant ?? 0} marked irrelevant) dated {t.first ?? "—"} to {t.last ?? "—"}. {r.methodology.consented} consented interview(s). {r.methodology.date_range && `Project date range: ${r.methodology.date_range}.`}</p>
                  {r.methodology.sources.length > 0 && (
                    <table className="mt-3 w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Source</th><th className="th">Type</th><th className="th">Permission</th><th className="th">Records</th><th className="th">Dates</th></tr></thead>
                      <tbody>{r.methodology.sources.map((s, k) => <tr key={k} className="border-b border-line"><td className="td">{s.name ?? "Manual / unknown"}</td><td className="td">{s.type ?? "—"}</td><td className="td">{s.permission ?? "—"}</td><td className="td tabular-nums">{s.n}</td><td className="td text-xs">{s.first ?? "—"} to {s.last ?? "—"}</td></tr>)}</tbody></table>
                  )}
                  <h3 className="mt-4 text-sm font-semibold">Limitations</h3>
                  <ul className="list-disc space-y-1 pl-5 text-sm">{r.methodology.limitations.map((l, k) => <li key={k}>{l}</li>)}</ul>
                  <p className="mt-2 text-xs text-muted">Opportunity score weights: F {m.weights.F} · S {m.weights.S} · I {m.weights.I} · M {m.weights.M} · C {m.weights.C}.</p>
                </section>
              );
            }
            case "understanding": {
              const s = r.understanding.sentiment;
              return (
                <section key={sec}><H n={n}>{title}</H>
                  <p className="text-sm">Of {s.analysed} analysed customer records: positive <Pct n={s.positive} of={s.analysed} />, negative <Pct n={s.negative} of={s.analysed} />, mixed <Pct n={s.mixed} of={s.analysed} />, neutral <Pct n={s.neutral} of={s.analysed} />.</p>
                  {r.understanding.needs.length > 0 && <><h3 className="mt-3 text-sm font-semibold">Most frequent expressed or implied needs</h3><ul className="list-disc pl-5 text-sm">{r.understanding.needs.map((x) => <li key={x.label}>{x.label} — {x.count} records</li>)}</ul></>}
                </section>
              );
            }
            case "products":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  {r.products.length ? <table className="w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Product</th><th className="th">Records</th><th className="th">Positive</th><th className="th">Negative</th><th className="th">Mixed</th></tr></thead>
                    <tbody>{r.products.map((p) => <tr key={p.name} className="border-b border-line"><td className="td">{p.brand} — {p.name}</td><td className="td tabular-nums">{p.total}</td><td className="td"><Pct n={p.positive} of={p.total} /></td><td className="td"><Pct n={p.negative} of={p.total} /></td><td className="td"><Pct n={p.mixed} of={p.total} /></td></tr>)}</tbody></table>
                    : <p className="text-sm text-muted">No products in this project.</p>}
                </section>
              );
            case "problems":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  {r.problems.length ? <div className="space-y-3">{r.problems.slice(0, 10).map((p, k) => (
                    <div key={k} className="print-avoid rounded border border-line p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{k + 1}. {p.title}</span><StatusBadge status={p.status} />{p.emerging && <Badge tone="warn">emerging</Badge>}</div>
                      <div className="mt-1 text-xs text-muted">{p.frequency} records/interviews · {p.customers} distinct customers{p.interviews ? ` · ${p.interviews} interviews` : ""} · severity {p.severity}/100 · evidence strength {p.strength}/100</div>
                      {p.need && <p className="mt-1">Underlying need: {p.need}</p>}
                      {p.explanation && <p className="mt-1 text-muted">{p.explanation}</p>}
                      {p.notes && <p className="mt-1 text-xs">Analyst note: {p.notes}</p>}
                    </div>))}</div> : <p className="text-sm text-muted">No recurring problems identified.</p>}
                </section>
              );
            case "contradictions":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  {r.contradictions.length ? r.contradictions.map((c, k) => (
                    <div key={k} className="print-avoid mb-3 text-sm"><div className="font-medium">{c.product} — {c.label}: {c.pos} positive vs {c.neg} negative statements</div>
                      <div className="mt-1 grid gap-2 sm:grid-cols-2"><div className="text-xs">{c.posEx.map((x, j) => <p key={j} className="mb-1 border-l-2 border-good pl-2">“{x}”</p>)}</div><div className="text-xs">{c.negEx.map((x, j) => <p key={j} className="mb-1 border-l-2 border-bad pl-2">“{x}”</p>)}</div></div>
                    </div>)) : <p className="text-sm text-muted">No topics with substantial conflicting feedback (at least 2 positive and 2 negative statements).</p>}
                </section>
              );
            case "personas":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  <p className="mb-2 text-xs text-ai">Personas are AI-inferred groupings of need-based patterns, not real individuals.</p>
                  {r.personas.length ? r.personas.map((p, k) => (
                    <div key={k} className="print-avoid mb-3 rounded border border-dashed border-ai p-3 text-sm"><div className="font-semibold">{p.title} <span className="text-xs font-normal text-muted">({p.count} of {p.total} records · strength {p.strength}/100 · {p.status.replace("_", " ")})</span></div><p className="mt-1">{p.description}</p>
                      {p.needs?.length > 0 && <p className="mt-1 text-xs">Needs: {p.needs.join("; ")}</p>}{p.question && <p className="mt-1 text-xs">Open question: {p.question}</p>}</div>)) : <p className="text-sm text-muted">Not enough evidence to infer personas.</p>}
                </section>
              );
            case "competitors": {
              const mx = r.competitors.matrix;
              return (
                <section key={sec}><H n={n}>{title}</H>
                  {mx && mx.cols.length > 1 ? (
                    <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="border-b border-line"><th className="th">Dimension</th>{mx.cols.map((c) => <th key={c.key} className="th normal-case">{c.label}<div className="font-normal text-faint">{c.n} records</div></th>)}</tr></thead>
                      <tbody>{mx.dims.map((d) => <tr key={d.key} className="border-b border-line"><td className="td">{d.label}</td>{mx.cols.map((c) => { const cell = c.cells[d.key]; return <td key={c.key} className="td"><span className={cell.enough ? "" : "italic text-faint"}>{cell.text}</span>{cell.detail && <div className="text-faint">{cell.detail}</div>}</td>; })}</tr>)}</tbody></table></div>
                  ) : <p className="text-sm text-muted">No competitor evidence to compare.</p>}
                  {r.competitors.products.length > 0 && <ul className="mt-3 list-disc pl-5 text-xs">{r.competitors.products.map((c, k) => <li key={k}>{c.competitor} — {c.name}{c.price != null ? `: ₹${c.price} (source: ${c.price_source}, ${c.research_date ?? "date unknown"})` : ""}</li>)}</ul>}
                </section>
              );
            }
            case "interviews":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  <p className="text-sm">{r.methodology.consented} consented interview(s) analysed. Direct interviews are reported separately from public feedback.</p>
                  {r.interviews.length ? <table className="mt-2 w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Problem</th><th className="th">Mentioned in</th></tr></thead><tbody>{r.interviews.map((x, k) => <tr key={k} className="border-b border-line"><td className="td">{x.problem}</td><td className="td"><Pct n={x.interviews} of={x.of} /> interviews</td></tr>)}</tbody></table> : <p className="mt-2 text-sm text-muted">No problems linked to interviews yet.</p>}
                </section>
              );
            case "opportunities":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  <p className="mb-2 text-xs text-muted">Score = weighted sum of frequency, severity, business impact, market gap and evidence confidence. A prioritisation heuristic, not a revenue forecast.</p>
                  {r.opportunities.length ? <table className="w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Opportunity</th><th className="th">Problem</th><th className="th">Score</th><th className="th">Status</th><th className="th">Owner</th></tr></thead>
                    <tbody>{r.opportunities.map((o) => <tr key={o.id} className="border-b border-line"><td className="td">{o.title}<div className="text-xs text-muted">{o.category}{o.validation_experiment ? ` · validate: ${o.validation_experiment}` : ""}</div></td><td className="td text-xs">{o.problem}</td><td className="td tabular-nums">{o.score}</td><td className="td"><StatusBadge status={o.status} /></td><td className="td text-xs">{o.owner ?? "—"}</td></tr>)}</tbody></table>
                    : <p className="text-sm text-muted">No opportunities recorded.</p>}
                </section>
              );
            case "recommendations":
              return (
                <section key={sec}><H n={n}>{title}</H>
                  {r.recommendations.length ? r.recommendations.map((x, k) => (
                    <div key={k} className="print-avoid mb-3 rounded border border-dashed border-ai p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{x.title}</span><Badge tone="ai">{x.kind}</Badge><Badge tone={x.status === "accepted" ? "good" : "neutral"}>{x.status === "accepted" ? "accepted by analyst" : "proposed — not yet reviewed"}</Badge></div>
                      <div className="mt-1 text-xs text-muted">For “{x.opportunity}” · {x.evidence} linked evidence records · generated by {x.provider}</div>
                      {x.body?.reasoning && <p className="mt-1">{x.body.reasoning}</p>}
                      {x.body?.expected_benefit && <p className="mt-1 text-xs">Hypothesis: {x.body.expected_benefit}</p>}
                      {x.body?.validation && <p className="mt-1 text-xs">Validate by: {x.body.validation}</p>}
                    </div>)) : <p className="text-sm text-muted">No recommendations generated.</p>}
                </section>
              );
            case "appendix":
              return (
                <section key={sec} className="print-break"><H n={n}>{title}</H>
                  <p className="mb-2 text-xs text-muted">Verbatim excerpts from stored records (customer IDs not shown; emails, phone numbers and @handles masked). Each excerpt is shown with its source, date and evidence type.</p>
                  {r.appendix.map((a, k) => a.items.length > 0 && (
                    <div key={k} className="mb-4"><h3 className="text-sm font-semibold">{a.problem}</h3>
                      {a.items.map((e) => <div key={e.id} className="print-avoid mt-1 border-l-2 border-line pl-3 text-sm"><p>“{e.excerpt}”</p><div className="flex flex-wrap items-center gap-2 text-xs text-muted"><EvidenceTypeBadge type={e.type} />{e.source} · {e.date ?? "undated"}{e.product ? ` · ${e.product}` : ""}{e.rating != null ? ` · ${e.rating}★` : ""}</div></div>)}
                    </div>))}
                </section>
              );
            default:
              return null;
          }
        })}
        <div className="mt-8"><Note>Generated from a snapshot of the data on {fmtDate(row.created_at)}. Later changes to evidence or analysis are not reflected — generate a new report to update it.</Note></div>
      </article>
    </div>
  );
}
