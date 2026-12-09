import "server-only";
import { all } from "./db";

/**
 * Brand benchmark: tags every record (English, Hinglish and Hindi) with complaint and question themes
 * using transparent keyword rules, then compares each Mosaic brand with its competitors on the same source
 * (App Store vs App Store, YouTube vs YouTube) so like is compared with like.
 */

export type Theme = { key: string; label: string; kind: "issue" | "question"; rx: RegExp; need: string };

export const THEMES: Theme[] = [
  { key: "results", kind: "issue", label: "No or slow results", need: "Credible progress and realistic timelines",
    rx: /no (result|difference|improvement|change)|not (work|working|effective|seen)|didn'?t work|doesn'?t work|no effect|zero result|result (nahi|nhi|0|zero)|koi (fayda|farak|frk|result)|kaam nahi|kaam nhi|kuch nahi hua|kuch nhi hua|waste of money|useless|bekaar|bekar|same as before|slow (result|effect)|takes (long|time)/i },
  { key: "side_effects", kind: "issue", label: "Side effects / hair fall got worse", need: "Safety guidance and reassurance about reactions",
    rx: /side ?effect|\bitch(ing|y|es)?\b|\brash(es)?\b|irritat|allerg|headache|chest pain|\bburn(ing|s)?\b|redness|pimples? (came|aa|increase)|acne (came|increase)|loose motion|vomit|gained weight|put (on )?(a lot of )?weight|hair ?fall (increase|badh|jyada|zyada|more)|(badh|bad) gaya|shedding|jhad(na|ne)? (shuru|badh)|more hair ?fall/i },
  { key: "delivery", kind: "issue", label: "Delivery late / not received", need: "Reliable, trackable delivery",
    rx: /deliver(y|ed)? (late|delay|not)|late deliver|delay|not (yet )?(received|delivered)|never (received|arrived)|courier|dispatch|tracking|shipping|still waiting|waiting for (my )?(order|product)|order (nahi|nhi) aaya/i },
  { key: "support", kind: "issue", label: "Support / refund problems", need: "Responsive support and easy refunds",
    rx: /customer (care|support|service)|support (team|system)|no (response|reply)|not responding|refund|cancel(led)? (my )?order|wallet|call(ed)? (them|multiple|many)|complain/i },
  { key: "price", kind: "issue", label: "Too expensive", need: "Better value or clearer pricing",
    rx: /expensive|costly|overpriced|over ?priced|price (is )?(high|too)|pricy|pricey|mehe?nga|mahanga|too much (money|price)|not affordable/i },
  { key: "trust", kind: "issue", label: "Trust: fake, paid promotion, claims", need: "Independent, trustworthy information",
    rx: /\bfake\b|paid (promotion|review)|sponsor|promotion|scam|fraud|cheat|misleading|not trust|don'?t trust|can'?t trust|earns commission|strike/i },
  { key: "app", kind: "issue", label: "App bugs / slow app", need: "A fast, reliable app",
    rx: /app (is |was )?(slow|lag|laggy|crash|not (work|open)|glitch|bug|hang)|laggy|glitch|crash|not able to (login|open|order)|\botp\b|camera (doesn|not)|skin test (not|fail)/i },
  { key: "taste", kind: "issue", label: "Taste / texture / smell", need: "A pleasant format customers keep using",
    rx: /taste|tasty (nahi|nhi)|smell|sticky|greasy|harden|became hard|texture|flavou?r (not|bad)|doesn'?t like (the )?(taste|flavou?r)|nahi pi|nhi pi/i },
  { key: "ingredients", kind: "issue", label: "Sugar / chemicals / ingredients", need: "Transparent ingredients and labels",
    rx: /sugar|chemical|preservative|ingredient|label|harmful|steroid|artificial/i },
  { key: "q_safe", kind: "question", label: "\"Is it safe for me?\" (age, condition)", need: "Personal suitability check before buying",
    rx: /side ?effect\?|is it safe|safe (for|hai|h)|can (i|we|she|he) (use|take|give)|kya (main|mai|me) (use|le|kha|laga)|(use|le|kha|de) (kar )?(sakte|sakti|skte|skti)|\d+ ?(year|yr|saal|sal|month|mahine)s? (old|ki|ka|ke)|pregnan|breast ?feed|after (delivery|baby)|thyroid|pcod|pcos|diabet|sugar patient|\bbp\b|kidney|\bteen(age|ager)?s?\b/i },
  { key: "q_howlong", kind: "question", label: "\"How long until results / for life?\"", need: "Clear week-by-week expectations",
    rx: /how (long|many (days|months))|kitne (din|mahine|month|time)|kab tak|result kab|life ?time|lifelong|forever|hamesha/i },
  { key: "q_stop", kind: "question", label: "\"What happens if I stop?\"", need: "A safe plan for stopping or tapering",
    rx: /if (i|we|you) stop|after stopping|stop (using|karne)|chod (de|du|denge|diya|ne)|chhod|band (kar|karne)/i },
  { key: "q_howto", kind: "question", label: "\"How do I use it?\" (dose, timing, combinations)", need: "Simple, personal usage instructions",
    rx: /how (to|do i|should i) (use|apply|take)|kaise (use|lagaye|lagana|khana|le|de)|kitni (baar|bar)|kitne (baar|bar)|(morning|night|evening) (or|ya|aur) (morning|night|evening|dono)|subah|\bsham\b|raat ko|together|ek ?sath|combine|\bdose\b|how many (spray|drop|gumm|scoop)/i },
  { key: "q_normal", kind: "question", label: "\"Is this normal? Is it working?\"", need: "Progress tracking that says whether you're on track",
    rx: /is (it|this) normal|normal (hai|h|he)\b|good sign|is it working|is this working|kya (ye|yeh|yah) (kaam|work) kar|result mil(ega|egi|ta)|fayda hoga|working or not/i },
  { key: "q_which", kind: "question", label: "\"Which product / stage should I choose?\"", need: "Guided product choice",
    rx: /which (one|product|stage|is best)|kaun ?sa|kon ?sa|konsa|kaunsa|stage \d (ya|or)|switch (to|kar)|best (product|oil|serum|shampoo) (for|kon)/i },
];

export type Rec = { brandKey: string; entity: string; entityId: string; isMosaic: boolean; source: "App Store" | "YouTube" | "Other";
  text: string; rating: number | null; sentiment: string | null; themes: string[] };

/** A complaint theme counts only when the record isn't clearly positive (rating ≥4 or classified positive). */
function tag(text: string, rating: number | null, sentiment: string | null) {
  const positive = (rating != null && rating >= 4) || sentiment === "positive";
  return THEMES.filter((t) => (t.kind === "question" || !positive) && t.rx.test(text)).map((t) => t.key);
}

export function loadRecords(projectId: string): Rec[] {
  const rows = all<{ text: string; rating: number | null; sentiment: string | null; ext: string | null;
    brand_id: string | null; brand: string | null; comp_brand_id: string | null; comp: string | null; comp_id: string | null }>(
    `SELECT f.original_text AS text, f.rating, a.sentiment, f.external_id AS ext,
            b.id AS brand_id, b.name AS brand, c.brand_id AS comp_brand_id, c.name AS comp, c.id AS comp_id
     FROM feedback_records f
     LEFT JOIN feedback_analyses a ON a.feedback_id = f.id
     LEFT JOIN products p ON p.id = f.product_id LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN competitor_products cp ON cp.id = f.competitor_product_id LEFT JOIN competitors c ON c.id = cp.competitor_id
     WHERE f.project_id = ? AND f.is_sample = 0 AND (f.exclusion_reason IS NULL OR f.exclusion_reason = 'non_english')`, projectId);
  return rows.flatMap((r) => {
    const brandKey = r.brand_id ?? r.comp_brand_id;
    if (!brandKey) return [];
    const source = r.ext?.startsWith("appstore:") ? "App Store" : r.ext?.startsWith("youtube:") ? "YouTube" : "Other";
    return [{ brandKey, entity: r.comp ?? r.brand ?? "?", entityId: r.comp_id ?? `brand:${r.brand_id}`, isMosaic: !r.comp_id, source,
      text: r.text, rating: r.rating, sentiment: r.sentiment, themes: tag(r.text, r.rating, r.sentiment) } as Rec];
  });
}

export type Cell = { n: number; hits: number; rate: number };
export type Verdict = "lead" | "lag" | "even" | "thin";

/** Two-proportion z-test. "lead" = Mosaic has the lower rate (fewer complaints or open questions). */
export function verdict(m: Cell, c: Cell): Verdict {
  if (m.n < 40 || c.n < 40 || m.hits + c.hits < 6) return "thin";
  const p = (m.hits + c.hits) / (m.n + c.n);
  const se = Math.sqrt(p * (1 - p) * (1 / m.n + 1 / c.n));
  if (!se) return "even";
  const z = (m.rate - c.rate) / se;
  return z <= -1.96 ? "lead" : z >= 1.96 ? "lag" : "even";
}

const cell = (recs: Rec[], key?: string): Cell => {
  const n = recs.length; const hits = key ? recs.filter((r) => r.themes.includes(key)).length : 0;
  return { n, hits, rate: n ? hits / n : 0 };
};

export function summarise(recs: Rec[]) {
  const rated = recs.filter((r) => r.rating != null);
  return {
    n: recs.length,
    avgRating: rated.length ? rated.reduce((s, r) => s + r.rating!, 0) / rated.length : null,
    low: rated.filter((r) => r.rating! <= 2).length,
    lukewarm: rated.filter((r) => r.rating === 3 || r.rating === 4).length,
    rated: rated.length,
  };
}

export function benchmark(projectId: string) {
  const recs = loadRecords(projectId);
  const brands = all<{ id: string; name: string }>("SELECT id, name FROM brands WHERE archived = 0 ORDER BY name");
  const out = brands.map((b) => {
    const mine = recs.filter((r) => r.brandKey === b.id);
    const entities = [...new Map(mine.map((r) => [r.entityId, { id: r.entityId, name: r.entity, isMosaic: r.isMosaic }])).values()]
      .sort((x, y) => Number(y.isMosaic) - Number(x.isMosaic) || x.name.localeCompare(y.name));
    const sources = (["App Store", "YouTube"] as const).map((source) => {
      const bySrc = mine.filter((r) => r.source === source);
      const base = bySrc.filter((r) => r.isMosaic);
      const comps = entities.filter((e) => !e.isMosaic).map((e) => ({ ...e, recs: bySrc.filter((r) => r.entityId === e.id) })).filter((e) => e.recs.length);
      const rows = THEMES.map((t) => ({
        theme: t,
        mosaic: cell(base, t.key),
        comps: comps.map((c) => { const cc = cell(c.recs, t.key); return { id: c.id, name: c.name, cell: cc, verdict: verdict(cell(base, t.key), cc) }; }),
      }));
      return { source, base: summarise(base), comps: comps.map((c) => ({ id: c.id, name: c.name, ...summarise(c.recs) })), rows };
    });
    return { brand: b, total: mine.filter((r) => r.isMosaic).length, sources, mosaicRecs: mine.filter((r) => r.isMosaic) };
  }).filter((x) => x.total > 0);
  return out;
}

/** Product lines inside each Mosaic brand, matched on the review text (and the YouTube search it came from). */
export const PRODUCT_LINES: Record<string, { label: string; rx: RegExp }[]> = {
  "Man Matters": [
    { label: "Minoxidil / finasteride", rx: /minox|finas|finest/i }, { label: "Hair kit / stage plan", rx: /\bkit\b|stage \d|stage/i },
    { label: "Hair gummies / biotin", rx: /gumm|biotin/i }, { label: "Shampoo / oil / serum", rx: /shampoo|\boil\b|serum/i },
    { label: "Beard", rx: /beard|daadhi|dadhi/i }, { label: "Derma roller", rx: /derma ?roll|darma/i },
  ],
  "Be Bodywise": [
    { label: "Hair gummies / biotin", rx: /gumm|biotin/i }, { label: "Hair roll-on / serum", rx: /roll.?on|serum/i },
    { label: "Underarm / pigmentation", rx: /underarm|pigment/i }, { label: "Body wash / AHA-BHA", rx: /body ?wash|aha|bha/i },
    { label: "PCOS / hormones", rx: /pcos|pcod|hormon|period/i }, { label: "Face / acne / sunscreen", rx: /acne|pimple|sunscreen|face/i },
  ],
  "Little Joys": [
    { label: "Nutrimix powder", rx: /nutrimix|powder|milk/i }, { label: "Gummies / multivitamin", rx: /gumm|multivit|vitamin/i },
    { label: "Height / growth / weight", rx: /height|grow|weight/i }, { label: "Brain / focus", rx: /brain|memory|focus|omega/i },
  ],
};

export function productLines(brandName: string, recs: Rec[]) {
  const lines = [...(PRODUCT_LINES[brandName] ?? []), { label: "App / service / general", rx: /.^/ }];
  return lines.map((l, i) => {
    const these = i === lines.length - 1
      ? recs.filter((r) => !(PRODUCT_LINES[brandName] ?? []).some((x) => x.rx.test(r.text)))
      : recs.filter((r) => l.rx.test(r.text));
    const counts = THEMES.map((t) => ({ key: t.key, n: these.filter((r) => r.themes.includes(t.key)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    return { label: l.label, n: these.length, top: counts.slice(0, 4) };
  }).filter((x) => x.n > 0);
}

export const themeLabel = (k: string) => THEMES.find((t) => t.key === k)?.label ?? k;
