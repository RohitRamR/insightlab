import "server-only";
import { all, audit, get, getSetting, insert, now, run, tx, uid, update } from "../db";
import { classifyHeuristic, type Classification, type Statement } from "./classify";
import { claudeConfigured, classifyWithClaude, CLAUDE_MODEL, PROMPT_VERSION } from "./claude";
import { CONCEPTS, LEXICON_VERSION, SEGMENTS, TOPICS } from "./lexicon";

export type Unit = {
  kind: "feedback" | "interview";
  id: string; // feedback id or interview_response id
  text: string;
  rating: number | null;
  date: string | null;
  source_id: string | null;
  customer_ref: string | null;
  interview_id: string | null;
  is_competitor: boolean;
};

export function aiProvider(): "heuristic" | "claude" {
  const s = getSetting<{ provider: string; consent: boolean }>("ai_provider", { provider: "heuristic", consent: false });
  return s.provider === "claude" && s.consent && claudeConfigured() ? "claude" : "heuristic";
}

function loadUnits(projectId: string): Unit[] {
  const fb = all<{ id: string; original_text: string; rating: number | null; feedback_date: string | null; source_id: string | null; customer_ref: string | null; competitor_product_id: string | null; allow_ai: number | null }>(
    `SELECT f.id, f.original_text, f.rating, f.feedback_date, f.source_id, f.customer_ref, f.competitor_product_id, s.allow_ai_processing AS allow_ai
     FROM feedback_records f LEFT JOIN feedback_sources s ON s.id = f.source_id WHERE f.project_id = ?`, projectId);
  const ir = all<{ id: string; response: string; interview_date: string | null; interview_id: string; reference_code: string }>(
    `SELECT r.id, r.response, i.interview_date, i.id AS interview_id, i.reference_code FROM interview_responses r
     JOIN interviews i ON i.id = r.interview_id WHERE i.project_id = ? AND i.consent_status = 'given' AND trim(r.response) != ''`, projectId);
  return [
    ...fb.map((f) => ({ kind: "feedback" as const, id: f.id, text: f.original_text, rating: f.rating, date: f.feedback_date, source_id: f.source_id, customer_ref: f.customer_ref, interview_id: null, is_competitor: !!f.competitor_product_id })),
    ...ir.map((r) => ({ kind: "interview" as const, id: r.id, text: r.response, rating: null, date: r.interview_date, source_id: "interview", customer_ref: r.reference_code, interview_id: r.interview_id, is_competitor: false })),
  ];
}

export function startAnalysis(projectId: string): string {
  const provider = aiProvider();
  const runId = uid("run");
  insert("analysis_runs", {
    id: runId, project_id: projectId, status: "queued", provider,
    model_version: provider === "claude" ? CLAUDE_MODEL : LEXICON_VERSION,
    prompt_version: provider === "claude" ? PROMPT_VERSION : LEXICON_VERSION, created_at: now(),
  });
  audit("analysis.queued", "project", projectId, runId);
  // Run after the response is sent; the browser polls GET /api/analysis/:id.
  setTimeout(() => { executeRun(runId).catch(() => {}); }, 0);
  return runId;
}

