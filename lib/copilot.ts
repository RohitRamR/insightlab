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

/** Products the OnTrack checker covers (all scalp/hair products), matched loosely in the comment text. Beard use is not covered: the minoxidil label is scalp-only. */
type Match = { link: string; kind: "minoxidil" | "finasteride" | "shampoo"; label: string };
const CHECKER_MATCH: { rx: RegExp; m: Match | null }[] = [
  { rx: /beard/i, m: null }, // beard products: no checker page
  { rx: /minoxifin|growmax\s*(\+|plus)|finasteride|fina?ster|finax/i, m: { link: CHECKER_BASE, kind: "finasteride", label: "finasteride products" } },
  { rx: /minoxid|minox|growmax/i, m: { link: `${CHECKER_BASE}/mm-growmax-5`, kind: "minoxidil", label: "minoxidil 5%" } },
  { rx: /ketocon|keto\s*shampoo|dandruff\s*shampoo/i, m: { link: `${CHECKER_BASE}/mm-ketoconazole-shampoo`, kind: "shampoo", label: "ketoconazole shampoo" } },
];
const match = (text: string): Match | null => CHECKER_MATCH.find((c) => c.rx.test(text))?.m ?? null;

export type Topic = { key: string; label: string; reply: (m: Match | null) => string };
const consult = "Please don't start or change anything based on a comment — a doctor can look at your situation properly.";
/** Hair-specific wording is used only when the comment names a hair product the checker covers; otherwise replies stay generic
 *  (Mosaic's comments also cover kids' nutrition, women's wellness and more). */
export const TOPICS: Topic[] = [
  { key: "q_safe", label: "“Is it safe for me?” (age, pregnancy, conditions)", reply: (m) => `Thanks for asking — whether it suits you depends on your health, so we can't say yes or no here. ${m ? `You can check your answers against the product label in a minute: ${m.link} . ` : "Please read the label on the pack first. "}${consult}` },
  { key: "q_howto", label: "“How do I use it?” (dose, timing, combining)", reply: (m) => `Good question! The directions on the pack are the place to start${m ? ` — you can also see them here, with a quick label check: ${m.link}` : ""}. If you're combining it with other products or medicines, please check with a doctor first.` },
  { key: "q_howlong", label: "“How long until results?”", reply: (m) => m?.kind === "minoxidil"
    ? `Results take time and vary from person to person — the minoxidil label says regrowth can start around 2 months and some people need 4 months or more. Directions and a quick label check: ${m.link} . If you see no change after that, speak to a doctor.`
    : `Results take time and vary from person to person, so please use it as the pack directs.${m ? ` Directions and a quick label check: ${m.link} .` : ""} If you're unsure whether it's working, a doctor can review it with you.` },
  { key: "q_stop", label: "“What happens if I stop?”", reply: (m) => m?.kind === "minoxidil"
    ? `Please talk to your doctor before stopping or changing a treatment. The minoxidil label says hair loss returns when you stop using it. More here: ${m.link}`
    : `Please talk to your doctor before stopping or changing a treatment — they can plan it with you.` },
  { key: "q_normal", label: "“Is this normal? Is it working?”", reply: (m) => `Thanks for sharing. Anything that worries you needs a doctor's view${m ? ` — the label's warning signs are listed here: ${m.link}` : ""}. If you have a reaction, stop and contact a doctor.` },
  { key: "q_which", label: "“Which product / stage should I choose?”", reply: (m) => m
    ? `It depends on your type and stage of hair loss, so it's best decided with a doctor who can see your scalp. Please avoid choosing a medicine from comments alone.`
    : `The right choice depends on your needs and health, so it's best to ask a doctor or our team directly rather than choosing from comments.` },
  { key: "other", label: "Other questions", reply: (m) => `Thanks for your question! ${m ? `For this product, you can check the label and directions here: ${m.link} . ` : ""}For anything about your own health, please ask a doctor or pharmacist.` },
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
    const m = match(r.text);
    const t = TOPICS.find((x) => x.key === topic)!;
    byTopic.get(topic)!.push({ id: r.id, text: r.text, url: r.url, product: m?.label ?? null, topic, draft: t.reply(m), p: r.p });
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
