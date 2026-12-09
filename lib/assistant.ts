import "server-only";
import { all, get } from "./db";
import { feedbackWhere, FEEDBACK_FROM, projectProducts } from "./project";
import { parseQuery } from "./nlquery";

export type AssistantAnswer = {
  intent: string;
  summary: string;
  items: { label: string; detail: string; href: string }[];
  insufficient: boolean;
};

/**
 * Evidence-retrieval assistant. It never generates free-form claims: every statement
 * is a count or a list computed from stored records, with a link to the evidence.
 */
export function answer(projectId: string, question: string): AssistantAnswer {
  const q = question.toLowerCase();
  const total = get<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_records WHERE project_id = ? AND is_irrelevant = 0 AND competitor_product_id IS NULL", projectId)!.n;
  const problems = all<{ id: string; title: string; frequency: number; distinct_customers: number; severity: number; status: string; customer_need: string | null; trend_json: string | null }>(
    "SELECT id, title, frequency, distinct_customers, COALESCE(severity_override, severity) AS severity, status, customer_need, trend_json FROM problem_clusters WHERE project_id = ? AND status != 'rejected' AND frequency > 0 ORDER BY frequency DESC", projectId);
  const window = (p: (typeof problems)[number]) => { const t = p.trend_json ? JSON.parse(p.trend_json) : null; return t?.months?.length ? ` · ${t.months[0].month} to ${t.months[t.months.length - 1].month}` : ""; };

  if (/(which|what).*(first|priorit|investigate)/.test(q)) {
    const opps = all<{ id: string; title: string; score: number; status: string }>("SELECT id, title, score, status FROM opportunities WHERE project_id = ? AND status != 'rejected' ORDER BY score DESC LIMIT 3", projectId);
    if (opps.length) return { intent: "Prioritisation", summary: `Ranked by the opportunity score (a transparent heuristic). The top-ranked opportunity is “${opps[0].title}”.`, items: opps.map((o) => ({ label: o.title, detail: `score ${o.score} · ${o.status.replace("_", " ")}`, href: `/opportunities/${o.id}` })), insufficient: false };
    const bySev = [...problems].sort((a, b) => b.severity * Math.log2(1 + b.frequency) - a.severity * Math.log2(1 + a.frequency)).slice(0, 3);
    return { intent: "Prioritisation", summary: bySev.length ? "No opportunities are scored yet. Problems ranked by severity weighted by frequency:" : "There are no analysed problems to prioritise yet.", items: bySev.map((p) => ({ label: p.title, detail: `severity ${p.severity} · ${p.frequency} records`, href: `/problems/${p.id}` })), insufficient: !bySev.length };
  }
  if (/(expect|want|need|wish)/.test(q)) {
    const needs = problems.filter((p) => p.customer_need).slice(0, 5);
    return { intent: "Customer expectations", summary: needs.length ? `Unmet needs implied by recurring problems (out of ${total} customer records):` : "Not enough analysed evidence to describe customer expectations.", items: needs.map((p) => ({ label: p.customer_need!, detail: `${p.frequency} records · from “${p.title}”`, href: `/problems/${p.id}` })), insufficient: needs.length === 0 };
  }
  if (/(evidence|support|proof|based on)/.test(q)) {
    const words = q.replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !["what", "evidence", "supports", "support", "this", "that", "opportunity", "problem", "there"].includes(w));
    const match = problems.find((p) => words.some((w) => p.title.toLowerCase().includes(w)));
    if (match) {
      const ev = all<{ id: string | null; excerpt: string }>("SELECT feedback_id AS id, excerpt FROM evidence_links WHERE cluster_id = ? LIMIT 5", match.id);
      return { intent: "Evidence lookup", summary: `“${match.title}” is supported by ${match.frequency} records from ${match.distinct_customers} distinct customers${window(match)}.`, items: ev.map((e, k) => ({ label: `“${e.excerpt}”`, detail: `record ${k + 1}`, href: e.id ? `/evidence/${e.id}` : `/problems/${match.id}` })), insufficient: match.frequency < 3 };
    }
  }
  if (/(common|top|main|biggest|most|why|dissatisf|problem|complain|unhappy)/.test(q)) {
    const top = problems.slice(0, 3);
    if (!top.length) return { intent: "Top problems", summary: "No recurring problems have been identified yet — import evidence and run analysis.", items: [], insufficient: true };
    const weak = top.some((p) => p.frequency < 3);
    return { intent: "Top problems", summary: `The most frequent problems among ${total} customer records${weak ? " — some are supported by fewer than 3 records, so treat them as early signals" : ""}. These describe what customers report; they do not establish causes.`, items: top.map((p) => ({ label: p.title, detail: `${p.frequency} records · ${p.distinct_customers} customers · severity ${p.severity}${window(p)} · ${p.status === "approved" ? "analyst-approved" : "needs review"}`, href: `/problems/${p.id}` })), insufficient: weak };
  }
  // Fallback: translate into a filtered evidence search.
  const parsed = parseQuery(question, projectProducts(projectId));
  const w = feedbackWhere(projectId, { ...parsed.filters, q: parsed.rest && parsed.rest.split(" ").length <= 3 ? parsed.rest : undefined });
  const rows = all<{ id: string; original_text: string; feedback_date: string | null }>(`SELECT f.id, f.original_text, f.feedback_date ${FEEDBACK_FROM} WHERE ${w.sql} ORDER BY f.feedback_date DESC LIMIT 5`, ...w.params);
  const n = get<{ n: number }>(`SELECT COUNT(*) AS n ${FEEDBACK_FROM} WHERE ${w.sql}`, ...w.params)!.n;
  const href = `/customer-voice?ask=${encodeURIComponent(question)}`;
  return { intent: `Evidence search${parsed.chips.length ? ` (${parsed.chips.join(", ")})` : ""}`, summary: n ? `${n} matching records out of ${total}. Most recent:` : "No records match this question. The dataset does not contain evidence to answer it.", items: rows.map((r) => ({ label: `“${r.original_text.slice(0, 160)}${r.original_text.length > 160 ? "…" : ""}”`, detail: r.feedback_date ?? "undated", href: `/evidence/${r.id}` })).concat(n > 5 ? [{ label: `View all ${n} records`, detail: "", href }] : []), insufficient: n < 3 };
}