export async function executeRun(runId: string) {
  const r = get<{ project_id: string; provider: string }>("SELECT project_id, provider FROM analysis_runs WHERE id = ?", runId);
  if (!r) return;
  update("analysis_runs", runId, { status: "processing", started_at: now(), error: null });
  try {
    // Drop analyses (and evidence links) of interview answers that are now blank or no longer consented.
    run(`DELETE FROM feedback_analyses WHERE interview_response_id IN (SELECT r.id FROM interview_responses r JOIN interviews i ON i.id = r.interview_id
         WHERE i.project_id = ? AND (i.consent_status != 'given' OR trim(r.response) = ''))`, r.project_id);
    run(`DELETE FROM evidence_links WHERE interview_response_id IN (SELECT r.id FROM interview_responses r JOIN interviews i ON i.id = r.interview_id
         WHERE i.project_id = ? AND (i.consent_status != 'given' OR trim(r.response) = ''))`, r.project_id);
    const units = loadUnits(r.project_id);
    const existing = new Map<string, { corrected: number; json: string }>();
    for (const a of all<{ feedback_id: string | null; interview_response_id: string | null; analyst_corrected: number; statements_json: string; sentiment: string; aspects_json: string; needs_json: string; is_assumption: number; severity: number | null }>(
      "SELECT * FROM feedback_analyses WHERE analyst_corrected = 1")) {
      existing.set((a.feedback_id ?? a.interview_response_id)!, { corrected: 1, json: JSON.stringify(a) });
    }

    let llm = new Map<string, Classification>();
    let note: string | null = null;
    if (r.provider === "claude") {
      // Respect per-source AI-processing permission.
      const allowed = all<{ id: string }>("SELECT f.id FROM feedback_records f LEFT JOIN feedback_sources s ON s.id = f.source_id WHERE f.project_id = ? AND COALESCE(s.allow_ai_processing,1) = 1", r.project_id).map((x) => x.id);
      const allowSet = new Set(allowed);
      const toSend = units.filter((u) => !existing.has(u.id) && (u.kind === "interview" || allowSet.has(u.id)));
      try { llm = await classifyWithClaude(toSend.map((u) => ({ id: u.id, text: u.text, rating: u.rating }))); }
      catch (e) { note = `Claude classification failed, heuristic used instead: ${(e as Error).message}`; }
    }

    const classified = new Map<string, { c: Classification; provider: string }>();
    tx(() => {
      for (const u of units) {
        const prev = existing.get(u.id);
        if (prev) {
          const a = JSON.parse(prev.json);
          classified.set(u.id, { provider: "analyst", c: {
            sentiment: a.sentiment, aspects: JSON.parse(a.aspects_json), statements: JSON.parse(a.statements_json),
            needs: JSON.parse(a.needs_json), expectations: [], is_assumption: !!a.is_assumption, severity: a.severity, irrelevant: false, churn_signal: false,
          } });
          continue;
        }
        const c = llm.get(u.id) ?? classifyHeuristic(u.text, u.rating);
        const provider = llm.has(u.id) ? "claude" : "heuristic";
        classified.set(u.id, { c, provider });
        const col = u.kind === "feedback" ? "feedback_id" : "interview_response_id";
        run(`DELETE FROM feedback_analyses WHERE ${col} = ?`, u.id);
        insert("feedback_analyses", {
          id: uid("fa"), run_id: runId, [col]: u.id, sentiment: c.sentiment, aspects_json: JSON.stringify(c.aspects),
          statements_json: JSON.stringify(c.statements), needs_json: JSON.stringify({ needs: c.needs, expectations: c.expectations, churn: c.churn_signal }),
          is_assumption: c.is_assumption, severity: c.severity, provider, model_version: provider === "claude" ? CLAUDE_MODEL : LEXICON_VERSION, created_at: now(),
        });
        if (u.kind === "feedback" && c.irrelevant) run("UPDATE feedback_records SET is_irrelevant = 1 WHERE id = ?", u.id);
      }
    });

    const relevant = units.filter((u) => {
      if (u.kind !== "feedback") return true;
      return !get<{ x: number }>("SELECT is_irrelevant AS x FROM feedback_records WHERE id = ?", u.id)?.x;
    });
    const stats = tx(() => buildClusters(r.project_id, runId, relevant, classified));
    tx(() => buildPersonas(r.project_id, relevant, classified));
    update("analysis_runs", runId, {
      status: stats.needsReview ? "needs_review" : "completed", finished_at: now(), error: note,
      stats_json: JSON.stringify({ units: units.length, feedback: units.filter((u) => u.kind === "feedback").length, interview_responses: units.filter((u) => u.kind === "interview").length, ...stats }),
    });
    audit("analysis.completed", "project", r.project_id, runId);
  } catch (e) {
    update("analysis_runs", runId, { status: "failed", finished_at: now(), error: (e as Error).stack ?? String(e) });
    audit("analysis.failed", "project", r.project_id, (e as Error).message);
  }
}

const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)));
const STOP = new Set("this that with have from they them their there were been just very really product products using used after before about would could should than then when what which also only much more some like into your will dont didnt doesnt cant isnt".split(" "));
const jaccard = (a: Set<string>, b: Set<string>) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };

type Member = { unit: Unit; st: Statement };

