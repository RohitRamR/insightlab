import { CONCEPTS, TOPICS, type TopicKey } from "./analysis/lexicon";
import type { FeedbackFilters } from "./project";

/**
 * Translates a natural-language request ("negative feedback about packaging for X")
 * into explicit evidence filters. It never answers the question itself — the result
 * is always a filtered list of real records, with the interpretation shown to the user.
 */
export function parseQuery(q: string, products: { id: string; name: string }[], today = new Date()): { filters: FeedbackFilters; chips: string[]; rest: string } {
  let s = ` ${q.toLowerCase()} `;
  const filters: FeedbackFilters = {};
  const chips: string[] = [];
  const take = (re: RegExp) => { const m = s.match(re); if (m) s = s.replace(re, " "); return m; };

  if (take(/\b(negative|complaints?|complain(?:ing)?|unhappy|dissatisf\w*|problems?|issues?)\b/)) { filters.sentiment = "negative"; chips.push("Sentiment: negative"); }
  else if (take(/\b(positive|praise|happy|satisf\w*|likes?|love)\b/)) { filters.sentiment = "positive"; chips.push("Sentiment: positive"); }
  else if (take(/\bmixed\b/)) { filters.sentiment = "mixed"; chips.push("Sentiment: mixed"); }

  const topicWords: [TopicKey, string[]][] = (Object.keys(TOPICS) as TopicKey[]).map((t) => [t, [
    t.replace("_", " "), TOPICS[t].toLowerCase(), ...CONCEPTS.filter((c) => c.topic === t).flatMap((c) => c.anchor.filter((a) => a.length > 3)),
  ]]);
  for (const [t, ws] of topicWords) {
    const hit = ws.find((w) => s.includes(` ${w} `) || s.includes(` ${w}s `));
    if (hit) { filters.topic = t; chips.push(`Topic: ${TOPICS[t]}`); s = s.replace(hit, " "); break; }
  }
  for (const p of [...products].sort((a, b) => b.name.length - a.name.length)) {
    if (s.includes(p.name.toLowerCase())) { filters.product = p.id; chips.push(`Product: ${p.name}`); s = s.replace(p.name.toLowerCase(), " "); break; }
  }
  const last = take(/\b(?:last|past)\s+(\d+)\s+(day|week|month)s?\b/);
  if (last) {
    const n = Number(last[1]) * (last[2] === "day" ? 1 : last[2] === "week" ? 7 : 30);
    filters.from = new Date(today.getTime() - n * 864e5).toISOString().slice(0, 10);
    chips.push(`Date: last ${last[1]} ${last[2]}s`);
  }
  if (take(/\b(low|bad|1|one|2|two)[- ]?(star|rating)s?\b/)) { filters.rating = "low"; chips.push("Rating ≤ 2"); }
  else if (take(/\b(high|good|4|5|five)[- ]?(star|rating)s?\b/)) { filters.rating = "high"; chips.push("Rating ≥ 4"); }
  if (take(/\binterviews?\b/)) { filters.type = "direct"; chips.push("Evidence: direct"); }
  if (take(/\bcompetitors?\b/)) { filters.scope = "competitor"; chips.push("Competitor feedback"); }

  const rest = s.replace(/\b(show|me|all|the|about|for|with|of|feedback|reviews?|records?|this|product|that|mention|mentions|mentioning|find|any|in|on|and|from|customers?|what|are|is|say|saying|do|does|which)\b/g, " ").replace(/\s+/g, " ").trim();
  return { filters, chips, rest };
}
