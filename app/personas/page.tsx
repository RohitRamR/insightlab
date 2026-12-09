import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { reviewPersona } from "@/lib/actions";
import { contradictions } from "@/lib/insights";
import { AIBlock, Card, Empty, Note, PageHeader, Pct, StatusBadge, Strength } from "@/components/ui";
import { NoProject } from "@/components/no-project";

export const metadata = { title: "Customer Segments" };

type D = { share: { count: number; total: number }; praise: { label: string; count: number }[]; dissatisfaction: { label: string; count: number }[]; needs: { label: string; count: number }[]; barriers: { label: string; count: number }[]; churn_signals: number; interviews: number; research_question: string; customer_language: { id: string; kind: string; text: string }[]; sentiment: { s: string; n: number }[] };

export default async function Personas() {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Customer Segments" /><NoProject /></>;
  const personas = all<{ id: string; title: string; description: string; status: string; record_count: number; evidence_strength: number; analyst_notes: string | null; data_json: string }>(
    "SELECT * FROM personas WHERE project_id = ? ORDER BY status = 'rejected', record_count DESC", p.id).map((x) => ({ ...x, d: JSON.parse(x.data_json) as D }));
  const conflicts = contradictions(p.id);
  const active = personas.filter((x) => x.status !== "rejected");

  return (
    <>
      <PageHeader title="Customer segments" subtitle="Need-based segments inferred from what customers talk about. They are hypotheses, not fictional people — validate them through direct research." />
      <div className="mb-6"><Note>A record can belong to several segments (e.g. a customer may mention both price and results). Segments appear only when at least 3 records support them.</Note></div>
      {!personas.length ? <Empty title="No segments yet">Run analysis on imported feedback and interviews to infer need-based segments.</Empty> : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            {personas.map((x) => (
              <div key={x.id} className={`card p-4 ${x.status === "rejected" ? "opacity-60" : ""}`}>
                <div className="flex items-start justify-between gap-2">
                  <div><h3 className="font-semibold">{x.title}</h3><p className="text-sm text-muted">{x.description}</p></div>
                  <StatusBadge status={x.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span>Share of records: <Pct n={x.d.share.count} of={x.d.share.total} /></span>
                  <span className="text-muted">{x.d.interviews} interviews</span>
                  <Strength value={x.evidence_strength} />
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <AIBlock label="What they value">{x.d.praise.length ? <ul>{x.d.praise.map((v) => <li key={v.label} className="flex justify-between"><span>{v.label}</span><span className="text-faint">{v.count}</span></li>)}</ul> : <span className="text-muted">No praise recorded</span>}</AIBlock>
                  <AIBlock label="Reasons for dissatisfaction">{x.d.dissatisfaction.length ? <ul>{x.d.dissatisfaction.map((v) => <li key={v.label} className="flex justify-between"><span>{v.label}</span><span className="text-faint">{v.count}</span></li>)}</ul> : <span className="text-muted">None recorded</span>}</AIBlock>
                  <AIBlock label="Key needs">{x.d.needs.length ? <ul>{x.d.needs.map((v) => <li key={v.label}>{v.label} <span className="text-faint">({v.count})</span></li>)}</ul> : <span className="text-muted">—</span>}</AIBlock>
                  <AIBlock label="Purchase barriers">{x.d.barriers.length ? <ul>{x.d.barriers.map((v) => <li key={v.label}>{v.label} <span className="text-faint">({v.count})</span></li>)}</ul> : <span className="text-muted">—</span>}{x.d.churn_signals > 0 && <p className="mt-1 text-xs text-bad">{x.d.churn_signals} records mention stopping, returning or switching.</p>}</AIBlock>
                </div>
                {x.d.customer_language.length > 0 && (
                  <div className="mt-3"><div className="mb-1 text-xs font-medium text-muted">Customer language (real excerpts)</div>
                    <ul className="space-y-1 text-sm">{x.d.customer_language.slice(0, 4).map((q) => <li key={q.id}>“{q.text}” {q.kind === "feedback" && <Link className="text-xs link" href={`/evidence/${q.id}`}>source</Link>}</li>)}</ul></div>
                )}
                <p className="mt-3 rounded bg-subtle px-2 py-1.5 text-sm"><span className="font-medium">Research question:</span> {x.d.research_question}</p>
                <form action={reviewPersona} className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={x.id} />
                  <input name="analyst_notes" defaultValue={x.analyst_notes ?? ""} placeholder="Validation notes" className="input flex-1" />
                  <button name="status" value="validated" className="btn-secondary">Mark validated</button>
                  <button name="status" value="rejected" className="btn-ghost">Reject</button>
                  {x.status !== "hypothesis" && <button name="status" value="hypothesis" className="btn-ghost">Reset</button>}
                </form>
              </div>
            ))}
          </div>

          {active.length >= 2 && (
            <Card title="Segment comparison" className="mt-6" pad={false}>
              <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
                <thead><tr className="border-b border-line"><th className="th">Measure</th>{active.map((x) => <th key={x.id} className="th normal-case">{x.title}</th>)}</tr></thead>
                <tbody>
                  <tr className="border-b border-line"><td className="td text-muted">Records</td>{active.map((x) => <td key={x.id} className="td"><Pct n={x.d.share.count} of={x.d.share.total} /></td>)}</tr>
                  <tr className="border-b border-line"><td className="td text-muted">Negative</td>{active.map((x) => <td key={x.id} className="td"><Pct n={x.d.sentiment.find((s) => s.s === "negative")?.n ?? 0} of={x.d.share.count} /></td>)}</tr>
                  <tr className="border-b border-line"><td className="td text-muted">Top dissatisfaction</td>{active.map((x) => <td key={x.id} className="td">{x.d.dissatisfaction[0]?.label ?? "—"}</td>)}</tr>
                  <tr className="border-b border-line"><td className="td text-muted">Top need</td>{active.map((x) => <td key={x.id} className="td">{x.d.needs[0]?.label ?? "—"}</td>)}</tr>
                  <tr><td className="td text-muted">Churn signals</td>{active.map((x) => <td key={x.id} className="td"><Pct n={x.d.churn_signals} of={x.d.share.count} /></td>)}</tr>
                </tbody>
              </table></div>
            </Card>
          )}

          {conflicts.length > 0 && (
            <Card title="Contradictory preferences" className="mt-6">
              <ul className="space-y-2 text-sm">{conflicts.slice(0, 5).map((c) => <li key={`${c.product}${c.topic}`}><span className="font-medium">{c.label}</span>{c.product ? ` · ${c.product}` : ""}: {c.pos.length} customers positive, {c.neg.length} negative — may indicate different segments needing different variants or positioning.</li>)}</ul>
            </Card>
          )}
        </>
      )}
    </>
  );
}
