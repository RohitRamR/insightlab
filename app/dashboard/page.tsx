import Link from "next/link";
import { all, get } from "@/lib/db";
import { currentProject, feedbackWhere, FEEDBACK_FROM, projectProducts } from "@/lib/project";
import { Badge, Card, Empty, fmtDate, Kpi, Meter, PageHeader, Pct, StatusBadge, Strength } from "@/components/ui";
import { NoProject } from "@/components/no-project";
import { AnalyzeButton } from "@/components/analyze-button";
import { SentimentByGroup, VolumeTrend } from "@/components/charts";

export const metadata = { title: "Overview" };

type SP = Promise<Record<string, string | undefined>>;

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Overview" /><NoProject /></>;
  const sp = await searchParams;
  const filters = { brand: sp.brand, product: sp.product, from: sp.from, to: sp.to, source: sp.source };
  const w = feedbackWhere(p.id, filters);
  const products = projectProducts(p.id);
  const brands = [...new Map(products.map((x) => [x.brand_id, x.brand])).entries()];
  const sources = all<{ id: string; source_name: string }>("SELECT DISTINCT s.id, s.source_name FROM feedback_sources s JOIN feedback_records f ON f.source_id = s.id WHERE f.project_id = ?", p.id);

  const total = get<{ n: number }>(`SELECT COUNT(*) AS n ${FEEDBACK_FROM} WHERE ${w.sql}`, ...w.params)!.n;
  const sent = all<{ sentiment: string | null; n: number }>(`SELECT a.sentiment, COUNT(*) AS n ${FEEDBACK_FROM} WHERE ${w.sql} GROUP BY a.sentiment`, ...w.params);
  const analysed = sent.filter((x) => x.sentiment).reduce((a, b) => a + b.n, 0);
  const sc = (k: string) => sent.find((x) => x.sentiment === k)?.n ?? 0;
  const interviews = get<{ n: number; c: number }>("SELECT COUNT(*) AS n, SUM(consent_status = 'given') AS c FROM interviews WHERE project_id = ?", p.id)!;
  const problems = all<{ id: string; title: string; frequency: number; distinct_customers: number; distinct_interviews: number; severity: number; severity_override: number | null; evidence_strength: number; status: string; emerging: number; trend_json: string }>(
    "SELECT * FROM problem_clusters WHERE project_id = ? AND status != 'rejected' AND frequency > 0 ORDER BY frequency DESC", p.id);
  const sev = (x: { severity: number; severity_override: number | null }) => x.severity_override ?? x.severity;
  const high = problems.filter((x) => sev(x) >= 60);
  const opps = get<{ n: number; v: number }>("SELECT COUNT(*) AS n, SUM(status IN ('testing','validated')) AS v FROM opportunities WHERE project_id = ? AND status != 'rejected'", p.id)!;
  const reports = get<{ n: number }>("SELECT COUNT(*) AS n FROM reports WHERE project_id = ?", p.id)!.n;
  const lastRun = get<{ id: string; status: string; error: string | null; stats_json: string | null; finished_at: string | null }>("SELECT * FROM analysis_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1", p.id);
  const unanalysed = get<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_records f LEFT JOIN feedback_analyses a ON a.feedback_id = f.id WHERE f.project_id = ? AND a.id IS NULL", p.id)!.n;

  const byBrand = all<{ name: string; sentiment: string; n: number }>(
    `SELECT COALESCE(p.name, co.name || ' (competitor)') AS name, a.sentiment, COUNT(*) AS n ${FEEDBACK_FROM} WHERE ${feedbackWhere(p.id, { ...filters, scope: "all" }).sql} AND a.sentiment IS NOT NULL GROUP BY 1, 2`,
    ...feedbackWhere(p.id, { ...filters, scope: "all" }).params);
  const groups = new Map<string, { name: string; positive: number; negative: number; mixed: number; neutral: number }>();
  for (const r of byBrand) { const g = groups.get(r.name) ?? { name: r.name, positive: 0, negative: 0, mixed: 0, neutral: 0 }; g[r.sentiment as "positive"] += r.n; groups.set(r.name, g); }
  const monthly = all<{ month: string; total: number; negative: number }>(
    `SELECT substr(f.feedback_date, 1, 7) AS month, COUNT(*) AS total, SUM(a.sentiment = 'negative') AS negative ${FEEDBACK_FROM} WHERE ${w.sql} AND f.feedback_date IS NOT NULL AND a.sentiment IS NOT NULL GROUP BY 1 ORDER BY 1`, ...w.params)
    .map((m) => ({ ...m, share: m.total ? Math.round((100 * m.negative) / m.total) : 0 }));
  const brandTable = all<{ brand: string; records: number; negative: number; problems: number }>(
    `SELECT b.name AS brand, COUNT(DISTINCT f.id) AS records, COUNT(DISTINCT CASE WHEN a.sentiment = 'negative' THEN f.id END) AS negative,
     (SELECT COUNT(DISTINCT e.cluster_id) FROM evidence_links e JOIN feedback_records f2 ON f2.id = e.feedback_id JOIN products p2 ON p2.id = f2.product_id WHERE p2.brand_id = b.id AND f2.project_id = ? AND e.cluster_id IS NOT NULL) AS problems
     FROM feedback_records f JOIN products p ON p.id = f.product_id JOIN brands b ON b.id = p.brand_id LEFT JOIN feedback_analyses a ON a.feedback_id = f.id
     WHERE f.project_id = ? AND f.is_irrelevant = 0 GROUP BY b.id ORDER BY records DESC`, p.id, p.id);
  const activity = all<{ action: string; detail: string | null; created_at: string }>("SELECT action, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 8");
  const emerging = problems.filter((x) => x.emerging);
  const productCount = products.length;
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader
        eyebrow="Research project"
        title={p.name}
        subtitle={p.research_question ? <>Research question: <span className="text-ink">{p.research_question}</span></> : "Add a research question in Research Projects to focus the analysis."}
        actions={<AnalyzeButton projectId={p.id} lastRun={lastRun ? { id: lastRun.id, status: lastRun.status, error: lastRun.error, stats: lastRun.stats_json ? JSON.parse(lastRun.stats_json) : null } : null} />}
      />

      <form className="card mb-6 grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6" method="get">
        <select name="brand" defaultValue={sp.brand ?? ""} className="input" aria-label="Brand"><option value="">All brands</option>{brands.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <select name="product" defaultValue={sp.product ?? ""} className="input" aria-label="Product"><option value="">All products</option>{products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select name="source" defaultValue={sp.source ?? ""} className="input" aria-label="Source"><option value="">All sources</option>{sources.map((x) => <option key={x.id} value={x.id}>{x.source_name}</option>)}</select>
        <input type="date" name="from" defaultValue={sp.from} className="input" aria-label="From date" />
        <input type="date" name="to" defaultValue={sp.to} className="input" aria-label="To date" />
        <div className="flex gap-2"><button className="btn-secondary flex-1">Apply</button>{qs && <Link href="/dashboard" className="btn-ghost">Reset</Link>}</div>
      </form>

      {unanalysed > 0 && <div className="mb-4 rounded-md border border-primary/20 bg-primary-soft px-3 py-2 text-sm text-primary">{unanalysed} record{unanalysed === 1 ? "" : "s"} (including competitor and unassigned records) not yet analysed. Run analysis to update problems, segments and opportunities.</div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Feedback records" value={total} hint={`${analysed} analysed`} href={`/customer-voice?${qs}`} />
        <Kpi label="Customer interviews" value={interviews.n} hint={`${interviews.c ?? 0} with consent · target ≥ 5`} href="/research" tone={(interviews.c ?? 0) < 5 ? "warn" : undefined} />
        <Kpi label="Brands · products" value={`${brands.length} · ${productCount}`} hint="in this project" href="/products" />
        <Kpi label="Problems identified" value={problems.length} hint={`${problems.filter((x) => x.status === "approved").length} analyst-approved`} href="/problems" />
        <Kpi label="High-severity problems" value={high.length} hint="severity ≥ 60" href="/problems?sort=severity" tone={high.length ? "bad" : undefined} />
        <Kpi label="Opportunities" value={opps.n} hint={`${opps.v ?? 0} testing or validated`} href="/opportunities" />
        <Kpi label="Emerging problems" value={emerging.length} hint="rising share, last 30 days" href="/trends" tone={emerging.length ? "warn" : undefined} />
        <Kpi label="Reports generated" value={reports} href="/reports" />
      </div>

      {!total && !interviews.n ? (
        <div className="mt-6"><Empty title="No evidence yet" action={<div className="flex gap-2"><Link className="btn-primary" href="/customer-voice/import">Import feedback</Link><Link className="btn-secondary" href="/research?new=1">Add interview</Link></div>}>Import customer feedback or record customer interviews to begin.</Empty></div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card title="How do customers feel?" className="lg:col-span-1">
            <ul className="space-y-3">
              {(["negative", "mixed", "neutral", "positive"] as const).map((k) => (
                <li key={k}>
                  <div className="mb-1 flex justify-between text-sm"><Link className="capitalize hover:underline" href={`/customer-voice?sentiment=${k}&${qs}`}>{k}</Link><Pct n={sc(k)} of={analysed} /></div>
                  <Meter value={sc(k)} max={analysed} tone={k === "negative" ? "bad" : k === "mixed" ? "warn" : k === "positive" ? "good" : "primary"} />
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-faint">Mosaic products only; competitor feedback excluded. Mixed = praise and criticism in the same record.</p>
          </Card>

          <Card title="Top customer problems" className="lg:col-span-2" actions={<Link href="/problems" className="text-xs link">All problems</Link>}>
            {problems.length ? (
              <ul className="divide-y divide-line">
                {problems.slice(0, 6).map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                    <Link href={`/problems/${x.id}`} className="min-w-0 flex-1 font-medium hover:underline">{x.title}</Link>
                    {x.emerging ? <Badge tone="warn">Emerging</Badge> : null}
                    <span className="text-xs text-muted tabular-nums">{x.frequency} records · {x.distinct_customers} customers{x.distinct_interviews ? ` · ${x.distinct_interviews} interviews` : ""}</span>
                    <Badge tone={sev(x) >= 60 ? "bad" : sev(x) >= 40 ? "warn" : "neutral"}>Severity {sev(x)}</Badge>
                    <Strength value={x.evidence_strength} compact />
                    <StatusBadge status={x.status} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Run analysis to discover recurring problems.</p>}
          </Card>

          <Card title="Is dissatisfaction rising?" className="lg:col-span-2">
            {monthly.length ? <VolumeTrend data={monthly} /> : <p className="text-sm text-muted">No dated, analysed records yet.</p>}
            <p className="mt-2 text-xs text-faint">Bars show volume so a rise in complaints can be read against how many records were collected that month.</p>
          </Card>

          <Card title="Emerging trends">
            {emerging.length ? (
              <ul className="space-y-3">{emerging.map((x) => { const t = JSON.parse(x.trend_json); return (
                <li key={x.id}><Link href={`/problems/${x.id}`} className="text-sm font-medium hover:underline">{x.title}</Link>
                  <div className="text-xs text-muted">Last 30 days: {t.recent} of {t.recentTotal} records · previous 30 days: {t.prior} of {t.priorTotal}</div></li>); })}
              </ul>
            ) : <p className="text-sm text-muted">No problem shows a rising share of feedback in the last 30 days.</p>}
          </Card>

          <Card title="Sentiment by product" className="lg:col-span-2">
            {groups.size ? <SentimentByGroup data={[...groups.values()]} /> : <p className="text-sm text-muted">Run analysis to compare products.</p>}
          </Card>

          <Card title="Recent research activity">
            <ul className="space-y-2">{activity.map((a, i) => <li key={i} className="text-xs"><span className="font-medium text-ink">{a.action}</span> <span className="text-muted">{a.detail}</span><div className="text-faint">{fmtDate(a.created_at)}</div></li>)}</ul>
          </Card>

          {brandTable.length > 0 && (
            <Card title="Brand comparison" className="lg:col-span-3" pad={false}>
              <div className="overflow-x-auto"><table className="w-full min-w-[520px]">
                <thead><tr className="border-b border-line"><th className="th">Brand</th><th className="th">Feedback records</th><th className="th">Negative</th><th className="th">Problem clusters with evidence</th></tr></thead>
                <tbody>{brandTable.map((b) => <tr key={b.brand} className="border-b border-line last:border-0"><td className="td font-medium">{b.brand}</td><td className="td tabular-nums">{b.records}</td><td className="td"><Pct n={b.negative} of={b.records} /></td><td className="td tabular-nums">{b.problems}</td></tr>)}</tbody>
              </table></div>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
