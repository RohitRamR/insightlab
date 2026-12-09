import "server-only";
import { all } from "./db";
import { TOPICS, type TopicKey } from "./analysis/lexicon";

type Row = { id: string; text: string; product: string | null; statements_json: string };

/** Contradiction intelligence: the same aspect of the same product praised by some customers and criticised by others. */
export function contradictions(projectId: string) {
  const rows = all<Row & { product_id: string | null }>(
    `SELECT f.id, f.original_text AS text, p.name AS product, f.product_id, a.statements_json FROM feedback_records f
     JOIN feedback_analyses a ON a.feedback_id = f.id LEFT JOIN products p ON p.id = f.product_id
     WHERE f.project_id = ? AND f.competitor_product_id IS NULL AND f.is_irrelevant = 0`, projectId);
  const ir = all<Row & { product_id: string | null }>(
    `SELECT r.id, r.response AS text, p.name AS product, i.product_id, a.statements_json FROM interview_responses r
     JOIN interviews i ON i.id = r.interview_id JOIN feedback_analyses a ON a.interview_response_id = r.id
     LEFT JOIN products p ON p.id = i.product_id WHERE i.project_id = ?`, projectId);
  const map = new Map<string, { product: string | null; topic: TopicKey; pos: { id: string; text: string }[]; neg: { id: string; text: string }[] }>();
  for (const r of [...rows, ...ir]) {
    for (const s of JSON.parse(r.statements_json) as { topic: TopicKey | null; sentiment: string; text: string }[]) {
      if (!s.topic || s.sentiment === "neutral") continue;
      const k = `${r.product_id}|${s.topic}`;
      if (!map.has(k)) map.set(k, { product: r.product, topic: s.topic, pos: [], neg: [] });
      const e = map.get(k)!;
      const list = s.sentiment === "positive" ? e.pos : e.neg;
      if (!list.some((x) => x.id === r.id)) list.push({ id: r.id, text: s.text });
    }
  }
  return [...map.values()]
    .filter((c) => c.pos.length >= 2 && c.neg.length >= 2)
    .map((c) => ({ ...c, label: TOPICS[c.topic], balance: Math.min(c.pos.length, c.neg.length) / Math.max(c.pos.length, c.neg.length) }))
    .sort((a, b) => b.pos.length + b.neg.length - (a.pos.length + a.neg.length));
}

/** Competitor comparison matrix built only from imported evidence; cells without enough evidence say so. */
export const MIN_EVIDENCE = 5;
export function comparisonMatrix(projectId: string, entities: { key: string; label: string; productId?: string; competitorProductId?: string }[]) {
  const dims = [
    { key: "satisfaction", label: "Customer satisfaction" },
    { key: "price", label: "Price perception", topic: "price" },
    { key: "packaging", label: "Packaging complaints", topic: "packaging" },
    { key: "effectiveness", label: "Product effectiveness", topic: "effectiveness" },
    { key: "texture", label: "Texture / sensory", topic: "texture" },
    { key: "side_effects", label: "Side-effect complaints", topic: "side_effects" },
    { key: "needs", label: "Common unmet needs" },
  ];
  const cols = entities.map((e) => {
    const recs = all<{ rating: number | null; sentiment: string; aspects_json: string; needs_json: string }>(
      `SELECT f.rating, a.sentiment, a.aspects_json, a.needs_json FROM feedback_records f JOIN feedback_analyses a ON a.feedback_id = f.id
       WHERE f.project_id = ? AND f.is_irrelevant = 0 AND ${e.competitorProductId ? "f.competitor_product_id = ?" : "f.product_id = ?"}`,
      projectId, (e.competitorProductId ?? e.productId)!);
    const cells: Record<string, { text: string; detail?: string; enough: boolean }> = {};
    const n = recs.length;
    const ratings = recs.filter((r) => r.rating != null).map((r) => r.rating!);
    const posN = recs.filter((r) => r.sentiment === "positive").length;
    cells.satisfaction = n < MIN_EVIDENCE ? { text: "Evidence needed", detail: `${n} records`, enough: false } : {
      text: `${Math.round((100 * posN) / n)}% positive`, detail: `${posN} of ${n} records${ratings.length ? ` · avg rating ${(ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)} (${ratings.length} rated)` : ""}`, enough: true };
    for (const d of dims.filter((d) => d.topic)) {
      const mentions = recs.map((r) => (JSON.parse(r.aspects_json) as { topic: string; sentiment: string }[]).find((a) => a.topic === d.topic)).filter(Boolean) as { sentiment: string }[];
      const neg = mentions.filter((m) => m.sentiment === "negative").length;
      cells[d.key] = mentions.length < 3 ? { text: "Evidence needed", detail: `${mentions.length} mentions`, enough: false }
        : { text: `${neg} of ${mentions.length} mentions negative`, detail: `${Math.round((100 * neg) / mentions.length)}% · ${mentions.length} of ${n} records mention it`, enough: true };
    }
    const needCounts = new Map<string, number>();
    for (const r of recs) for (const x of (JSON.parse(r.needs_json).needs ?? []) as string[]) needCounts.set(x, (needCounts.get(x) ?? 0) + 1);
    const topNeed = [...needCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    cells.needs = !topNeed || topNeed[1] < 2 ? { text: "Evidence needed", enough: false } : { text: topNeed[0], detail: `${topNeed[1]} of ${n} records`, enough: true };
    return { ...e, n, cells };
  });
  return { dims, cols };
}
