import "server-only";
import { all, audit, get, now, run, update } from "../db";
import { importRows } from "../ingest";
import { startAnalysis } from "../analysis/engine";
import { type FetchResult, safeError } from "./types";
import { fetchReddit, redditConfigured, type RedditConfig } from "./reddit";
import { fetchYouTube, youtubeConfigured, type YouTubeConfig } from "./youtube";
import { fetchFeed, type FeedConfig } from "./feed";
import { fetchAppStore, type AppStoreConfig } from "./appstore";

export const CONNECTOR_TYPES = {
  reddit: { label: "Reddit", terms: "https://www.redditinc.com/policies/data-api-terms", env: ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET", "REDDIT_USERNAME"] },
  youtube: { label: "YouTube comments", terms: "https://developers.google.com/youtube/terms/api-services-terms-of-service", env: ["YOUTUBE_API_KEY"] },
  appstore: { label: "App Store reviews", terms: "https://www.apple.com/legal/internet-services/itunes/", env: [] },
  feed: { label: "Review feed URL", terms: "", env: [] },
} as const;
export type ConnectorType = keyof typeof CONNECTOR_TYPES;

export function credentialsReady(type: string) {
  return type === "reddit" ? redditConfigured() : type === "youtube" ? youtubeConfigured() : true;
}

export type ConnectorRow = {
  id: string; project_id: string; type: ConnectorType; name: string; config_json: string; product_id: string | null; competitor_product_id: string | null;
  source_id: string | null; schedule_hours: number; auto_analyse: number; enabled: number; running: number;
  last_run_at: string | null; last_status: string | null; last_error: string | null; last_stats_json: string | null; created_at: string;
};

function fetchFor(c: ConnectorRow): Promise<FetchResult> {
  const cfg = JSON.parse(c.config_json);
  if (c.type === "reddit") return fetchReddit(cfg as RedditConfig);
  if (c.type === "youtube") return fetchYouTube(cfg as YouTubeConfig);
  if (c.type === "feed") return fetchFeed(cfg as FeedConfig);
  if (c.type === "appstore") return fetchAppStore(cfg as AppStoreConfig);
  throw new Error(`Unknown connector type ${c.type}`);
}

/** Collect new items for one connector, import them through the normal validation pipeline, then optionally analyse. */
export async function runConnector(id: string, trigger: "manual" | "schedule" = "manual") {
  const c = get<ConnectorRow>("SELECT * FROM connectors WHERE id = ?", id);
  if (!c) throw new Error("Connector not found");
  // Claim the lock atomically so a manual click and the scheduler can't run the same connector twice.
  if (run("UPDATE connectors SET running = 1 WHERE id = ? AND running = 0", id).changes === 0) return { skipped: "already running" };
  try {
    if (!c.source_id) throw new Error("Connector has no data source");
    const { items, notes } = await fetchFor(c);
    const cfg = JSON.parse(c.config_json) as { terms?: string[] };
    const r = importRows({
      projectId: c.project_id, productId: c.product_id, competitorProductId: c.competitor_product_id, sourceId: c.source_id,
      evidenceType: "public", fileName: `${CONNECTOR_TYPES[c.type]?.label ?? c.type} sync · ${c.name} · ${now().slice(0, 16).replace("T", " ")}`, isSample: false,
      mapping: { text: "text", date: "date", rating: "rating", customer: "author", url: "url", externalId: "externalId" },
      // YouTube applies the terms to video titles instead (comments rarely repeat the brand name).
      relevanceTerms: c.type === "youtube" ? [] : cfg.terms ?? [],
      rows: items.map((i) => ({ ...i, rating: i.rating ?? "" })),
    });
    const stats = { fetched: items.length, new: r.imported, already_collected: r.duplicates, off_topic: r.off_topic, non_english: r.non_english, invalid: r.invalid, notes };
    update("connectors", id, { running: false, last_run_at: now(), last_status: "ok", last_error: null, last_stats_json: JSON.stringify(stats) });
    audit("connector.synced", "connector", id, `${trigger}: ${r.imported} new of ${items.length} fetched`);
    if (c.auto_analyse && r.imported - r.off_topic - r.non_english > 0) {
      const busy = get("SELECT id FROM analysis_runs WHERE project_id = ? AND status IN ('queued','processing')", c.project_id);
      if (!busy) startAnalysis(c.project_id);
    }
    return stats;
  } catch (e) {
    const msg = safeError(e);
    update("connectors", id, { running: false, last_run_at: now(), last_status: "error", last_error: msg });
    audit("connector.failed", "connector", id, msg);
    return { error: msg };
  }
}

/** Connectors whose schedule is due. */
export function dueConnectors() {
  return all<ConnectorRow>(
    `SELECT * FROM connectors WHERE enabled = 1 AND running = 0 AND schedule_hours > 0
     AND (last_run_at IS NULL OR datetime(last_run_at, '+' || schedule_hours || ' hours') <= datetime('now'))`);
}

type G = typeof globalThis & { __insightlabScheduler?: NodeJS.Timeout };

/** In-process scheduler (local mode). Runs only while the server is running; a single timer survives dev reloads. */
export function ensureScheduler() {
  const g = globalThis as G;
  if (g.__insightlabScheduler) return;
  const tick = async () => {
    for (const c of dueConnectors()) {
      if (!credentialsReady(c.type)) continue;
      await runConnector(c.id, "schedule");
    }
  };
  g.__insightlabScheduler = setInterval(() => { tick().catch(() => {}); }, 10 * 60 * 1000);
  g.__insightlabScheduler.unref?.();
  setTimeout(() => { tick().catch(() => {}); }, 15_000).unref?.();
}
