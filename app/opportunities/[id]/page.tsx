import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { score, weights } from "@/lib/scoring";
import { deleteOpportunity, updateOpportunity } from "@/lib/actions";
import { clusterEvidence } from "@/lib/solutions";
import { OPPORTUNITY_CATEGORIES, OPPORTUNITY_STATUSES } from "@/lib/analysis/lexicon";
import { Card, EvidenceQuote, Field, fmtDate, PageHeader, StatusBadge, Strength } from "@/components/ui";
import { GenerateRecsButton } from "@/components/generate-recs";
import { RecommendationList } from "@/components/recommendation-list";

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const o = get<{ id: string; title: string; category: string; customer_need: string | null; target_segment: string | null; potential_solution: string | null; f: number; s: number; i: number; m: number; c: number; score: number; score_notes: string | null; estimated_impact: string | null; difficulty: string | null; validation_experiment: string | null; status: string; owner: string | null; cluster_id: string; problem: string; frequency: number; distinct_customers: number; distinct_interviews: number; evidence_strength: number; created_at: string }>(
    "SELECT o.*, c.title AS problem, c.frequency, c.distinct_customers, c.distinct_interviews, c.evidence_strength FROM opportunities o JOIN problem_clusters c ON c.id = o.cluster_id WHERE o.id = ?", id);
  if (!o) notFound();
  const w = weights();
  const sc = score(o, w);
  const notes = o.score_notes ? JSON.parse(o.score_notes) as Record<string, string> : {};
  const events = all<{ event: string; note: string | null; created_at: string }>("SELECT * FROM opportunity_events WHERE opportunity_id = ? ORDER BY created_at DESC", id);
  const ev = clusterEvidence(o.cluster_id, 6);
  const recs = all<{ id: string; kind: string; title: string; body_json: string; evidence_ids_json: string; provider: string; status: string; created_at: string }>("SELECT * FROM recommendations WHERE opportunity_id = ? ORDER BY kind, created_at", id);
  const personas = all<{ title: string }>("SELECT title FROM personas WHERE status != 'rejected' AND project_id = (SELECT project_id FROM opportunities WHERE id = ?)", id);
  const parts = [["F", "Frequency", o.f, w.F, sc.parts.F, notes.f], ["S", "Severity", o.s, w.S, sc.parts.S, notes.s], ["I", "Customer impact", o.i, w.I, sc.parts.I, notes.i], ["M", "Market potential", o.m, w.M, sc.parts.M, notes.m], ["C", "Evidence confidence", o.c, w.C, sc.parts.C, notes.c]] as const;

  return (
    <>
      <PageHeader eyebrow={<Link href="/opportunities" className="hover:underline">Opportunity radar</Link>} title={o.title} subtitle={<>Addresses <Link href={`/problems/${o.cluster_id}`} className="link">{o.problem}</Link> · {o.category}</>} actions={<StatusBadge status={o.status} />} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={<>Priority score <span className="ml-2 text-2xl tabular-nums">{sc.total}</span><span className="text-sm font-normal text-faint"> / 100</span></>}>
            <div className="space-y-2.5">
              {parts.map(([k, label, v, wt, contrib, note]) => (
                <div key={k}>
                  <div className="flex items-baseline justify-between text-sm"><span><span className="font-mono text-xs text-faint">{k}</span> {label}</span><span className="tabular-nums">{v} × {wt.toFixed(2)} = <b>{contrib.toFixed(1)}</b></span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-subtle"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${v}%` }} /></div>
                  {note && <div className="mt-0.5 text-xs text-faint">{note}</div>}
                </div>
              ))}
            </div>
          </Card>

          <Card title="Problem being addressed — customer evidence" actions={<Link href={`/problems/${o.cluster_id}`} className="text-xs link">All {o.frequency} records</Link>}>
            <div className="mb-3 flex flex-wrap items-center gap-4 text-sm text-muted"><span>{o.frequency} records · {o.distinct_customers} customers · {o.distinct_interviews} interviews</span><Strength value={o.evidence_strength} /></div>
            <div className="space-y-2">{ev.map((e) => <EvidenceQuote key={e.id} text={e.excerpt} meta={<>{e.kind === "interview" ? "Interview" : "Feedback"} · {fmtDate(e.date)}{e.product ? ` · ${e.product}` : ""}{e.rating != null ? ` · ${e.rating}★` : ""}</>} href={e.kind === "feedback" ? `/evidence/${e.id}` : undefined} />)}</div>
          </Card>

          <Card title="Potential solutions & validation (Solution Lab)" actions={<GenerateRecsButton opportunityId={o.id} hasRecs={recs.length > 0} />}>
            <RecommendationList recs={recs} />
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Opportunity details">
            <form action={updateOpportunity} className="space-y-2.5">
              <input type="hidden" name="id" value={o.id} />
              <Field label="Title"><input name="title" className="input" defaultValue={o.title} /></Field>
              <Field label="Status"><select name="status" className="input" defaultValue={o.status}>{OPPORTUNITY_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></Field>
              <Field label="Category"><select name="category" className="input" defaultValue={o.category}>{OPPORTUNITY_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Customer need"><input name="customer_need" className="input" defaultValue={o.customer_need ?? ""} /></Field>
              <Field label="Target customer segment"><input name="target_segment" list="segments" className="input" defaultValue={o.target_segment ?? ""} /><datalist id="segments">{personas.map((p) => <option key={p.title} value={p.title} />)}</datalist></Field>
              <Field label="Potential solution"><textarea name="potential_solution" rows={2} className="input" defaultValue={o.potential_solution ?? ""} /></Field>
              <Field label="Estimated impact (hypothesis)"><input name="estimated_impact" className="input" defaultValue={o.estimated_impact ?? ""} /></Field>
              <Field label="Implementation difficulty"><select name="difficulty" className="input" defaultValue={o.difficulty ?? "medium"}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
              <Field label="Validation experiment"><textarea name="validation_experiment" rows={2} className="input" defaultValue={o.validation_experiment ?? ""} /></Field>
              <Field label="Assigned owner"><input name="owner" className="input" defaultValue={o.owner ?? ""} /></Field>
              <div className="grid grid-cols-5 gap-1">{(["f", "s", "i", "m", "c"] as const).map((k) => <Field key={k} label={k.toUpperCase()}><input name={k} type="number" min={0} max={100} className="input px-1.5 text-center" defaultValue={o[k]} /></Field>)}</div>
              <Field label="Decision note"><input name="decision_note" className="input" placeholder="Why this change?" /></Field>
              <div className="flex justify-between"><button className="btn-primary">Save</button><button formAction={deleteOpportunity.bind(null, o.id)} className="btn-ghost text-bad">Delete</button></div>
            </form>
          </Card>
          <Card title="Decision history">
            <ol className="space-y-2">{events.map((e, k) => <li key={k} className="border-l-2 border-line pl-3 text-sm"><div className="font-medium">{e.event}</div>{e.note && <div className="text-muted">{e.note}</div>}<div className="text-xs text-faint">{fmtDate(e.created_at)}</div></li>)}</ol>
          </Card>
        </div>
      </div>
    </>
  );
}