function buildClusters(projectId: string, runId: string, units: Unit[], classified: Map<string, { c: Classification; provider: string }>) {
  const merges = new Map(all<{ from_key: string; to_key: string }>("SELECT from_key, to_key FROM cluster_merges WHERE project_id = ?", projectId).map((m) => [m.from_key, m.to_key]));
  const pinned = new Set(all<{ k: string }>(
    "SELECT COALESCE(e.feedback_id, e.interview_response_id) AS k FROM evidence_links e JOIN problem_clusters c ON c.id = e.cluster_id WHERE c.project_id = ? AND e.pinned = 1", projectId).map((x) => x.k));

  const groups = new Map<string, Member[]>();
  const loose: Member[] = [];
  for (const u of units) {
    if (u.is_competitor || pinned.has(u.id)) continue; // competitor feedback informs comparison, not Mosaic problem clusters
    const cl = classified.get(u.id);
    if (!cl) continue;
    for (const st of cl.c.statements) {
      if (st.is_problem && st.concept) {
        const key = merges.get(st.concept) ?? st.concept;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push({ unit: u, st });
      } else if (st.sentiment === "negative" && !st.concept && st.text.split(/\s+/).length >= 4) loose.push({ unit: u, st });
    }
  }
  // Group remaining negative statements by token overlap so new problem types still surface.
  const looseGroups: { toks: Set<string>; members: Member[] }[] = [];
  for (const m of loose) {
    const t = tokens(m.st.text);
    const g = looseGroups.find((x) => jaccard(x.toks, t) >= 0.25);
    if (g) { g.members.push(m); for (const w of t) g.toks.add(w); } else looseGroups.push({ toks: t, members: [m] });
  }
  for (const g of looseGroups) {
    if (new Set(g.members.map((m) => m.unit.id)).size < 2) continue;
    const freq = new Map<string, number>();
    for (const m of g.members) for (const w of tokens(m.st.text)) freq.set(w, (freq.get(w) ?? 0) + 1);
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
    const key = merges.get(`other:${top.join("-")}`) ?? `other:${top.join("-")}`;
    groups.set(key, [...(groups.get(key) ?? []), ...g.members]);
  }

  const allDates = units.map((u) => u.date).filter(Boolean).sort() as string[];
  const maxDate = allDates.length ? new Date(allDates[allDates.length - 1]) : new Date();
  const d30 = new Date(maxDate.getTime() - 30 * 864e5).toISOString().slice(0, 10);
  const d60 = new Date(maxDate.getTime() - 60 * 864e5).toISOString().slice(0, 10);
  const inRange = (d: string | null, a: string, b: string | null) => !!d && d > a && (!b || d <= b);
  const recentTotal = units.filter((u) => inRange(u.date, d30, null)).length;
  const priorTotal = units.filter((u) => inRange(u.date, d60, d30)).length;
  const monthTotals = new Map<string, number>();
  for (const u of units) if (u.date) monthTotals.set(u.date.slice(0, 7), (monthTotals.get(u.date.slice(0, 7)) ?? 0) + 1);

  const seen = new Set<string>();
  let needsReview = 0;
  for (const [key, members] of groups) {
    const ids = new Set(members.map((m) => m.unit.id));
    if (ids.size < 1) continue;
    const baseKey = key.startsWith("other:") ? null : key;
    const concept = CONCEPTS.find((c) => c.key === baseKey);
    const fbCount = new Set(members.filter((m) => m.unit.kind === "feedback").map((m) => m.unit.id)).size;
    const interviews = new Set(members.filter((m) => m.unit.interview_id).map((m) => m.unit.interview_id));
    const customers = new Set(members.map((m) => m.unit.customer_ref ?? `rec:${m.unit.id}`));
    const sources = new Set(members.map((m) => m.unit.source_id ?? "unknown"));
    const severity = Math.round(members.reduce((s, m) => s + m.st.severity, 0) / members.length) || 30;
    const frequency = fbCount + interviews.size;
    const strength = evidenceStrength(frequency, sources.size, interviews.size, members.filter((m) => m.st.assumption).length / members.length);
    const recent = new Set(members.filter((m) => inRange(m.unit.date, d30, null)).map((m) => m.unit.id)).size;
    const prior = new Set(members.filter((m) => inRange(m.unit.date, d60, d30)).map((m) => m.unit.id)).size;
    const months = new Map<string, number>();
    for (const id of ids) { const u = members.find((m) => m.unit.id === id)!.unit; if (u.date) months.set(u.date.slice(0, 7), (months.get(u.date.slice(0, 7)) ?? 0) + 1); }
    const trend = { months: [...monthTotals.keys()].sort().map((m) => ({ month: m, mentions: months.get(m) ?? 0, total: monthTotals.get(m) ?? 0 })), recent, prior, recentTotal, priorTotal, windowEnd: maxDate.toISOString().slice(0, 10) };
    const emerging = recent >= 3 && recentTotal > 0 && priorTotal >= 5 && (prior === 0 || (recent / recentTotal) > 1.5 * (prior / Math.max(priorTotal, 1)));
    const matchedCounts = new Map<string, number>();
    for (const m of members) for (const t of m.st.matched) matchedCounts.set(t, (matchedCounts.get(t) ?? 0) + 1);
    const matchedText = [...matchedCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, n]) => `“${t}” ×${n}`).join(", ");
    const providers = new Set(members.map((m) => classified.get(m.unit.id)?.provider));
    const explanation = concept
      ? `Grouped because each excerpt describes ${concept.title.toLowerCase()} in a negative context${matchedText ? ` (matched terms: ${matchedText})` : ""}. Classified by ${[...providers].join(" + ")}.`
      : `Grouped by shared wording in negative statements that did not match a known problem type (common terms: ${key.slice(6).replace("-", ", ")}). Review and rename or merge this cluster.`;
    const title = concept?.title ?? `Unclassified complaint: ${key.slice(6).replace("-", " / ")}`;

    const existing = get<{ id: string; manual: number; status: string }>("SELECT id, manual, status FROM problem_clusters WHERE project_id = ? AND key = ?", projectId, key);
    let clusterId: string;
    const fields = {
      run_id: runId, topic: concept?.topic ?? null, customer_need: concept?.need ?? null, frequency, distinct_customers: customers.size,
      distinct_interviews: interviews.size, severity, evidence_strength: strength, trend_json: JSON.stringify(trend), emerging, explanation, updated_at: now(),
    };
    if (existing) {
      clusterId = existing.id;
      update("problem_clusters", clusterId, fields);
      run("DELETE FROM evidence_links WHERE cluster_id = ? AND pinned = 0", clusterId);
    } else {
      clusterId = uid("pc");
      insert("problem_clusters", { id: clusterId, project_id: projectId, key, title, description: concept ? `Customers describe: ${concept.title.toLowerCase()}.` : null, status: "needs_review", created_at: now(), ...fields });
      needsReview++;
    }
    seen.add(clusterId);
    const linked = new Set<string>();
    for (const m of members) {
      if (linked.has(m.unit.id)) continue;
      linked.add(m.unit.id);
      insert("evidence_links", {
        id: uid("el"), cluster_id: clusterId, [m.unit.kind === "feedback" ? "feedback_id" : "interview_response_id"]: m.unit.id,
        excerpt: m.st.text, reason: m.st.matched.length ? `matched: ${m.st.matched.join(", ")}` : "shared wording", created_at: now(),
      });
    }
  }
  // Refresh manual (split) clusters' counts and retire automatic clusters that no longer have evidence.
  for (const c of all<{ id: string; manual: number }>("SELECT id, manual FROM problem_clusters WHERE project_id = ?", projectId)) {
    if (seen.has(c.id)) continue;
    if (c.manual) { refreshClusterCounts(c.id); continue; }
    const hasOpp = get("SELECT id FROM opportunities WHERE cluster_id = ?", c.id);
    if (hasOpp) {
      run("DELETE FROM evidence_links WHERE cluster_id = ? AND pinned = 0", c.id);
      update("problem_clusters", c.id, { frequency: 0, distinct_customers: 0, distinct_interviews: 0, evidence_strength: 0, explanation: "No supporting evidence in the latest analysis run. Review the linked opportunity.", updated_at: now() });
    } else run("DELETE FROM problem_clusters WHERE id = ?", c.id);
  }
  return { clusters: seen.size, needsReview, unclustered_negative: loose.length };
}

