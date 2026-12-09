/** One piece of customer text collected from an external platform. */
export type CollectedItem = {
  externalId: string; // platform-prefixed, e.g. reddit:t1_abc — used to skip items already collected
  text: string;
  date: string | null; // ISO date
  author: string | null; // pseudonymised on import, never shown
  url: string | null; // link back to the original
  rating: number | null;
};

export type FetchResult = { items: CollectedItem[]; notes: string[] };

/** Strip anything secret-looking from error messages before they are stored or shown. */
export function safeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg
    .replace(/([?&](key|access_token|token|client_secret)=)[^&\s"']+/gi, "$1***")
    .replace(/(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 ***")
    .slice(0, 500);
}

export async function getJson(url: string, init: RequestInit = {}, label = "request"): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000), cache: "no-store" });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* keep raw text */ }
  if (!res.ok && res.status !== 403 && res.status !== 404) {
    const reason = typeof body === "object" && body ? JSON.stringify(body).slice(0, 200) : String(text).slice(0, 200);
    throw new Error(`${label} failed with HTTP ${res.status}: ${reason}`);
  }
  return { status: res.status, body };
}

export const isoDate = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return isNaN(+d) ? null : d.toISOString().slice(0, 10);
};
