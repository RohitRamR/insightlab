import { type CollectedItem, type FetchResult, getJson } from "./types";

/**
 * Apple App Store customer reviews, read from Apple's public customer-reviews RSS feed
 * (https://itunes.apple.com/{country}/rss/customerreviews/page={n}/id={appId}/sortby=mostrecent/json).
 * No key needed. Apple serves at most 10 pages of 50 recent reviews per app and country.
 * Same request pattern as the open-source facundoolano/app-store-scraper (reviews.js).
 */
export type AppStoreConfig = { appIds: string[]; country?: string; pages?: number; sorts?: ("mostrecent" | "mosthelpful")[] };

export const MOSAIC_APPS = [
  { id: "1629846985", name: "Man Matters" },
  { id: "6446192851", name: "BeBodywise" },
  { id: "1662152873", name: "Little Joys" },
];

/** Accepts a numeric id or an apps.apple.com link (…/id1629846985). */
export function parseAppId(v: string): string | null {
  const s = v.trim();
  const m = s.match(/id(\d{6,12})/) ?? s.match(/^(\d{6,12})$/);
  return m ? m[1] : null;
}

type Entry = {
  id?: { label?: string }; title?: { label?: string }; content?: { label?: string };
  "im:rating"?: { label?: string }; updated?: { label?: string };
};

export function parseAppStoreReviews(body: unknown, appId: string, country: string): CollectedItem[] {
  const raw = (body as { feed?: { entry?: Entry | Entry[] } })?.feed?.entry;
  const entries = !raw ? [] : Array.isArray(raw) ? raw : [raw];
  return entries
    .filter((e) => e["im:rating"] && e.id?.label) // the first entry of some feeds describes the app, not a review
    .map((e) => {
      const title = (e.title?.label ?? "").trim();
      const content = (e.content?.label ?? "").trim();
      // Keep the title: many short reviews put the point there ("Fraud app", "Hair fall reduced").
      const text = title && content && !content.toLowerCase().startsWith(title.toLowerCase()) ? `${title}. ${content}` : content || title;
      const rating = Number(e["im:rating"]?.label);
      return {
        externalId: `appstore:${country}:${e.id!.label}`,
        text,
        date: e.updated?.label ? e.updated.label.slice(0, 10) : null,
        author: null, // reviewer nicknames are not stored
        url: `https://apps.apple.com/${country}/app/id${appId}?see-all=reviews`,
        rating: Number.isFinite(rating) ? rating : null,
      };
    })
    .filter((x) => x.text.length > 0);
}

export async function fetchAppStore(cfg: AppStoreConfig): Promise<FetchResult> {
  const ids = (cfg.appIds ?? []).map(parseAppId).filter((x): x is string => !!x);
  if (!ids.length) throw new Error("App Store connector needs at least one app id or link");
  const country = (cfg.country || "in").toLowerCase().replace(/[^a-z]/g, "").slice(0, 2) || "in";
  const pages = Math.min(Math.max(cfg.pages ?? 10, 1), 10);
  const items: CollectedItem[] = [];
  const notes: string[] = [];
  // Apple serves two different 500-review lists: most recent and most helpful (older, upvoted reviews).
  const sorts = cfg.sorts?.length ? cfg.sorts : (["mostrecent", "mosthelpful"] as const);
  const seen = new Set<string>();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (const id of ids) for (const sort of sorts) {
    let n = 0;
    let emptyInARow = 0;
    for (let page = 1; page <= pages; page++) {
      const url = `https://itunes.apple.com/${country}/rss/customerreviews/page=${page}/id=${id}/sortby=${sort}/json`;
      let got: CollectedItem[] = [];
      // Apple's feed intermittently returns an empty page in the middle of the list: retry, then skip it.
      for (let attempt = 0; attempt < 3 && !got.length; attempt++) {
        if (attempt) await wait(1500 * attempt);
        const { status, body } = await getJson(url, { headers: { Accept: "application/json" } }, "App Store reviews");
        if (status !== 200) { notes.push(`App ${id}: HTTP ${status} on page ${page}`); break; }
        got = parseAppStoreReviews(body, id, country);
      }
      if (!got.length) { if (++emptyInARow >= 2) break; continue; }
      emptyInARow = 0;
      for (const g of got) if (!seen.has(g.externalId)) { seen.add(g.externalId); items.push(g); n++; }
      await wait(400); // be polite
    }
    notes.push(`App ${id} (${country.toUpperCase()}, ${sort}): ${n} new reviews read`);
  }
  return { items, notes };
}
