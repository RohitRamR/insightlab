import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject, projectProducts } from "@/lib/project";
import { createInterview } from "@/lib/actions";
import { DEFAULT_QUESTIONS } from "@/lib/analysis/lexicon";
import { contradictions } from "@/lib/insights";
import { Badge, Card, Empty, Field, fmtDate, Note, PageHeader, StatusBadge } from "@/components/ui";
import { NoProject } from "@/components/no-project";
import { AnalyzeButton } from "@/components/analyze-button";

export const metadata = { title: "Customer Research" };

export default async function Research({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Customer Research" /><NoProject /></>;
  const sp = await searchParams;
  const products = projectProducts(p.id);
  const interviews = all<{ id: string; reference_code: string; interview_date: string | null; consent_status: string; method: string | null; relationship: string | null; product: string | null; answered: number; questions: number; transcript_name: string | null }>(
    `SELECT i.*, p.name AS product, (SELECT COUNT(*) FROM interview_responses r WHERE r.interview_id = i.id AND r.response != '') AS answered,
     (SELECT COUNT(*) FROM interview_responses r WHERE r.interview_id = i.id) AS questions
     FROM interviews i LEFT JOIN products p ON p.id = i.product_id WHERE i.project_id = ? ORDER BY i.interview_date DESC, i.created_at DESC`, p.id);
  const consented = interviews.filter((i) => i.consent_status === "given");
  const cross = all<{ id: string; title: string; n: number; refs: string }>(
    `SELECT c.id, c.title, COUNT(DISTINCT i.id) AS n, GROUP_CONCAT(DISTINCT i.reference_code) AS refs FROM problem_clusters c
     JOIN evidence_links e ON e.cluster_id = c.id JOIN interview_responses r ON r.id = e.interview_response_id JOIN interviews i ON i.id = r.interview_id
     WHERE c.project_id = ? AND c.status != 'rejected' GROUP BY c.id ORDER BY n DESC`, p.id);
  const unique = cross.filter((c) => c.n === 1);
  const conflicts = contradictions(p.id).filter((c) => [...c.pos, ...c.neg].some((x) => x.id.startsWith("ir_")));
  const lastRun = all<{ id: string; status: string; error: string | null; stats_json: string | null }>("SELECT * FROM analysis_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1", p.id)[0];

  return (
    <>
      <PageHeader title="Customer research" subtitle="Conduct and manage real customer interviews. Each finding links back to the specific interview and passage. Interview evidence is kept separate from public reviews."
        actions={<Link href="/research?new=1" className="btn-primary">New interview</Link>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-4"><div className="text-xs text-muted">Interviews</div><div className="text-2xl font-semibold">{interviews.length}</div><div className="text-xs text-faint">{consented.length} with recorded consent · target ≥ 5</div></div>
        <div className="card p-4"><div className="text-xs text-muted">Problems raised in interviews</div><div className="text-2xl font-semibold">{cross.length}</div><div className="text-xs text-faint">{unique.length} raised by only one participant</div></div>
        <div className="card flex flex-col justify-center p-4"><AnalyzeButton projectId={p.id} label="Analyse interviews" lastRun={lastRun ? { id: lastRun.id, status: lastRun.status, error: lastRun.error, stats: lastRun.stats_json ? JSON.parse(lastRun.stats_json) : null } : null} /></div>
      </div>
      {consented.length < 5 && <div className="mb-6"><Note tone="warn">{consented.length} of the recommended 5 consented interviews recorded. Only interviews with consent status “given” are included in analysis. Never enter fictional answers.</Note></div>}

      {sp.new && (
        <Card title="Create an interview" className="mb-6">
          <form action={createInterview} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="project_id" value={p.id} />
            <Field label="Reference ID" hint="Leave blank to auto-number. Do not use the customer's name."><input name="reference_code" className="input" placeholder={`INT-${String(interviews.length + 1).padStart(3, "0")}`} /></Field>
            <Field label="Interview date"><input name="interview_date" type="date" className="input" required /></Field>
            <Field label="Consent status"><select name="consent_status" className="input"><option value="given">Consent given</option><option value="pending">Pending</option><option value="declined">Declined</option></select></Field>
            <Field label="Product or category discussed"><select name="product_id" className="input"><option value="">—</option>{products.map((x) => <option key={x.id} value={x.id}>{x.brand} · {x.name}</option>)}</select></Field>
            <Field label="Customer relationship to product"><select name="relationship" className="input"><option>Current user</option><option>Former user</option><option>Considering purchase</option><option>Competitor user</option></select></Field>
            <Field label="Customer segment (if known)"><input name="customer_segment" className="input" /></Field>
            <Field label="Interviewer"><input name="interviewer" className="input" /></Field>
            <Field label="Method"><select name="method" className="input"><option>Video call</option><option>Phone</option><option>In person</option><option>Chat / written</option></select></Field>
            <Field label="Notes"><input name="notes" className="input" /></Field>
            <Field label="Questionnaire (one question per line — adapt to the category, avoid leading questions)" className="sm:col-span-3"><textarea name="questions" rows={8} className="input font-mono text-xs" defaultValue={DEFAULT_QUESTIONS.join("\n")} /></Field>
            <div className="flex gap-2 sm:col-span-3"><button className="btn-primary">Create and enter responses</button><Link href="/research" className="btn-ghost">Cancel</Link></div>
          </form>
        </Card>
      )}

      {interviews.length ? (
        <div className="card mb-6 overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead><tr className="border-b border-line"><th className="th">Reference</th><th className="th">Date</th><th className="th">Product</th><th className="th">Relationship · method</th><th className="th">Answered</th><th className="th">Consent</th></tr></thead>
            <tbody>{interviews.map((i) => (
              <tr key={i.id} className="border-b border-line last:border-0">
                <td className="td font-medium"><Link className="link" href={`/research/${i.id}`}>{i.reference_code}</Link>{i.transcript_name ? <Badge className="ml-1">transcript</Badge> : null}</td>
                <td className="td text-muted">{fmtDate(i.interview_date)}</td>
                <td className="td">{i.product ?? "—"}</td>
                <td className="td text-muted">{[i.relationship, i.method].filter(Boolean).join(" · ")}</td>
                <td className="td tabular-nums">{i.answered} / {i.questions}</td>
                <td className="td"><StatusBadge status={i.consent_status} /></td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : !sp.new && <Empty title="No interviews yet" action={<Link href="/research?new=1" className="btn-primary">Create the first interview</Link>}>Record five or more genuine customer conversations. They are the primary evidence for this research.</Empty>}

      {cross.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Cross-interview comparison" pad={false}>
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className="th">Problem</th><th className="th">Participants</th></tr></thead>
              <tbody>{cross.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0">
                  <td className="td"><Link href={`/problems/${c.id}`} className="hover:underline">{c.title}</Link><div className="text-xs text-faint">{c.refs.split(",").join(", ")}</div></td>
                  <td className="td whitespace-nowrap"><span className="font-semibold tabular-nums">{c.n}</span> <span className="text-muted">of {consented.length}</span>{c.n === consented.length && consented.length > 1 ? <Badge tone="blue" className="ml-1">all</Badge> : c.n === 1 ? <Badge className="ml-1">unique</Badge> : null}</td>
                </tr>))}</tbody>
            </table>
          </Card>
          <Card title="Conflicting opinions in interviews">
            {conflicts.length ? conflicts.map((c) => (
              <div key={`${c.product}${c.topic}`} className="mb-3 text-sm"><div className="font-medium">{c.label}{c.product ? ` · ${c.product}` : ""}</div><div className="text-xs text-muted">{c.pos.length} positive vs {c.neg.length} negative statements (interviews and feedback)</div></div>
            )) : <p className="text-sm text-muted">No conflicting opinions detected involving interview evidence.</p>}
          </Card>
        </div>
      )}
    </>
  );
}
