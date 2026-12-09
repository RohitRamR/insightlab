import { type CollectedItem, type FetchResult, getJson } from "./types";

/**
 * Reddit via the official OAuth API (application-only "client_credentials" grant).
 * Credentials come from server environment variables only.
 */
export type RedditConfig = { query: string; subreddits?: string[]; maxPosts?: number; includeComments?: boolean; timeRange?: "week" | "month" | "year" | "all" };

export const redditConfigured = () => !!(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET);
const userAgent = () => `server:mosaic-insightlab:v0.1 (by /u/${process.env.REDDIT_USERNAME || "insightlab"})`;

type Thing = { kind: string; data: Record<string, unknown> };
const children = (listing: unknown): Thing[] => ((listing as { data?: { children?: Thing[] } })?.data?.children ?? []);
const gone = (s: unknown) => !s || s === "[deleted]" || s === "[removed]";

export function parseRedditPosts(listing: unknown): (CollectedItem & { postId: string; permalink: string; numComments: number })[] {
  return children(listing).filter((t) => t.kind === "t3").map((t) => {
    const d = t.data;
    const text = [d.title, gone(d.selftext) ? "" : d.selftext].filter(Boolean).join("\n\n").trim();
    const permalink = String(d.permalink ?? "");
    return {
      externalId: `reddit:t3_${d.id}`, text, date: d.created_utc ? new Date(Number(d.created_utc) * 1000).toISOString().slice(0, 10) : null,
      author: gone(d.author) ? null : `reddit:${d.author}`, url: permalink ? `https://www.reddit.com${permalink}` : null, rating: null,
      postId: String(d.id), permalink, numComments: Number(d.num_comments ?? 0),
    };
  }).filter((x) => x.text.length > 0);
}

/** The comments endpoint returns [postListing, commentListing]; only top-level and one level of replies are read. */
export function parseRedditComments(payload: unknown, postPermalink: string): CollectedItem[] {
  const out: CollectedItem[] = [];
  const walk = (things: Thing[], depth: number) => {
    for (const t of things) {
      if (t.kind !== "t1") continue;
      const d = t.data;
      if (!gone(d.body)) out.push({
        externalId: `reddit:t1_${d.id}`, text: String(d.body).trim(), date: d.created_utc ? new Date(Number(d.created_utc) * 1000).toISOString().slice(0, 10) : null,
        author: gone(d.author) ? null : `reddit:${d.author}`, url: postPermalink ? `https://www.reddit.com${postPermalink}${d.id}/` : null, rating: null,
      });
      if (depth < 1 && d.replies && typeof d.replies === "object") walk(children(d.replies), depth + 1);
    }
  };
  if (Array.isArray(payload) && payload[1]) walk(children(payload[1]), 0);
  return out;
}

async function token(): Promise<string> {
  const basic = Buffer.from(`${process.env.REDDIT_CLIENT_ID}:${process.env.REDDIT_CLIENT_SECRET}`).toString("base64");
  const { status, body } = await getJson("https://www.reddit.com/api/v1/access_token", {
    method: "POST", headers: { Authorization: `Basic ${basic}`, "User-Agent": userAgent(), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  }, "Reddit sign-in");
  const t = (body as { access_token?: string })?.access_token;
  if (status !== 200 || !t) throw new Error(`Reddit sign-in failed (HTTP ${status}). Check REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET.`);
  return t;
}

export async function fetchReddit(cfg: RedditConfig): Promise<FetchResult> {
  if (!redditConfigured()) throw new Error("Reddit credentials are not set on the server (REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET).");
  if (!cfg.query?.trim()) throw new Error("Reddit connector needs a search query");
  const t = await token();
  const headers = { Authorization: `bearer ${t}`, "User-Agent": userAgent() };
  const limit = Math.min(Math.max(cfg.maxPosts ?? 25, 1), 100);
  const params = new URLSearchParams({ q: cfg.query, sort: "new", t: cfg.timeRange ?? "year", limit: String(limit), type: "link", raw_json: "1" });
  const subs = (cfg.subreddits ?? []).map((s) => s.replace(/^r\//i, "").trim()).filter(Boolean);
  const urls = subs.length ? subs.map((s) => `https://oauth.reddit.com/r/${encodeURIComponent(s)}/search?${params}&restrict_sr=1`) : [`https://oauth.reddit.com/search?${params}`];
  const items: CollectedItem[] = []; const notes: string[] = [];
  const posts: ReturnType<typeof parseRedditPosts> = [];
  for (const u of urls) {
    const { status, body } = await getJson(u, { headers }, "Reddit search");
    if (status !== 200) { notes.push(`Reddit search returned HTTP ${status}`); continue; }
    posts.push(...parseRedditPosts(body));
  }
  for (const p of posts) {
    items.push(p);
    if (cfg.includeComments !== false && p.numComments > 0) {
      const { status, body } = await getJson(`https://oauth.reddit.com/comments/${p.postId}?limit=100&depth=2&sort=new&raw_json=1`, { headers }, "Reddit comments");
      if (status === 200) items.push(...parseRedditComments(body, p.permalink));
      await new Promise((r) => setTimeout(r, 1100)); // stay well under 60 requests/minute
    }
  }
  notes.push(`${posts.length} posts searched`);
  return { items, notes };
}
