import Papa from "papaparse";
import { type CollectedItem, type FetchResult, isoDate } from "./types";

/**
 * Generic feed: a JSON or CSV URL that Mosaic controls or licenses (e.g. its own website's review-app export,
 * or a data provider with usage rights). An optional bearer token is read from a named server env variable.
 */
export type FeedConfig = {
  url: string; format: "json" | "csv"; itemsPath?: string; tokenEnv?: string;
  fields: { text: string; id?: string; date?: string; rating?: string; author?: string; url?: string };
};

const at = (o: unknown, path?: string): unknown => (!path ? o : path.split(".").reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), o));

export function parseFeed(raw: string, cfg: FeedConfig): CollectedItem[] {
  let rows: Record<string, unknown>[];
  if (cfg.format === "csv") rows = Papa.parse<Record<string, unknown>>(raw, { header: true, skipEmptyLines: true }).data;
  else { const list = at(JSON.parse(raw), cfg.itemsPath); if (!Array.isArray(list)) throw new Error(`No list found at “${cfg.itemsPath || "(root)"}” in the feed`); rows = list as Record<string, unknown>[]; }
  const f = cfg.fields;
  return rows.slice(0, 5000).map((r, i) => {
    const text = String(at(r, f.text) ?? "").trim();
    const id = f.id ? at(r, f.id) : undefined;
    const ratingRaw = f.rating ? Number(at(r, f.rating)) : NaN;
    return {
      externalId: id != null && id !== "" ? `feed:${String(id)}` : `feed:row:${i}:${text.slice(0, 40)}`,
      text, date: f.date ? isoDate(at(r, f.date)) : null, author: f.author ? String(at(r, f.author) ?? "") || null : null,
      url: f.url ? String(at(r, f.url) ?? "") || null : null, rating: isNaN(ratingRaw) ? null : ratingRaw,
    };
  }).filter((x) => x.text.length > 0);
}

export async function fetchFeed(cfg: FeedConfig): Promise<FetchResult> {
  if (!/^https?:\/\//i.test(cfg.url ?? "")) throw new Error("Feed URL must start with http:// or https://");
  if (!cfg.fields?.text) throw new Error("Feed connector needs the name of the review-text field");
  const headers: Record<string, string> = {};
  if (cfg.tokenEnv) {
    const tok = process.env[cfg.tokenEnv];
    if (!tok) throw new Error(`Server environment variable ${cfg.tokenEnv} is not set`);
    headers.Authorization = `Bearer ${tok}`;
  }
  const res = await fetch(cfg.url, { headers, signal: AbortSignal.timeout(30000), cache: "no-store" });
  if (!res.ok) throw new Error(`Feed returned HTTP ${res.status}`);
  const raw = await res.text();
  if (raw.length > 15_000_000) throw new Error("Feed is larger than 15 MB");
  return { items: parseFeed(raw, cfg), notes: [] };
}