export function evidenceStrength(records: number, sources: number, interviews: number, assumptionShare = 0) {
  const volume = Math.min(55, Math.round(18 * Math.log2(1 + records)));
  const diversity = Math.min(20, (sources - 1) * 10);
  const direct = interviews > 0 ? Math.min(25, 10 + interviews * 5) : 0;
  return Math.max(0, Math.min(100, Math.round(volume + diversity + direct - assumptionShare * 20)));
}

export function refreshClusterCounts(clusterId: string) {
  const links = all<{ feedback_id: string | null; interview_response_id: string | null; customer_ref: string | null; interview_id: string | null; source_id: string | null }>(
    `SELECT e.feedback_id, e.interview_response_id, f.customer_ref, ir.interview_id, f.source_id FROM evidence_links e
     LEFT JOIN feedback_records f ON f.id = e.feedback_id LEFT JOIN interview_responses ir ON ir.id = e.interview_response_id WHERE e.cluster_id = ?`, clusterId);
  const fb = new Set(links.filter((l) => l.feedback_id).map((l) => l.feedback_id));
  const iv = new Set(links.filter((l) => l.interview_id).map((l) => l.interview_id));
  const cust = new Set(links.map((l) => l.customer_ref ?? l.interview_id ?? l.feedback_id));
  const src = new Set(links.map((l) => l.source_id ?? (l.interview_id ? "interview" : "unknown")));
  update("problem_clusters", clusterId, { frequency: fb.size + iv.size, distinct_customers: cust.size, distinct_interviews: iv.size, evidence_strength: evidenceStrength(fb.size + iv.size, src.size, iv.size), updated_at: now() });
}

