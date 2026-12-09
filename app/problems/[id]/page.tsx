import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { mergeProblems, reviewProblem, splitProblem } from "@/lib/actions";
import { suggestInputs } from "@/lib/scoring";
import { OPPORTUNITY_CATEGORIES, ROOT_CAUSES, SOLUTIONS, type TopicKey } from "@/lib/analysis/lexicon";
import { AIBlock, Badge, Card, EvidenceTypeBadge, Field, fmtDate, Note, PageHeader, Pct, SentimentBadge, StatusBadge, Strength } from "@/components/ui";
import { ProblemTrend } from "@/components/charts";
import { createOpportunity } from "@/lib/actions";

export default async function ProblemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ split?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const c = get<{ id: string; project_id: string; key: string; title: string; description: string | null; topic: string | null; customer_need: string | null; frequency: number; distinct_customers: number; distinct_interviews: number; severity: number; severity_override: number | null; evidence_strength: number; trend_json: string | null; emerging: number; explanation: string | null; status: string; analyst_notes: string | null; manual: number; updated_at: string | null }>(
    "SELECT * FROM problem_clusters WHERE id = ?", id);
  if (!c) notFound();
  const ev = all<{ link_id: string; excerpt: string; reason: string; pinned: number; fid: string | null; rid: string | null; text: string; rating: number | null; date: string | null; product: string | null; brand: string | null; source: string | null; etype: string; sentiment: string | null; segment: string | null; interview: string | null; interview_id: string | null; is_assumption: number | null }>(
    `SELECT e.id AS link_id, e.excerpt, e.reason, e.pinned, e.feedback_id AS fid, e.interview_response_id AS rid,
       COALESCE(f.original_text, r.response) AS text, f.rating, COALESCE(f.feedback_date, i.interview_date) AS date,
       p.name AS product, b.name AS brand, COALESCE(s.source_name, 'Interview') AS source, COALESCE(f.evidence_type, 'direct') AS etype, a.sentiment,
       COALESCE(f.customer_segment, i.customer_segment) AS segment, i.reference_code AS interview, i.id AS interview_id, a.is_assumption
     FROM evidence_links e
     LEFT JOIN feedback_records f ON f.id = e.feedback_id LEFT JOIN interview_responses r ON r.id = e.interview_response_id LEFT JOIN interviews i ON i.id = r.interview_id
     LEFT JOIN products p ON p.id = COALESCE(f.product_id, i.product_id) LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN feedback_sources s ON s.id = f.source_id
     LEFT JOIN feedback_analyses a ON (a.feedback_id = e.feedback_id OR a.interview_response_id = e.interview_response_id)
     WHERE e.cluster_id = ? ORDER BY e.interview_response_id IS NULL, date DESC`, id);
  const trend = c.trend_json ? JSON.parse(c.trend_json) : null;
  const sourceBreak = new Map<string, number>(); for (const e of ev) sourceBreak.set(e.source ?? "Unknown", (sourceBreak.get(e.source ?? "Unknown") ?? 0) + 1);
  const sentBreak = new Map<string, number>(); for (const e of ev) sentBreak.set(e.sentiment ?? "—", (sentBreak.get(e.sentiment ?? "—") ?? 0) + 1);
  const productBreak = new Map<string, number>(); for (const e of ev) if (e.product) productBreak.set(`${e.brand} · ${e.product}`, (productBreak.get(`${e.brand} · ${e.product}`) ?? 0) + 1);
  const segBreak = new Map<string, number>(); for (const e of ev) if (e.segment) segBreak.set(e.segment, (segBreak.get(e.segment) ?? 0) + 1);
  const personas = all<{ id: string; title: string; n: number }>(
    `SELECT pe.id, pe.title, COUNT(*) AS n FROM evidence_links pl JOIN personas pe ON pe.id = pl.persona_id
     WHERE COALESCE(pl.feedback_id, pl.interview_response_id) IN (SELECT COALESCE(feedback_id, interview_response_id) FROM evidence_links WHERE cluster_id = ?) GROUP BY pe.id ORDER BY n DESC`, id);
  const opps = all<{ id: string; title: string; score: number; status: string }>("SELECT * FROM opportunities WHERE cluster_id = ?", id);
  const others = all<{ id: string; title: string }>("SELECT id, title FROM problem_clusters WHERE project_id = ? AND id != ? ORDER BY title", c.project_id, id);
  const assumptions = ev.filter((e) => e.is_assumption).length;
  const sug = c.frequency ? suggestInputs(id) : null;
  const lib = SOLUTIONS[c.key];
  const sev = c.severity_override ?? c.severity;

  return (
    <>
      <PageHeader eyebrow={<Link href="/problems" className="hover:underline">Problem discovery</Link>} title={c.title} subtitle={c.description}
        actions={<><StatusBadge status={c.status} />{c.emerging ? <Badge tone="warn">Emerging</Badge> : null}</>} />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="card p-3"><div className="text-xs text-muted">Supporting records</div><div className="text-xl font-semibold tabular-nums">{c.frequency}</div><div className="text-xs text-faint">{ev.filter((e) => e.fid).length} feedback · {c.distinct_interviews} interviews</div></div>
        <div className="card p-3"><div className="text-xs text-muted">Distinct customers</div><div className="text-xl font-semibold tabular-nums">{c.distinct_customers}</div><div className="text-xs text-faint">records without an ID counted individually</div></div>
        <div className="card p-3"><div className="text-xs text-muted">Severity</div><div className={`text-xl font-semibold ${sev >= 60 ? "text-bad" : sev >= 40 ? "text-warn" : ""}`}>{sev}/100</div><div className="text-xs text-faint">{c.severity_override != null ? "analyst-set" : "estimated — review"}</div></div>
        <div className="card p-3"><div className="text-xs text-muted">Evidence strength</div><div className="mt-1"><Strength value={c.evidence_strength} /></div><div className="text-xs text-faint">{c.evidence_strength}/100</div></div>
        <div className="card p-3"><div className="text-xs text-muted">Trend (30 days)</div>{trend ? <><div className="text-sm font-semibold"><Pct n={trend.recent} of={trend.recentTotal} /></div><div className="text-xs text-faint">prior 30d: {trend.prior} of {trend.priorTotal}</div></> : "—"}</div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <AIBlock label="Why these records were grouped">
            <p>{c.explanation}</p>
            {c.customer_need && <p className="mt-2"><span className="font-medium">Observed customer need:</span> {c.customer_need}</p>}
            {assumptions > 0 && <p className="mt-2 text-warn">{assumptions} of {ev.length} statements are customer speculation (“I think…”) rather than reported experience.</p>}
          </AIBlock>
          {c.topic && ROOT_CAUSES[c.topic as TopicKey] && (
            <AIBlock label="Root-cause hypotheses — unverified">
              <p className="text-muted">Possible explanations to investigate. The evidence alone cannot show which, if any, is true:</p>
              <ul className="mt-1 list-disc pl-5">{ROOT_CAUSES[c.topic as TopicKey]!.map((r) => <li key={r}>{r}</li>)}</ul>
              {lib && <p className="mt-2 text-muted">Suggested first check: {lib.experiments[0]}</p>}
            </AIBlock>
          )}

          <Card title={`Supporting evidence (${ev.length})`} pad={false} actions={!sp.split ? <Link href={`?split=1`} className="text-xs link">Split cluster…</Link> : <Link href="?" className="text-xs link">Cancel split</Link>}>
            <form action={splitProblem}>
              <input type="hidden" name="id" value={c.id} />
              <ul className="divide-y divide-line">
                {ev.map((e) => (
                  <li key={e.link_id} className="flex gap-3 px-4 py-3">
                    {sp.split && <input type="checkbox" name="links" value={e.link_id} className="mt-1" aria-label="Move to new problem" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">“{e.excerpt}”</p>
                      {e.text !== e.excerpt && <details className="mt-1"><summary className="cursor-pointer text-xs text-faint">Full original text</summary><p className="mt-1 text-xs text-muted">{e.text}</p></details>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                        <EvidenceTypeBadge type={e.etype} /><SentimentBadge s={e.sentiment} />
                        <span>{e.interview ? `Interview ${e.interview}` : e.source}</span>·<span>{fmtDate(e.date)}</span>{e.product && <>·<span>{e.product}</span></>}{e.rating != null && <>·<span>{e.rating}★</span></>}
                        {e.pinned ? <Badge>analyst-assigned</Badge> : null}
                        {e.fid ? <Link className="link" href={`/evidence/${e.fid}`}>Open record</Link> : <Link className="link" href={`/research/${e.interview_id}#${e.rid}`}>Open interview</Link>}
                      </div>
                      <div className="mt-1 text-[11px] text-faint">{e.reason}</div>
                    </div>
                  </li>
                ))}
              </ul>
              {sp.split && <div className="flex flex-wrap items-end gap-2 border-t border-line p-4"><Field label="Title for the new problem"><input name="new_title" required className="input" /></Field><button className="btn-primary">Move selected to new problem</button></div>}
            </form>
          </Card>

          {trend?.months?.length > 0 && <Card title="Timeline — mentions vs total records per month"><ProblemTrend data={trend.months} /></Card>}
        </div>

        <div className="space-y-6">
          <Card title="Analyst review">
            <form action={reviewProblem} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <Field label="Title"><input name="title" className="input" defaultValue={c.title} /></Field>
              <Field label="Description"><textarea name="description" rows={2} className="input" defaultValue={c.description ?? ""} /></Field>
              <Field label="Customer need"><input name="customer_need" className="input" defaultValue={c.customer_need ?? ""} /></Field>
              <Field label="Severity override (0–100)" hint={`Heuristic estimate: ${c.severity}`}><input name="severity_override" type="number" min={0} max={100} className="input" defaultValue={c.severity_override ?? ""} /></Field>
              <Field label="Analyst notes"><textarea name="analyst_notes" rows={3} className="input" defaultValue={c.analyst_notes ?? ""} /></Field>
              <div className="flex flex-wrap gap-2">
                <button name="status" value="approved" className="btn-primary">Approve</button>
                <button name="status" value="needs_review" className="btn-secondary">Save</button>
                <button name="status" value="rejected" className="btn-danger">Reject</button>
              </div>
            </form>
          </Card>

          <Card title="Breakdown">
            {[["Sources", sourceBreak], ["Sentiment", sentBreak], ["Products", productBreak], ["Customer segments", segBreak]].map(([label, m]) => (m as Map<string, number>).size ? (
              <div key={label as string} className="mb-3"><div className="mb-1 text-xs font-medium text-muted">{label as string}</div>
                {[...(m as Map<string, number>).entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k} className="flex justify-between text-sm"><span className="truncate">{k}</span><Pct n={v} of={ev.length} /></div>)}</div>) : null)}
            {personas.length > 0 && <div><div className="mb-1 text-xs font-medium text-muted">Related customer segments</div>{personas.map((x) => <div key={x.id} className="flex justify-between text-sm"><Link href="/personas" className="hover:underline">{x.title}</Link><span className="text-faint">{x.n}</span></div>)}</div>}
          </Card>

          <Card title="Linked opportunities">
            {opps.map((o) => <div key={o.id} className="mb-2 flex items-center justify-between gap-2 text-sm"><Link href={`/opportunities/${o.id}`} className="hover:underline">{o.title}</Link><span className="text-xs tabular-nums text-muted">{o.score}</span></div>)}
            {c.status === "rejected" ? <Note>Rejected problems cannot become opportunities.</Note> : c.frequency === 0 ? <Note>No supporting evidence in the latest run.</Note> : (
              <details open={!opps.length}>
                <summary className="cursor-pointer text-sm font-medium text-primary">Create opportunity from this problem</summary>
                <form action={createOpportunity} className="mt-3 space-y-2">
                  <input type="hidden" name="cluster_id" value={c.id} />
                  <Field label="Title"><input name="title" className="input" defaultValue={`Address: ${c.title}`} /></Field>
                  <Field label="Category"><select name="category" className="input" defaultValue={lib?.category ?? "Existing product improvement"}>{OPPORTUNITY_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</select></Field>
                  <Field label="Potential solution"><input name="potential_solution" className="input" defaultValue={lib?.concept ?? ""} /></Field>
                  {sug && <div className="grid grid-cols-5 gap-1">{(["f", "s", "i", "m", "c"] as const).map((k) => <Field key={k} label={k.toUpperCase()}><input name={k} type="number" min={0} max={100} className="input px-1.5 text-center" defaultValue={sug.inputs[k]} title={sug.notes[k]} /></Field>)}</div>}
                  <p className="text-[11px] text-faint">F frequency · S severity · I impact · M market potential · C confidence. Suggested from evidence; hover for reasoning.</p>
                  <button className="btn-primary w-full">Create opportunity</button>
                </form>
              </details>
            )}
          </Card>

          {others.length > 0 && (
            <Card title="Merge another problem into this one">
              <form action={mergeProblems} className="space-y-2">
                <input type="hidden" name="target" value={c.id} />
                <select name="source" className="input" required>{others.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select>
                <button className="btn-secondary w-full">Merge</button>
                <p className="text-[11px] text-faint">The merge is remembered on future analysis runs.</p>
              </form>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
