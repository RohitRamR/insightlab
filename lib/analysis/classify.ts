import { z } from "zod";
import {
  ASSUMPTION, CHURN, CONCEPTS, INTENSIFIERS, NEGATIVE, NEGATORS, POSITIVE, SPAM, TOPICS, type TopicKey,
} from "./lexicon";

export const SentimentEnum = z.enum(["positive", "negative", "neutral", "mixed"]);
export const TopicEnum = z.enum(Object.keys(TOPICS) as [TopicKey, ...TopicKey[]]);

export const StatementSchema = z.object({
  text: z.string(),
  topic: TopicEnum.nullable(),
  concept: z.string().nullable(),
  sentiment: z.enum(["positive", "negative", "neutral"]),
  is_problem: z.boolean(),
  severity: z.number().min(0).max(100),
  matched: z.array(z.string()),
  assumption: z.boolean(),
});
export type Statement = z.infer<typeof StatementSchema>;

export const ClassificationSchema = z.object({
  sentiment: SentimentEnum,
  aspects: z.array(z.object({ topic: TopicEnum, sentiment: z.enum(["positive", "negative", "neutral"]) })),
  statements: z.array(StatementSchema),
  needs: z.array(z.string()),
  expectations: z.array(z.string()),
  is_assumption: z.boolean(),
  severity: z.number().min(0).max(100).nullable(),
  irrelevant: z.boolean(),
  churn_signal: z.boolean(),
});
export type Classification = z.infer<typeof ClassificationSchema>;

const reCache = new Map<string, RegExp>();
function termRe(term: string) {
  let re = reCache.get(term);
  if (!re) {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "['’]?");
    re = /^\w/.test(term) && /\w$/.test(term) ? new RegExp(`\\b${esc}\\b`, "gi") : new RegExp(esc, "gi");
    reCache.set(term, re);
  }
  re.lastIndex = 0;
  return re;
}

type Hit = { term: string; index: number };
function find(text: string, terms: string[]): Hit[] {
  const hits: Hit[] = [];
  for (const t of terms) {
    const re = termRe(t);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) hits.push({ term: t, index: m.index });
  }
  // drop hits fully contained in a longer hit (e.g. "leak" inside "leaking")
  return hits.filter((h) => !hits.some((o) => o !== h && o.term.length > h.term.length && o.index <= h.index && o.index + o.term.length >= h.index + h.term.length));
}

