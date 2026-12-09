import Link from "next/link";
import { currentProject } from "@/lib/project";
import { all } from "@/lib/db";
import { benchmark, productLines, THEMES, themeLabel, type Cell, type Verdict } from "@/lib/benchmark";
import { Badge, Card, Kpi, Note, PageHeader } from "@/components/ui";
import { NoProject } from "@/components/no-project";

export const metadata = { title: "Brand Benchmark" };
export const dynamic = "force-dynamic";

const pct = (c: Cell) => `${(100 * c.rate).toFixed(1)}%`;
const V: Record<Verdict, { tone: "good" | "bad" | "neutral"; text: string }> = {
  lead: { tone: "good", text: "Mosaic leads" }, lag: { tone: "bad", text: "Mosaic behind" }, even: { tone: "neutral", text: "no clear gap" }, thin: { tone: "neutral", text: "too little data" },
};

export default async function Benchmark({ searchParams }: { searchParams: Promise<{ brand?: string }> }) {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Brand Benchmark" /><NoProject /></>;
  const sp = await searchParams;
  const data = benchmark(p.id);
  if (!data.length) return <><PageHeader title="Brand Benchmark" /><Note>Collect reviews for Mosaic products first (Data Connectors).</Note></>;
  const sel = data.find((d) => d.brand.id === sp.brand) ?? data[0];
  // Store-wide App Store ratings (all ratings ever, not just the written reviews collected here).
  const appConns = all<{ cfg: string; entity: string }>(`SELECT c.config_json AS cfg, COALESCE(co.name, b.name) AS entity FROM connectors c
    LEFT JOIN products pr ON pr.id = c.product_id LEFT JOIN brands b ON b.id = pr.brand_id
    LEFT JOIN competitor_products cp ON cp.id = c.competitor_product_id LEFT JOIN competitors co ON co.id = cp.competitor_id
    WHERE c.type = 'appstore' AND c.project_id = ?`, p.id);
  const idToEntity = new Map(appConns.flatMap((c) => (JSON.parse(c.cfg).appIds as string[]).map((id) => [id, c.entity] as const)));
  const storeWide = new Map<string, { avg: number; count: number }>();
  try {
    const res = await fetch(`https://itunes.apple.com/lookup?id=${[...idToEntity.keys()].join(",")}&country=in`, { next: { revalidate: 86400 }, signal: AbortSignal.timeout(8000) });
    for (const r of ((await res.json()).results ?? []) as { trackId: number; averageUserRating?: number; userRatingCount?: number }[])
      if (r.averageUserRating) storeWide.set(idToEntity.get(String(r.trackId)) ?? "", { avg: r.averageUserRating, count: r.userRatingCount ?? 0 });
  } catch { /* offline: show the sample only */ }
  const sw = (name: string) => { const x = storeWide.get(name); return x ? ` · store-wide ${x.avg.toFixed(2)}★ (${x.count.toLocaleString()} ratings)` : ""; };
  const mosaicTotal = data.reduce((s, d) => s + d.total, 0);
  const compTotal = data.reduce((s, d) => s + d.sources.reduce((x, src) => x + src.comps.reduce((y, c) => y + c.n, 0), 0), 0);

  // Leads, lags and market-wide gaps for the selected brand.
  const findings = sel.sources.flatMap((src) => src.rows.flatMap((r) => r.comps.filter((c) => c.verdict === "lead" || c.verdict === "lag").map((c) => ({ src: src.source, r, c }))));
  const leads = findings.filter((f) => f.c.verdict === "lead").sort((a, b) => (b.c.cell.rate - b.r.mosaic.rate) - (a.c.cell.rate - a.r.mosaic.rate));
  const lags = findings.filter((f) => f.c.verdict === "lag").sort((a, b) => (b.r.mosaic.rate - b.c.cell.rate) - (a.r.mosaic.rate - a.c.cell.rate));
  const gaps = sel.sources.flatMap((src) => src.rows.filter((r) => r.comps.length && r.mosaic.n >= 40 && r.mosaic.rate >= 0.02 && r.comps.every((c) => c.cell.n >= 40 && c.cell.rate >= 0.02))
    .map((r) => ({ src: src.source, r, avg: (r.mosaic.rate + r.comps.reduce((s, c) => s + c.cell.rate, 0)) / (r.comps.length + 1) })))
    .sort((a, b) => b.avg - a.avg).slice(0, 6);
  const lines = productLines(sel.brand.name, sel.mosaicRecs);
  const lukewarm = sel.mosaicRecs.filter((r) => r.rating === 3 || r.rating === 4);
  const lukeThemes = THEMES.map((t) => ({ t, n: lukewarm.filter((r) => r.themes.includes(t.key)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 6);
  const neutralQs = sel.mosaicRecs.filter((r) => r.rating == null && r.sentiment !== "negative" && r.sentiment !== "positive");
  const qThemes = THEMES.filter((t) => t.kind === "question").map((t) => ({ t, n: neutralQs.filter((r) => r.themes.includes(t.key)).length })).sort((a, b) => b.n - a.n);

  return (
    <>
      <PageHeader title="Brand Benchmark" subtitle="Mosaic brands against their competitors, theme by theme. Complaint and question themes are tagged with keyword rules that also read Hinglish, and each source is compared with the same source (App Store with App Store, YouTube with YouTube)." />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi label="Mosaic records" value={mosaicTotal.toLocaleString()} />
        <Kpi label="Competitor records" value={compTotal.toLocaleString()} hint="Traya, Bold Care, OZiva, Plix, Gritzo, PediaSure" />
        <Kpi label="Brands compared" value={data.length} hint="each with its own competitors" />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {data.map((d) => <Link key={d.brand.id} href={`/benchmark?brand=${d.brand.id}`} className={d.brand.id === sel.brand.id ? "btn-primary" : "btn-secondary"}>{d.brand.name} ({d.total.toLocaleString()})</Link>)}
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card title={`Where ${sel.brand.name} leads`}>
          {!leads.length ? <p className="text-sm text-muted">No theme where {sel.brand.name} is clearly ahead (statistically) yet.</p> : (
            <ul className="space-y-2 text-sm">{leads.slice(0, 8).map((f, i) => (
              <li key={i}><span className="font-medium">{f.r.theme.label}</span> <span className="text-xs text-faint">({f.src})</span>
                <div className="text-xs text-muted">{pct(f.r.mosaic)} of {sel.brand.name} vs {pct(f.c.cell)} of {f.c.name}</div></li>))}</ul>)}
        </Card>
        <Card title={`Where ${sel.brand.name} is behind`}>
          {!lags.length ? <p className="text-sm text-muted">No theme where a competitor is clearly ahead (statistically) yet.</p> : (
            <ul className="space-y-2 text-sm">{lags.slice(0, 8).map((f, i) => (
              <li key={i}><span className="font-medium">{f.r.theme.label}</span> <span className="text-xs text-faint">({f.src})</span>
                <div className="text-xs text-muted">{pct(f.r.mosaic)} of {sel.brand.name} vs {pct(f.c.cell)} of {f.c.name}</div></li>))}</ul>)}
        </Card>
        <Card title="Gaps nobody solves">
          {!gaps.length ? <p className="text-sm text-muted">Not enough data on both sides yet.</p> : (
            <ul className="space-y-2 text-sm">{gaps.map((g, i) => (
              <li key={i}><span className="font-medium">{g.r.theme.label}</span> <span className="text-xs text-faint">({g.src})</span>
                <div className="text-xs text-muted">Everyone at ≥2%: {sel.brand.name} {pct(g.r.mosaic)}, {g.r.comps.map((c) => `${c.name} ${pct(c.cell)}`).join(", ")}</div>
                <div className="text-xs text-primary">Need: {g.r.theme.need}</div></li>))}</ul>)}
          <p className="mt-3 text-xs text-faint">A shared problem is a product opportunity: solving it would beat every brand on it.</p>
        </Card>
      </div>

      {sel.sources.filter((s) => s.base.n).map((src) => (
        <Card key={src.source} className="mb-6" title={`${src.source}: ${sel.brand.name} vs competitors`}
          actions={<span className="text-xs text-faint">% of records mentioning each theme · lower is better</span>}>
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-line">
              <th className="th">Theme</th>
              <th className="th normal-case">{sel.brand.name}<div className="font-normal text-faint">{src.base.n.toLocaleString()} records{src.base.avgRating != null ? ` · sample ${src.base.avgRating.toFixed(2)}★` : ""}{src.source === "App Store" ? sw(sel.brand.name) : ""}</div></th>
              {src.comps.map((c) => <th key={c.id} className="th normal-case">{c.name}<div className="font-normal text-faint">{c.n.toLocaleString()} records{c.avgRating != null ? ` · sample ${c.avgRating.toFixed(2)}★` : ""}{src.source === "App Store" ? sw(c.name) : ""}</div></th>)}
            </tr></thead>
            <tbody>
              {src.rows.filter((r) => r.mosaic.hits || r.comps.some((c) => c.cell.hits)).map((r) => (
                <tr key={r.theme.key} className="border-b border-line last:border-0">
                  <td className="td">{r.theme.label}{r.theme.kind === "question" && <Badge className="ml-1" tone="blue">question</Badge>}</td>
                  <td className="td tabular-nums">{pct(r.mosaic)} <span className="text-xs text-faint">({r.mosaic.hits})</span></td>
                  {r.comps.map((c) => <td key={c.id} className="td tabular-nums">{pct(c.cell)} <span className="text-xs text-faint">({c.cell.hits})</span>
                    {c.verdict !== "thin" && c.verdict !== "even" && <div><Badge tone={V[c.verdict].tone}>{V[c.verdict].text}</Badge></div>}</td>)}
                </tr>))}
            </tbody>
          </table></div>
          {!src.comps.length && <p className="mt-2 text-xs text-faint">No competitor data from {src.source} yet.</p>}
          {src.source === "App Store" && <div className="mt-3"><Note tone="warn">Apple only shows the 500 most recent and 500 most helpful written reviews, and those lean towards complaints for some apps. Compare the store-wide rating (every star rating ever given) before saying one brand is better rated. Store-wide ratings are close across all these apps.</Note></div>}
        </Card>
      ))}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`${sel.brand.name}: issues by product line`}>
          <table className="w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Product line</th><th className="th">Records</th><th className="th">Top themes</th></tr></thead>
            <tbody>{lines.map((l) => (
              <tr key={l.label} className="border-b border-line last:border-0 align-top">
                <td className="td font-medium">{l.label}</td><td className="td tabular-nums">{l.n}</td>
                <td className="td"><div className="flex flex-wrap gap-1">{l.top.length ? l.top.map((t) => <Badge key={t.key} tone={t.key.startsWith("q_") ? "blue" : "warn"}>{themeLabel(t.key)} · {t.n}</Badge>) : <span className="text-xs text-faint">none tagged</span>}</div></td>
              </tr>))}</tbody></table>
          <p className="mt-2 text-xs text-faint">Lines are matched on the review text, so one record can belong to several lines.</p>
        </Card>
        <Card title="Neutral and lukewarm customers: what stops a 5★">
          <p className="mb-2 text-sm"><span className="font-medium">{lukewarm.length}</span> reviews at 3–4★. Their most common themes:</p>
          <div className="mb-4 flex flex-wrap gap-1">{lukeThemes.length ? lukeThemes.map((x) => <Badge key={x.t.key} tone={x.t.kind === "question" ? "blue" : "warn"}>{x.t.label} · {x.n}</Badge>) : <span className="text-xs text-faint">none tagged</span>}</div>
          <p className="mb-2 text-sm"><span className="font-medium">{neutralQs.length.toLocaleString()}</span> unrated comments that aren&apos;t clearly positive or negative (mostly YouTube questions). What they ask:</p>
          <ul className="space-y-1 text-sm">{qThemes.map((x) => <li key={x.t.key} className="flex justify-between gap-2"><span>{x.t.label}</span><span className="tabular-nums text-muted">{x.n}</span></li>)}</ul>
          <p className="mt-3 text-xs text-faint">These customers aren&apos;t unhappy. They&apos;re unsure, which makes them the easiest to win over.</p>
        </Card>
      </div>

      <div className="mt-6"><Note>Keyword tagging is transparent but approximate. Open the Evidence Library to read the records behind any number before using it in a decision. Rates are only compared when both sides have at least 40 records, and &quot;leads/behind&quot; needs a statistically clear gap (two-proportion test, 95%).</Note></div>
    </>
  );
}
