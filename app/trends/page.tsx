import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { TOPICS, type TopicKey } from "@/lib/analysis/lexicon";
import { Badge, Card, Empty, Note, PageHeader, Pct } from "@/components/ui";
import { NoProject } from "@/components/no-project";
import { VolumeTrend } from "@/components/charts";

export const metadata = { title: "Market Trends" };

export default async function Trends() {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Market Trends" /><NoProject /></>;
  const rows = all<{ month: string; scope: string; total: number; negative: number; aspects: string }>(
    `SELECT substr(f.feedback_date,1,7) AS month, CASE WHEN f.competitor_product_id IS NULL THEN 'own' ELSE 'comp' END AS scope, COUNT(*) AS total,
     SUM(a.sentiment = 'negative') AS negative, GROUP_CONCAT(a.aspects_json, '|') AS aspects
     FROM feedback_records f JOIN feedback_analyses a ON a.feedback_id = f.id WHERE f.project_id = ? AND f.is_irrelevant = 0 AND f.feedback_date IS NOT NULL GROUP BY 1, 2 ORDER BY 1`, p.id);
  const own = rows.filter((r) => r.scope === "own").map((r) => ({ month: r.month, total: r.total, negative: r.negative, share: r.total ? Math.round((100 * r.negative) / r.total) : 0 }));
  const comp = rows.filter((r) => r.scope === "comp");
  const months = own.map((r) => r.month);
  const topicByMonth = new Map<string, Map<string, number>>();
  for (const r of rows.filter((x) => x.scope === "own")) {
    const m = new Map<string, number>();
    for (const chunk of (r.aspects ?? "").split("|")) { if (!chunk) continue; for (const a of JSON.parse(chunk) as { topic: string; sentiment: string }[]) if (a.sentiment === "negative") m.set(a.topic, (m.get(a.topic) ?? 0) + 1); }
    topicByMonth.set(r.month, m);
  }
  const topics = [...new Set([...topicByMonth.values()].flatMap((m) => [...m.keys()]))];
  const firstSeen = new Map<string, string>(); for (const mo of months) for (const t of topicByMonth.get(mo)?.keys() ?? []) if (!firstSeen.has(t)) firstSeen.set(t, mo);
  const last = own[own.length - 1], prev = own[own.length - 2];
  const alerts: { tone: "bad" | "warn"; text: string }[] = [];
  if (last && prev && prev.total >= 5 && last.total >= 5 && last.share - prev.share >= 15) alerts.push({ tone: "bad", text: `Negative share rose from ${prev.share}% (${prev.negative} of ${prev.total}) in ${prev.month} to ${last.share}% (${last.negative} of ${last.total}) in ${last.month}.` });
  if (months.length > 1) for (const [t, mo] of firstSeen) if (mo === last?.month) alerts.push({ tone: "warn", text: `New complaint category in ${mo}: ${TOPICS[t as TopicKey] ?? t}.` });
  const emerging = all<{ id: string; title: string; trend_json: string }>("SELECT id, title, trend_json FROM problem_clusters WHERE project_id = ? AND emerging = 1 AND status != 'rejected'", p.id);
  for (const e of emerging) { const t = JSON.parse(e.trend_json); alerts.push({ tone: "warn", text: `Emerging problem “${e.title}”: ${t.recent} of ${t.recentTotal} records in the last 30 days vs ${t.prior} of ${t.priorTotal} in the 30 days before.` }); }

  return (
    <>
      <PageHeader title="Market trends" subtitle="Changes in sentiment and complaints over time. Every count is shown with the total collected in that period — a rise in mentions may simply reflect more feedback collected." />
      <div className="mb-6"><Note>Monitoring is based on imported data only. Real-time alerts need a reliable, permitted data feed and are not enabled in this version.</Note></div>
      {!own.length ? <Empty title="No dated, analysed feedback yet">Import feedback with dates and run analysis.</Empty> : (
        <div className="space-y-6">
          {alerts.length > 0 && <Card title="Signals">{alerts.map((a, k) => <div key={k} className="mb-2 flex gap-2 text-sm"><Badge tone={a.tone}>{a.tone === "bad" ? "Sentiment" : "Change"}</Badge>{a.text}</div>)}</Card>}
          <Card title="Monthly volume and negative share — Mosaic products"><VolumeTrend data={own} /></Card>
          <Card title="Negative mentions by topic per month" pad={false}>
            <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
              <thead><tr className="border-b border-line"><th className="th">Topic</th>{months.map((m) => <th key={m} className="th">{m}</th>)}</tr></thead>
              <tbody>
                <tr className="border-b border-line bg-subtle"><td className="td text-xs font-medium text-muted">Records analysed</td>{own.map((m) => <td key={m.month} className="td text-xs tabular-nums text-muted">{m.total}</td>)}</tr>
                {topics.map((t) => <tr key={t} className="border-b border-line last:border-0"><td className="td">{TOPICS[t as TopicKey] ?? t}</td>{months.map((m, k) => { const n = topicByMonth.get(m)?.get(t) ?? 0; return <td key={m} className="td tabular-nums">{n ? <><span>{n}</span> <span className="text-xs text-faint">/ {own[k].total}</span></> : <span className="text-faint">—</span>}</td>; })}</tr>)}
              </tbody>
            </table></div>
          </Card>
          {comp.length > 0 && (
            <Card title="Competitor feedback over time" pad={false}>
              <table className="w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Month</th><th className="th">Records</th><th className="th">Negative</th></tr></thead>
                <tbody>{comp.map((c) => <tr key={c.month} className="border-b border-line last:border-0"><td className="td">{c.month}</td><td className="td tabular-nums">{c.total}</td><td className="td"><Pct n={c.negative} of={c.total} /></td></tr>)}</tbody></table>
            </Card>
          )}
          <p className="text-xs text-faint">See <Link className="link" href="/problems">Problem Discovery</Link> for per-problem timelines.</p>
        </div>
      )}
    </>
  );
}
