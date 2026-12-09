import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { weights } from "@/lib/scoring";
import { saveWeights } from "@/lib/actions";
import { OPPORTUNITY_STATUSES } from "@/lib/analysis/lexicon";
import { Card, Empty, Note, PageHeader, StatusBadge } from "@/components/ui";
import { NoProject } from "@/components/no-project";
import { PriorityMatrix } from "@/components/charts";

export const metadata = { title: "Opportunity Radar" };

export default async function Opportunities() {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Opportunity Radar" /><NoProject /></>;
  const opps = all<{ id: string; title: string; category: string; f: number; s: number; i: number; m: number; c: number; score: number; status: string; owner: string | null; difficulty: string | null; problem: string; cluster_id: string; recs: number }>(
    `SELECT o.*, c.title AS problem, (SELECT COUNT(*) FROM recommendations r WHERE r.opportunity_id = o.id) AS recs FROM opportunities o
     JOIN problem_clusters c ON c.id = o.cluster_id WHERE o.project_id = ? ORDER BY o.status = 'rejected', o.score DESC`, p.id);
  const candidates = all<{ id: string; title: string; frequency: number; severity: number }>(
    "SELECT id, title, frequency, COALESCE(severity_override, severity) AS severity FROM problem_clusters WHERE project_id = ? AND status != 'rejected' AND frequency > 0 AND id NOT IN (SELECT cluster_id FROM opportunities) ORDER BY frequency DESC LIMIT 6", p.id);
  const w = weights();
  const effort = (d: string | null) => (d === "low" ? 25 : d === "high" ? 80 : 55);

  return (
    <>
      <PageHeader title="Opportunity radar" subtitle={<>Problems converted into potential business opportunities, ranked by a transparent score: <span className="font-mono text-ink">O = {w.F.toFixed(2)}F + {w.S.toFixed(2)}S + {w.I.toFixed(2)}I + {w.M.toFixed(2)}M + {w.C.toFixed(2)}C</span>. This is a prioritisation heuristic, not a revenue prediction.</>} />

      <div className="mb-6 flex flex-wrap gap-2">{OPPORTUNITY_STATUSES.map((s) => <div key={s.key} className="card flex-1 p-3"><StatusBadge status={s.key} /><div className="mt-1 text-xl font-semibold tabular-nums">{opps.filter((o) => o.status === s.key).length}</div><div className="text-[11px] text-faint">{s.meaning}</div></div>)}</div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {opps.length ? (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead><tr className="border-b border-line"><th className="th">#</th><th className="th">Opportunity</th><th className="th">Score</th><th className="th" title="Frequency · Severity · Impact · Market · Confidence">F · S · I · M · C</th><th className="th">Status</th><th className="th">Owner</th></tr></thead>
                <tbody>{opps.map((o, k) => (
                  <tr key={o.id} className={`border-b border-line last:border-0 ${o.status === "rejected" ? "opacity-50" : ""}`}>
                    <td className="td text-faint tabular-nums">{k + 1}</td>
                    <td className="td"><Link href={`/opportunities/${o.id}`} className="font-medium hover:underline">{o.title}</Link><div className="text-xs text-muted">{o.category} · from <Link href={`/problems/${o.cluster_id}`} className="hover:underline">{o.problem}</Link>{o.recs ? ` · ${o.recs} recommendations` : ""}</div></td>
                    <td className="td"><span className="text-lg font-semibold tabular-nums">{o.score}</span></td>
                    <td className="td font-mono text-xs tabular-nums text-muted">{o.f} · {o.s} · {o.i} · {o.m} · {o.c}</td>
                    <td className="td"><StatusBadge status={o.status} /></td>
                    <td className="td text-sm text-muted">{o.owner ?? "—"}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          ) : <Empty title="No opportunities yet">Open a problem in Problem Discovery and choose “Create opportunity”.</Empty>}

          {candidates.length > 0 && (
            <Card title="Problems without an opportunity yet" className="mt-6">
              <ul className="divide-y divide-line">{candidates.map((c) => <li key={c.id} className="flex items-center justify-between gap-2 py-2 text-sm"><Link href={`/problems/${c.id}`} className="hover:underline">{c.title}</Link><span className="text-xs text-muted">{c.frequency} records · severity {c.severity} · <Link className="link" href={`/problems/${c.id}`}>Create →</Link></span></li>)}</ul>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card title="Impact vs implementation difficulty">
            <PriorityMatrix data={opps.filter((o) => o.status !== "rejected").map((o) => ({ id: o.id, title: o.title, impact: o.score, effort: effort(o.difficulty), score: o.score }))} />
          </Card>
          <Card title="Scoring weights">
            <form action={saveWeights} className="space-y-2">
              {([["F", "Frequency"], ["S", "Severity"], ["I", "Customer impact"], ["M", "Market potential"], ["C", "Evidence confidence"]] as const).map(([k, l]) => (
                <label key={k} className="flex items-center justify-between gap-2 text-sm"><span>{l} ({k})</span><input name={k} type="number" step="0.05" min={0} max={1} defaultValue={w[k].toFixed(2)} className="input w-24 text-right" /></label>
              ))}
              <button className="btn-secondary w-full">Save and re-score all</button>
              <Note>Weights are normalised to sum to 1. Changes are logged in the audit trail.</Note>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
