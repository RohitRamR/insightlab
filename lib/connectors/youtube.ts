import { type CollectedItem, type FetchResult, getJson } from "./types";

/** YouTube Data API v3 (API key from the server environment). Reads public comment threads on matching videos. */
export type YouTubeConfig = { query?: string; videoIds?: string[]; maxVideos?: number; maxCommentsPerVideo?: number; regionCode?: string; terms?: string[]; channelId?: string; order?: "date" | "relevance" | "viewCount" };

const decode = (t: string) => t.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

/** Keep search results whose title names one of the terms; comments under them are then on-topic even if they don't repeat the brand. */
export function filterVideosByTitle<T extends { title: string }>(videos: T[], terms: string[] = []) {
  const t = terms.map((x) => x.trim().toLowerCase()).filter(Boolean);
  return t.length ? videos.filter((v) => t.some((x) => decode(v.title).toLowerCase().includes(x))) : videos;
}

export const youtubeConfigured = () => !!process.env.YOUTUBE_API_KEY;
const API = "https://www.googleapis.com/youtube/v3";

export function parseVideoIds(searchBody: unknown): { id: string; title: string }[] {
  const items = (searchBody as { items?: { id?: { videoId?: string }; snippet?: { title?: string } }[] })?.items ?? [];
  return items.filter((i) => i.id?.videoId).map((i) => ({ id: i.id!.videoId!, title: i.snippet?.title ?? "" }));
}

export function parseCommentThreads(body: unknown, videoId: string): CollectedItem[] {
  type C = { id?: string; snippet?: { topLevelComment?: { id?: string; snippet?: { textDisplay?: string; textOriginal?: string; authorChannelId?: { value?: string }; authorDisplayName?: string; publishedAt?: string } } } };
  const items = (body as { items?: C[] })?.items ?? [];
  return items.map((t) => {
    const c = t.snippet?.topLevelComment; const s = c?.snippet ?? {};
    const text = String(s.textDisplay ?? s.textOriginal ?? "").trim();
    const author = s.authorChannelId?.value ?? s.authorDisplayName ?? null;
    const cid = c?.id ?? t.id ?? "";
    return { externalId: `youtube:${cid}`, text, date: s.publishedAt ? s.publishedAt.slice(0, 10) : null, author: author ? `youtube:${author}` : null, url: `https://www.youtube.com/watch?v=${videoId}&lc=${cid}`, rating: null };
  }).filter((x) => x.text.length > 0);
}

export const parseVideoInput = (v: string) => {
  const s = v.trim();
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : /^[A-Za-z0-9_-]{11}$/.test(s) ? s : null;
};

export async function fetchYouTube(cfg: YouTubeConfig): Promise<FetchResult> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YouTube API key is not set on the server (YOUTUBE_API_KEY).");
  const notes: string[] = [];
  const videos = (cfg.videoIds ?? []).map(parseVideoInput).filter((x): x is string => !!x).map((id) => ({ id, title: "" }));
  if (cfg.query?.trim() || cfg.channelId) {
    // A brand's own channel: its most-viewed videos (comments there are mostly customers). Otherwise: newest matching videos.
    const p = new URLSearchParams({ part: "snippet", type: "video", maxResults: String(Math.min(cfg.maxVideos ?? 10, 50)), order: cfg.order ?? (cfg.channelId ? "viewCount" : "date"), regionCode: cfg.regionCode || "IN", key });
    if (cfg.query?.trim()) p.set("q", cfg.query.trim());
    if (cfg.channelId) p.set("channelId", cfg.channelId);
    const { status, body } = await getJson(`${API}/search?${p}`, {}, "YouTube search");
    if (status !== 200) throw new Error(`YouTube search returned HTTP ${status}: ${JSON.stringify((body as { error?: { errors?: { reason?: string }[] } })?.error?.errors?.[0]?.reason ?? "")}`);
    const found = parseVideoIds(body);
    const kept = cfg.channelId ? found : filterVideosByTitle(found, cfg.terms);
    if (kept.length < found.length) notes.push(`${found.length - kept.length} search results skipped: title doesn't name ${cfg.terms!.join(" / ")}`);
    videos.push(...kept);
  }
  if (!videos.length) throw new Error("YouTube connector needs a search query or video links");
  const items: CollectedItem[] = [];
  const cap = Math.min(Math.max(cfg.maxCommentsPerVideo ?? 100, 1), 1000);
  for (const v of videos) {
    // Page through comments (100 per call, 1 quota unit each) up to the cap.
    let got = 0; let pageToken: string | undefined;
    do {
      const p = new URLSearchParams({ part: "snippet", videoId: v.id, maxResults: String(Math.min(cap - got, 100)), textFormat: "plainText", order: "relevance", key });
      if (pageToken) p.set("pageToken", pageToken);
      const { status, body } = await getJson(`${API}/commentThreads?${p}`, {}, "YouTube comments");
      if (status === 403 || status === 404) {
        const reason = (body as { error?: { errors?: { reason?: string }[] } })?.error?.errors?.[0]?.reason ?? `HTTP ${status}`;
        if (reason === "quotaExceeded") throw new Error("YouTube daily quota exceeded — try again tomorrow.");
        notes.push(`Skipped video ${v.id}: ${reason}`); break;
      }
      const page = parseCommentThreads(body, v.id);
      items.push(...page); got += page.length;
      pageToken = (body as { nextPageToken?: string }).nextPageToken;
    } while (pageToken && got < cap);
  }
  notes.push(`${videos.length} videos read`);
  return { items, notes };
}