function buildPersonas(projectId: string, units: Unit[], classified: Map<string, { c: Classification; provider: string }>) {
  const own = units.filter((u) => !u.is_competitor);
  const total = own.length;
  const keep = new Set<string>();
  for (const seg of SEGMENTS) {
    const members = own.filter((u) => {
      const c = classified.get(u.id)?.c;
      if (!c) return false;
      return c.statements.some((s) => s.topic && seg.topics.includes(s.topic)) || seg.words.some((w) => u.text.toLowerCase().includes(w));
    });
    if (members.length < 3) continue;
    const praise = new Map<string, number>();
    const pains = new Map<string, number>();
    const needs = new Map<string, number>();
    let churn = 0;
    const quotes: { id: string; kind: string; text: string }[] = [];
    for (const u of members) {
      const c = classified.get(u.id)!.c;
      if (c.churn_signal) churn++;
      for (const s of c.statements) {
        if (!s.topic) continue;
        const label = TOPICS[s.topic];
        if (s.sentiment === "positive") praise.set(label, (praise.get(label) ?? 0) + 1);
        if (s.is_problem && s.concept) {
          const t = CONCEPTS.find((x) => x.key === s.concept)?.title ?? s.concept;
          pains.set(t, (pains.get(t) ?? 0) + 1);
        }
        if (seg.topics.includes(s.topic) && quotes.length < 6 && !quotes.some((q) => q.id === u.id)) quotes.push({ id: u.id, kind: u.kind, text: s.text });
      }
      for (const n of c.needs) needs.set(n, (needs.get(n) ?? 0) + 1);
    }
    const top = (m: Map<string, number>, n = 5) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, count]) => ({ label, count }));
    const barriers = top(new Map([...pains.entries()].filter(([k]) => /expensive|stock|irritation|side|ingredient|quality|delivery|support/i.test(k))));
    const interviews = new Set(members.filter((m) => m.interview_id).map((m) => m.interview_id)).size;
    const data = {
      share: { count: members.length, total }, praise: top(praise), dissatisfaction: top(pains), needs: top(needs), barriers,
      churn_signals: churn, interviews, research_question: seg.question, customer_language: quotes,
      sentiment: ["positive", "negative", "neutral", "mixed"].map((s) => ({ s, n: members.filter((u) => classified.get(u.id)!.c.sentiment === s).length })),
    };
    const existing = get<{ id: string }>("SELECT id FROM personas WHERE project_id = ? AND key = ?", projectId, seg.key);
    const strength = evidenceStrength(members.length, new Set(members.map((m) => m.source_id)).size, interviews);
    let pid: string;
    if (existing) {
      pid = existing.id;
      update("personas", pid, { data_json: JSON.stringify(data), record_count: members.length, evidence_strength: strength, description: seg.description });
      run("DELETE FROM evidence_links WHERE persona_id = ?", pid);
    } else {
      pid = uid("persona");
      insert("personas", { id: pid, project_id: projectId, key: seg.key, title: seg.title, description: seg.description, data_json: JSON.stringify(data), record_count: members.length, evidence_strength: strength, status: "hypothesis", created_at: now() });
    }
    keep.add(pid);
    for (const u of members) insert("evidence_links", { id: uid("el"), persona_id: pid, [u.kind === "feedback" ? "feedback_id" : "interview_response_id"]: u.id, reason: `mentions ${seg.topics.map((t) => TOPICS[t]).join(" / ")}`, created_at: now() });
  }
  for (const p of all<{ id: string }>("SELECT id FROM personas WHERE project_id = ?", projectId)) if (!keep.has(p.id)) run("DELETE FROM personas WHERE id = ?", p.id);
}