function negated(text: string, index: number) {
  const before = text.slice(Math.max(0, index - 30), index).toLowerCase().split(/\s+/).slice(-4);
  return before.some((w) => NEGATORS.includes(w.replace(/[^a-z']/g, "")));
}

export function normalize(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

export function splitClauses(text: string): string[] {
  return normalize(text)
    .split(/[.!?;\n]+|\s*,?\s*\b(?:but|however|although|though|whereas|except)\b\s*|,\s+|\s+and\s+(?=(?:the|it|its|it's|i|my|price|packaging|smell|delivery|taste|texture|support|customer)\b)/i)
    .map((s) => s?.trim())
    .filter((s): s is string => !!s && s.split(/\s+/).length >= 1);
}

function clauseScore(clause: string, excludeTerms: Set<string>) {
  let score = 0;
  for (const h of find(clause, POSITIVE)) score += negated(clause, h.index) ? -1 : 1;
  for (const h of find(clause, NEGATIVE)) {
    if (excludeTerms.has(h.term)) continue;
    score += negated(clause, h.index) ? 0.5 : -1;
  }
  return score;
}

/** Deterministic heuristic classifier (aspect-based). */
export function classifyHeuristic(text: string, rating: number | null): Classification {
  const lower = text.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);
  const spam = find(lower, SPAM).length > 0;
  const intensity = find(lower, INTENSIFIERS).length;
  const churn = find(lower, CHURN).length > 0;
  const statements: Statement[] = [];
  const expectations: string[] = [];

  for (const clause of splitClauses(text)) {
    const c = clause.toLowerCase();
    if (/\b(wish|would be (?:better|nice|great) if|should (?:be|have|come)|i want|i expect|hope (?:they|it)|please (?:make|add|bring)|if only)\b/i.test(c)) {
      expectations.push(clause);
    }
    const assumption = find(c, ASSUMPTION).length > 0;
    const base = clauseScore(c, new Set());
    const conceptHits: Statement[] = [];
    for (const concept of CONCEPTS) {
      const strong = find(c, concept.strong).filter((h) => !negated(c, h.index));
      const strongNeg = find(c, concept.strong).filter((h) => negated(c, h.index));
      const anchor = find(c, concept.anchor);
      if (!strong.length && !anchor.length && !strongNeg.length) continue;
      const own = new Set(strong.map((h) => h.term));
      const rest = clauseScore(c, own);
      let sentiment: Statement["sentiment"];
      let isProblem = false;
      if (strong.length && rest <= 0) { sentiment = "negative"; isProblem = true; }
      else if (strongNeg.length && !strong.length) sentiment = "positive"; // "not greasy at all"
      else if (anchor.length && base < 0) { sentiment = "negative"; isProblem = true; }
      else if (base > 0) sentiment = "positive";
      else sentiment = "neutral";
      const sev = Math.min(100, concept.severity + intensity * 8 + (rating != null && rating <= 1 ? 10 : rating != null && rating <= 2 ? 5 : 0));
      conceptHits.push({
        text: clause, topic: concept.topic, concept: concept.key, sentiment, is_problem: isProblem,
        severity: isProblem ? sev : 0, matched: [...strong, ...anchor, ...strongNeg].map((h) => h.term), assumption,
      });
    }
    // A clause can mention several concepts of the same topic; keep the most specific problem per topic.
    const byTopic = new Map<string, Statement>();
    for (const s of conceptHits) {
      const prev = byTopic.get(s.topic!);
      const rank = (x: Statement) => (x.is_problem ? 2 : 0) + x.matched.length * 0.01 + (x.sentiment !== "neutral" ? 1 : 0);
      if (!prev || rank(s) > rank(prev)) byTopic.set(s.topic!, s);
    }
    if (byTopic.size) statements.push(...byTopic.values());
    else if (base !== 0) {
      statements.push({ text: clause, topic: null, concept: null, sentiment: base > 0 ? "positive" : "negative", is_problem: false, severity: 0, matched: [], assumption });
    }
  }

  const pos = statements.filter((s) => s.sentiment === "positive").length;
  const neg = statements.filter((s) => s.sentiment === "negative").length;
  let sentiment: Classification["sentiment"] = pos && neg ? "mixed" : pos ? "positive" : neg ? "negative" : "neutral";
  if (sentiment === "neutral" && rating != null) sentiment = rating >= 4 ? "positive" : rating <= 2 ? "negative" : "neutral";

  const aspectMap = new Map<TopicKey, { p: number; n: number }>();
  for (const s of statements) {
    if (!s.topic) continue;
    const a = aspectMap.get(s.topic) ?? { p: 0, n: 0 };
    if (s.sentiment === "positive") a.p++;
    if (s.sentiment === "negative") a.n++;
    aspectMap.set(s.topic, a);
  }
  const aspects = [...aspectMap.entries()].map(([topic, a]) => ({
    topic, sentiment: (a.n > a.p ? "negative" : a.p > a.n ? "positive" : "neutral") as "positive" | "negative" | "neutral",
  }));
  const problems = statements.filter((s) => s.is_problem);
  const needs = [...new Set(problems.map((s) => CONCEPTS.find((c) => c.key === s.concept)?.need).filter(Boolean) as string[])];
  const irrelevant = spam || (words.length < 3 && statements.length === 0 && rating == null);

  return {
    sentiment, aspects, statements, needs, expectations,
    is_assumption: statements.length > 0 && statements.every((s) => s.assumption),
    severity: problems.length ? Math.max(...problems.map((s) => s.severity)) : null,
    irrelevant, churn_signal: churn,
  };
}
