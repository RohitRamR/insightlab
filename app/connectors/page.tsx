import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { CONNECTOR_TYPES, credentialsReady, type ConnectorRow } from "@/lib/connectors";
import { deleteConnector, toggleConnector } from "@/lib/actions";
import { Badge, Card, Empty, fmtDate, Note, PageHeader, StatusBadge } from "@/components/ui";
import { NoProject } from "@/components/no-project";
import { ConnectorForm } from "@/components/connector-form";
import { SyncButton } from "@/components/sync-button";

export const metadata = { title: "Data Connectors" };

export default async function Connectors() {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Data Connectors" /><NoProject /></>;
  const connectors = all<ConnectorRow & { source_name: string | null; permission: string | null; records: number; target: string | null }>(
    `SELECT c.*, s.source_name, s.permission_status AS permission,
       (SELECT COUNT(*) FROM feedback_records f WHERE f.source_id = c.source_id) AS records,
       COALESCE((SELECT b.name || ' — ' || pr.name FROM products pr JOIN brands b ON b.id = pr.brand_id WHERE pr.id = c.product_id),
                (SELECT co.name || ' — ' || cp.name FROM competitor_products cp JOIN competitors co ON co.id = cp.competitor_id WHERE cp.id = c.competitor_product_id)) AS target
     FROM connectors c LEFT JOIN feedback_sources s ON s.id = c.source_id WHERE c.project_id = ? ORDER BY c.created_at`, p.id);
  const products = all<{ id: string; name: string; brand: string }>("SELECT pr.id, pr.name, b.name AS brand FROM project_products pp JOIN products pr ON pr.id = pp.product_id JOIN brands b ON b.id = pr.brand_id WHERE pp.project_id = ?", p.id);
  const comps = all<{ id: string; name: string; competitor: string }>("SELECT cp.id, cp.name, c.name AS competitor FROM competitor_products cp JOIN competitors c ON c.id = cp.competitor_id");
  const targets = [...products.map((x) => ({ value: x.id, label: `${x.brand} — ${x.name}` })), ...comps.map((x) => ({ value: `cp:${x.id}`, label: `Competitor: ${x.competitor} — ${x.name}` }))];
  const ready = { reddit: credentialsReady("reddit"), youtube: credentialsReady("youtube"), appstore: true, feed: true };

  return (
    <>
      <PageHeader title="Data connectors" subtitle="Collect customer reviews and discussions automatically from the internet, on a schedule. New records go through the same validation, duplicate check and analysis as imports." />
      <div className="mb-6 space-y-2">
        <Note>Only official APIs, Apple’s public App Store review feed, and feeds Mosaic owns or licenses are used. App Store reviews need no key. Google Play reviews need Mosaic’s Play Console access (its robots.txt blocks automated review fetching). Amazon, Flipkart and Nykaa are not collected: they offer no public review API and their terms prohibit scraping. For your own website’s reviews, point a feed connector at your review app’s export.</Note>
        <Note tone="warn">Automatic collection runs while InsightLab is running on this machine (checked every 10 minutes). Each connector’s source starts as “unverified” — confirm the platform’s terms allow this research use in <Link href="/settings#sources" className="underline">Settings → Data sources</Link>.</Note>
      </div>

      <div className="space-y-6">
        {connectors.length ? connectors.map((c) => {
          const st = c.last_stats_json ? JSON.parse(c.last_stats_json) as Record<string, unknown> : null;
          const okCreds = credentialsReady(c.type);
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{c.name}</span><Badge tone="blue">{CONNECTOR_TYPES[c.type]?.label ?? c.type}</Badge>
                    {!c.enabled && <Badge>paused</Badge>}{c.permission && <StatusBadge status={c.permission} />}
                    {!okCreds && <Badge tone="warn">credentials missing</Badge>}
                    {c.type !== "feed" && !c.last_run_at && <Badge tone="warn">not yet run live</Badge>}</div>
                  <div className="mt-1 text-xs text-muted">About {c.target ?? "—"} · {c.schedule_hours ? `every ${c.schedule_hours === 168 ? "week" : c.schedule_hours === 24 ? "day" : `${c.schedule_hours} h`}` : "manual only"} · {c.auto_analyse ? "auto-analyse on" : "auto-analyse off"} · {c.records} records collected</div>
                  <div className="mt-1 text-xs text-muted">Last sync: {c.last_run_at ? `${fmtDate(c.last_run_at)} ${c.last_run_at.slice(11, 16)} UTC` : "never"}
                    {st && c.last_status === "ok" && <> — {String(st.fetched)} fetched, {String(st.new)} new, {String(st.already_collected)} already collected, {String(st.off_topic)} off-topic, {String(st.non_english)} non-English (excluded, kept for review)</>}</div>
                  {c.last_status === "error" && <div className="mt-1 text-xs text-bad">Last error: {c.last_error}</div>}
                  {Array.isArray(st?.notes) && (st!.notes as string[]).length > 0 && <div className="mt-1 text-xs text-faint">{(st!.notes as string[]).join(" · ")}</div>}
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <SyncButton id={c.id} disabled={!okCreds} running={!!c.running} />
                  <form action={toggleConnector.bind(null, c.id)}><button className="btn-ghost">{c.enabled ? "Pause" : "Resume"}</button></form>
                  <form action={deleteConnector.bind(null, c.id)}><button className="btn-ghost text-bad">Remove</button></form>
                </div>
              </div>
              {c.source_id && <div className="mt-2 text-xs"><Link className="link" href={`/customer-voice?scope=all&source=${c.source_id}`}>View collected records</Link></div>}
            </Card>
          );
        }) : <Empty title="No connectors yet">Add one below to start collecting reviews automatically.</Empty>}

        <Card title="Add a connector">
          {!targets.length ? <p className="text-sm text-muted">Add products to this project first.</p> : <ConnectorForm projectId={p.id} targets={targets} ready={ready} />}
        </Card>

        <Card title="Setting up credentials (one-time)">
          <div className="space-y-3 text-sm">
            <div><div className="font-medium">Reddit {ready.reddit ? <Badge tone="good">configured</Badge> : <Badge tone="warn">not configured</Badge>}</div>
              <ol className="ml-5 list-decimal text-muted"><li>Signed in to Reddit, open reddit.com/prefs/apps and create an app of type “script”.</li><li>Accept Reddit’s Data API terms and register for API access if Reddit asks.</li><li>Put the client ID, secret and your Reddit username in <code>insightlab/.env.local</code> as <code>REDDIT_CLIENT_ID</code>, <code>REDDIT_CLIENT_SECRET</code>, <code>REDDIT_USERNAME</code>, then restart the app.</li></ol></div>
            <div><div className="font-medium">YouTube {ready.youtube ? <Badge tone="good">configured</Badge> : <Badge tone="warn">not configured</Badge>}</div>
              <ol className="ml-5 list-decimal text-muted"><li>In Google Cloud Console, create a project and enable “YouTube Data API v3”.</li><li>Create an API key (restrict it to that API).</li><li>Add <code>YOUTUBE_API_KEY=…</code> to <code>insightlab/.env.local</code> and restart. Searches use daily quota; keep “videos per sync” modest.</li></ol></div>
            <p className="text-xs text-faint">Keys stay on the server and are never shown in the app, stored in the database, or written to logs.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
