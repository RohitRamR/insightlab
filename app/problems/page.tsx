import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject, projectProducts } from "@/lib/project";
import { contradictions } from "@/lib/insights";
import { Badge, Card, Empty, PageHeader, StatusBadge, Strength } from "@/components/ui";
import { NoProject } from "@/components/no-project";
import { AnalyzeButton } from "@/components/analyze-button";

export const metadata = { title: "Problem Discovery" };

type C = { id: string; title: string; customer_need: string | null; frequency: number; distinct_customers: number; distinct_interviews: number; severity: number; severity_override: number | null; evidence_strength: number; status: string; emerging: number; manual: number };

export default async function Problems({ searchParams }: { searchParams: Promise<{ sort?: string; status?: string; product?: string }> }) {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Problem Discovery" /><NoProject /></>;
  const sp = await searchParams;
  const products = projectProducts(p.id);
  const productFilter = sp.product ? "AND c.id IN (SELECT e.cluster_id FROM evidence_links e JOIN feedback_records f ON f.id = e.feedback_id WHERE f.product_id = ?)" : "";
  let rows = all<C>(`SELECT c.* FROM problem_clusters c WHERE c.project_id = ? ${sp.status ? "AND c.status = ?" : "AND c.status != 'rejected'"} ${productFilter}`,
    ...[p.id, ...(sp.status ? [sp.status] : []), ...(sp.product ? [sp.product] : [])]);
  const sev = (c: C) => c.severity_override ?? c.severity;
  rows = rows.sort((a, b) => sp.sort === "severity" ? sev(b) - sev(a) : sp.sort === "strength" ? b.evidence_strength - a.evidence_strength : b.frequency - a.frequency);
  const totalRecords = all<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_records WHERE project_id = ? AND competitor_product_id IS NULL AND is_irrelevant = 0", p.id)[0].n;

  // Heatmap: problem × product (distinct records)
  const heat = all<{ cluster_id: string; product_id: string; n: number }>(
    `SELECT e.cluster_id, f.product_id, COUNT(DISTINCT f.id) AS n FROM evidence_links e JOIN feedback_records f ON f.id = e.feedback_id
     JOIN problem_clusters c ON c.id = e.cluster_id WHERE c.project_id = ? AND f.product_id IS NOT NULL GROUP BY 1, 2`, p.id);
  const perProduct = new Map(all<{ product_id: string; n: number }>("SELECT product_id, COUNT(*) AS n FROM feedback_records WHERE project_id = ? AND is_irrelevant = 0 GROUP BY product_id", p.id).map((r) => [r.product_id, r.n]));
  const heatMax = Math.max(1, ...heat.map((h) => h.n / (perProduct.get(h.product_id) || 1)));
  const conflicts = contradictions(p.id);
  const lastRun = all<{ id: string; status: string; error: string | null; stats_json: string | null }>("SELECT * FROM analysis_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1", p.id)[0];
  const qs = (o: Record<string, string | undefined>) => "?" + new URLSearchParams(Object.entries({ ...sp, ...o }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Problem discovery" subtitle="Recurring customer problems grouped by meaning. Frequency and severity are shown separately — a frequent complaint is not automatically a serious one."
        actions={<AnalyzeButton projectId={p.id} label="Re-run analysis" lastRun={lastRun ? { id: lastRun.id, status: lastRun.status, error: lastRun.error, stats: lastRun.stats_json ? JSON.parse(lastRun.stats_json) : null } : null} />} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Sort:</span>
        {[["frequency", "Frequency"], ["severity", "Severity"], ["strength", "Evidence strength"]].map(([k, l]) => <Link key={k} href={qs({ sort: k })} className={`rounded px-2 py-1 ${(sp.sort ?? "frequency") === k ? "bg-primary-soft text-primary" : "text-muted hover:bg-subtle"}`}>{l}</Link>)}
        <span className="ml-3 text-muted">Status:</span>
        {[["", "Active"], ["needs_review", "Needs review"], ["approved", "Approved"], ["rejected", "Rejected"]].map(([k, l]) => <Link key={k} href={qs({ status: k || undefined })} className={`rounded px-2 py-1 ${(sp.status ?? "") === k ? "bg-primary-soft text-primary" : "text-muted hover:bg-subtle"}`}>{l}</Link>)}
        {products.length > 1 && <form className="ml-auto"><select name="product" defaultValue={sp.product ?? ""} className="input h-8 py-0 text-xs" aria-label="Product">{[<option key="" value="">All products</option>, ...products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)]}</select><button className="sr-only">Filter</button></form>}
      </div>

      {rows.length ? (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead><tr className="border-b border-line"><th className="th">Problem</th><th className="th">Frequency</th><th className="th">Customers</th><th className="th">Interviews</th><th className="th">Severity</th><th className="th">Evidence</th><th className="th">Status</th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id} className="border-b border-line last:border-0 hover:bg-subtle/60">
                <td className="td"><Link href={`/problems/${c.id}`} className="font-medium hover:underline">{c.title}</Link>{c.emerging ? <Badge tone="warn" className="ml-1.5">Emerging</Badge> : null}{c.manual ? <Badge className="ml-1.5">analyst-defined</Badge> : null}{c.customer_need && <div className="text-xs text-muted">Need: {c.customer_need}</div>}</td>
                <td className="td tabular-nums">{c.frequency}<div className="text-xs text-faint">of {totalRecords} records</div></td>
                <td className="td tabular-nums">{c.distinct_customers}</td>
                <td className="td tabular-nums">{c.distinct_interviews}</td>
                <td className="td"><Badge tone={sev(c) >= 60 ? "bad" : sev(c) >= 40 ? "warn" : "neutral"}>{sev(c)}{c.severity_override != null ? " (analyst)" : ""}</Badge></td>
                <td className="td"><Strength value={c.evidence_strength} /></td>
                <td className="td"><StatusBadge status={c.status} /></td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : <Empty title="No problems discovered yet">Import feedback or record interviews, then run analysis. Problems need at least one supporting record.</Empty>}

      {rows.length > 0 && products.length > 0 && (
        <Card title="Problem heatmap — share of each product's records" className="mt-6" pad={false}>
          <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
            <thead><tr className="border-b border-line"><th className="th">Problem</th>{products.map((x) => <th key={x.id} className="th normal-case">{x.name}<div className="font-normal normal-case text-faint">{perProduct.get(x.id) ?? 0} records</div></th>)}</tr></thead>
            <tbody>{rows.slice(0, 12).map((c) => (
              <tr key={c.id} className="border-b border-line last:border-0">
                <td className="td"><Link href={`/problems/${c.id}`} className="hover:underline">{c.title}</Link></td>
                {products.map((x) => { const n = heat.find((h) => h.cluster_id === c.id && h.product_id === x.id)?.n ?? 0; const tot = perProduct.get(x.id) ?? 0; const share = tot ? n / tot : 0;
                  return <td key={x.id} className="td"><span className="inline-block min-w-20 rounded px-2 py-1 text-xs tabular-nums" style={{ background: n ? `rgba(180,35,24,${0.08 + 0.6 * (share / heatMax)})` : "transparent", color: share / heatMax > 0.6 ? "white" : undefined }}>{n ? `${Math.round(share * 100)}% (${n}/${tot})` : "—"}</span></td>; })}
              </tr>))}</tbody>
          </table></div>
        </Card>
      )}

      {conflicts.length > 0 && (
        <Card title="Contradictions — customers disagree" className="mt-6">
          <p className="mb-3 text-sm text-muted">The same aspect is praised by some customers and criticised by others. A single fix may not satisfy both groups; consider variants or different positioning.</p>
          <div className="grid gap-4 md:grid-cols-2">
            {conflicts.slice(0, 6).map((c) => (
              <div key={`${c.product}${c.topic}`} className="rounded-md border border-line p-3">
                <div className="mb-2 text-sm font-semibold">{c.label}{c.product ? <span className="font-normal text-muted"> · {c.product}</span> : null}</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div><div className="mb-1 font-medium text-good">{c.pos.length} positive</div>{c.pos.slice(0, 2).map((x) => <Link key={x.id} href={x.id.startsWith("fb_") ? `/evidence/${x.id}` : "/research"} className="mb-1 block text-muted hover:underline">“{x.text}”</Link>)}</div>
                  <div><div className="mb-1 font-medium text-bad">{c.neg.length} negative</div>{c.neg.slice(0, 2).map((x) => <Link key={x.id} href={x.id.startsWith("fb_") ? `/evidence/${x.id}` : "/research"} className="mb-1 block text-muted hover:underline">“{x.text}”</Link>)}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
