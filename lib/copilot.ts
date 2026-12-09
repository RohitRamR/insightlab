/**
 * Comment copilot: finds customer questions in Mosaic's own comments/reviews, groups them by what is being
 * asked, and drafts a general reply for a human to review. Nothing is posted anywhere.
 *
 * Replies never give a personal verdict ("yes, you can take it") — the person may have shared a health
 * condition in public. They point to the product's label check (OnTrack) or a doctor instead.
 * The medical content lives only in OnTrack's checker; this file holds reply templates and links.
 */
import { all, get } from "@/lib/db";
import { THEMES } from "@/lib/benchmark";

export const CHECKER_BASE = "https://ontrack-rho.vercel.app/check";

/** Products the OnTrack checker covers, matched loosely in the comment text. */
const CHECKER_MATCH: { rx: RegExp; id: string | null; label: string }[] = [
  { rx: /minoxifin|growmax\s*(\+|plus)|finasteride|fina?ster|finax/i, id: null, label: "minoxidil / finasteride products" },
  { rx: /minoxid|minox|growmax|beardmax|minoxi/i, id: "mm-growmax-5", label: "minoxidil 5%" },
  { rx: /ketocon|keto\s*shampoo|dandruff\s*shampoo/i, id: "mm-ketoconazole-shampoo", label: "ketoconazole shampoo" },
];

export type Topic = { key: string; label: string; reply: (link: string | null) => string };
const consult = "Please don't start or change anything based on a comment — a doctor can look at your situation properly.";
export const TOPICS: Topic[] = [
  { key: "q_safe", label: "“Is it safe for me?” (age, pregnancy, conditions)", reply: (l) => `Thanks for asking — whether it suits you depends on your health, so we can't say yes or no here. ${l ? `You can check your answers against the product label in a minute: ${l} . ` : "Please check the label on the pack first. "}${consult}` },
  { key: "q_howto", label: "“How do I use it?” (dose, timing, combining)", reply: (l) => `Good question! The directions on the pack leaflet are the place to start${l ? ` — you can also see them here, with a quick label check: ${l}` : ""}. If you're combining it with other products or medicines, please check with a doctor first.` },
  { key: "q_howlong", label: "“How long until results?”", reply: (l) => l
    ? `Results take time and vary from person to person — for example, the minoxidil label says regrowth can start around 2 months and some people need 4 months or more. Directions and a quick label check: ${l} . If you see no change after that, speak to a doctor.`
    : `Results take time and vary from person to person, so please give it the time the pack suggests and keep using it as directed. If you're unsure whether it's working, a doctor can review it with you.` },
  { key: "q_stop", label: "“What happens if I stop?”", reply: () => `Please don't stop or change a treatment without speaking to your doctor first — they can plan it with you. For some treatments, hair loss returns after stopping.` },
  { key: "q_normal", label: "“Is this normal? Is it working?”", reply: (l) => `Thanks for sharing. Some changes can be expected, but anything that worries you — and any chest pain, dizziness, swelling or a rash — needs a doctor's view.${l ? ` The label's warning signs are listed here: ${l}` : ""}` },
  { key: "q_which", label: "“Which product / stage should I choose?”", reply: () => `It depends on your type and stage of hair loss, so it's best decided with a doctor who can see your scalp. Please avoid choosing a medicine from comments alone.` },
  { key: "other", label: "Other questions", reply: (l) => `Thanks for your question! ${l ? `For this product, you can check the label and directions here: ${l} . ` : ""}For anything about your own health, please ask a doctor or pharmacist.` },
];

export type CopilotItem = { id: string; text: string; url: string | null; product: string | null; topic: string; draft: string; p: number | null };
export type CopilotData = { source: "ml" | "rules"; total: number; aiLabels: boolean; groups: { topic: Topic; count: number; withLink: number; items: CopilotItem[] }[] };

export function copilot(perGroup = 6): CopilotData {
  const run = (() => { try { return get<{ m: string }>("SELECT metrics_json AS m FROM ml_runs ORDER BY id DESC LIMIT 1"); } catch { return undefined; } })();
  const metrics = run ? JSON.parse(run.m) as { results: { label: string; threshold: number }[]; labellers?: Record<string, number> } : null;
  const thr = metrics?.results.find((r) => r.label === "question")?.threshold;
  const qThemes = THEMES.filter((t) => t.kind === "question");
  type Row = { id: string; text: string; url: string | null; p: number | null };
  const rows: Row[] = thr != null
    ? all<Row>(`SELECT f.id, f.original_text AS text, f.source_url AS url, p.question AS p FROM ml_predictions p JOIN feedback_records f ON f.id = p.feedback_id
        WHERE f.competitor_product_id IS NULL AND f.is_sample = 0 AND p.question >= ? AND p.relevant >= ? ORDER BY p.question DESC`,
        thr, metrics?.results.find((r) => r.label === "relevant")?.threshold ?? 0.5)
    : all<Row>(`SELECT f.id, f.original_text AS text, f.source_url AS url, NULL AS p FROM feedback_records f WHERE f.competitor_product_id IS NULL AND f.is_sample = 0`)
        .filter((r) => qThemes.some((t) => t.rx.test(r.text)));

  const byTopic = new Map<string, CopilotItem[]>(TOPICS.map((t) => [t.key, []]));
  for (const r of rows) {
    const topic = qThemes.find((t) => t.rx.test(r.text))?.key ?? "other";
    const m = CHECKER_MATCH.find((c) => c.rx.test(r.text));
    const link = m ? (m.id ? `${CHECKER_BASE}/${m.id}` : CHECKER_BASE) : null;
    const t = TOPICS.find((x) => x.key === topic)!;
    byTopic.get(topic)!.push({ id: r.id, text: r.text, url: r.url, product: m?.label ?? null, topic, draft: t.reply(link), p: r.p });
  }
  return {
    source: thr != null ? "ml" : "rules", total: rows.length, aiLabels: (metrics?.labellers?.claude ?? 0) > 0,
    groups: TOPICS.map((t) => {
      const items = byTopic.get(t.key)!;
      // Show questions that name a product we can link first, then the rest.
      const sorted = [...items.filter((i) => i.product), ...items.filter((i) => !i.product)];
      return { topic: t, count: items.length, withLink: items.filter((i) => i.product).length, items: sorted.slice(0, perGroup) };
    }).filter((g) => g.count),
  };
}
