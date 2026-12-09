import "server-only";
import { all, audit, get, insert, now, uid } from "./db";
import { comparisonMatrix, contradictions } from "./insights";
import { projectProducts } from "./project";
import { clusterEvidence } from "./solutions";
import { aiProvider } from "./analysis/engine";
import { LEXICON_VERSION } from "./analysis/lexicon";
import { weights } from "./scoring";
import { redact } from "./redact";

export const REPORT_TYPES: { key: string; label: string; sections: string[] }[] = [
  { key: "executive", label: "Complete executive report", sections: ["summary", "methodology", "understanding", "problems", "contradictions", "personas", "competitors", "opportunities", "recommendations", "appendix"] },
  { key: "brand", label: "Brand intelligence report", sections: ["summary", "methodology", "products", "problems", "competitors", "opportunities"] },
  { key: "product", label: "Product performance research report", sections: ["summary", "methodology", "products", "problems", "contradictions", "appendix"] },
  { key: "problem", label: "Customer problem report", sections: ["summary", "methodology", "problems", "contradictions", "appendix"] },
  { key: "interview", label: "Customer interview report", sections: ["methodology", "interviews", "problems", "appendix"] },
  { key: "competitor", label: "Competitor analysis report", sections: ["methodology", "competitors"] },
  { key: "persona", label: "Customer persona report", sections: ["methodology", "personas", "contradictions"] },
  { key: "opportunity", label: "Opportunity discovery report", sections: ["summary", "methodology", "opportunities", "recommendations", "appendix"] },
];

export type Snapshot = ReturnType<typeof snapshot>;

function snapshot(projectId: string, type: string, opts: { includeInterviewExcerpts: boolean }) {
  const project = get<{ name: string; research_question: string | null; objective: string | null; date_from: string | null; date_to: string | null }>("SELECT * FROM projects WHERE id = ?", projectId)!;
  const def = REPORT_TYPES.find((r) => r.key === type) ?? REPORT_TYPES[0];
  const lastRun = get<{ provider: string; model_version: string; finished_at: string; status: string }>("SELECT * FROM analysis_runs WHERE project_id = ? AND status IN ('completed','needs_review') ORDER BY created_at DESC LIMIT 1", projectId);

  const totals = get<{ total: number; own: number; comp: number; irrelevant: number; first: string | null; last: string | null; sample: number }>(
    `SELECT COUNT(*) AS total, SUM(competitor_product_id IS NULL) AS own, SUM(competitor_product_id IS NOT NULL) AS comp, SUM(is_irrelevant) AS irrelevant,
     MIN(feedback_date) AS first, MAX(feedback_date) AS last, SUM(is_sample) AS sample FROM feedback_records WHERE project_id = ?`, projectId)!;
  const sources = all<{ name: string; type: string; permission: string; n: number; first: string | null; last: string | null; evidence_type: string }>(
    `SELECT s.source_name AS name, s.source_type AS type, s.permission_status AS permission, COUNT(f.id) AS n, MIN(f.feedback_date) AS first, MAX(f.feedback_date) AS last,
     GROUP_CONCAT(DISTINCT f.evidence_type) AS evidence_type FROM feedback_records f LEFT JOIN feedback_sources s ON s.id = f.source_id
     WHERE f.project_id = ? GROUP BY f.source_id ORDER BY n DESC`, projectId);
  const interviews = all<{ id: string; reference_code: string; interview_date: string | null; method: string | null; relationship: string | null; consent_status: string; product: string | null; answered: number }>(
    `SELECT i.id, i.reference_code, i.interview_date, i.method, i.relationship, i.consent_status, p.name AS product,
     (SELECT COUNT(*) FROM interview_responses r WHERE r.interview_id = i.id AND r.response != '') AS answered
     FROM interviews i LEFT JOIN products p ON p.id = i.product_id WHERE i.project_id = ? ORDER BY i.interview_date`, projectId);
  const consented = interviews.filter((i) => i.consent_status === "given");

  const sentiment = all<{ sentiment: string; n: number }>(
    `SELECT a.sentiment, COUNT(*) AS n FROM feedback_records f JOIN feedback_analyses a ON a.feedback_id = f.id
     WHERE f.project_id = ? AND f.competitor_product_id IS NULL AND f.is_irrelevant = 0 GROUP BY a.sentiment`, projectId);
  const analysed = sentiment.reduce((s, x) => s + x.n, 0);

  const problems = all<{ id: string; title: string; description: string | null; customer_need: string | null; frequency: number; distinct_customers: number; distinct_interviews: number; severity: number; severity_override: number | null; evidence_strength: number; status: string; emerging: number; explanation: string; analyst_notes: string | null; trend_json: string | null }>(
    "SELECT * FROM problem_clusters WHERE project_id = ? AND status != 'rejected' AND frequency > 0 ORDER BY frequency DESC", projectId)
    .map((p) => ({ ...p, severity: p.severity_override ?? p.severity, trend: p.trend_json ? JSON.parse(p.trend_json) : null }));

  const needs = new Map<string, number>();
  for (const r of all<{ needs_json: string }>("SELECT a.needs_json FROM feedback_analyses a JOIN feedback_records f ON f.id = a.feedback_id WHERE f.project_id = ? AND f.competitor_product_id IS NULL", projectId))
    for (const x of (JSON.parse(r.needs_json).needs ?? []) as string[]) needs.set(x, (needs.get(x) ?? 0) + 1);

  const personas = all<{ title: string; description: string; status: string; record_count: number; evidence_strength: number; data_json: string }>(
    "SELECT * FROM personas WHERE project_id = ? AND status != 'rejected' ORDER BY record_count DESC", projectId).map((p) => ({ ...p, data: JSON.parse(p.data_json) }));

  const opportunities = all<{ id: string; title: string; category: string; customer_need: string | null; target_segment: string | null; potential_solution: string | null; f: number; s: number; i: number; m: number; c: number; score: number; status: string; owner: string | null; validation_experiment: string | null; difficulty: string | null; problem: string; cluster_id: string }>(
    "SELECT o.*, c.title AS problem FROM opportunities o JOIN problem_clusters c ON c.id = o.cluster_id WHERE o.project_id = ? AND o.status != 'rejected' ORDER BY o.score DESC", projectId);
  const recs = all<{ title: string; kind: string; status: string; body_json: string; evidence_ids_json: string; opportunity: string; provider: string }>(
    `SELECT r.*, o.title AS opportunity FROM recommendations r JOIN opportunities o ON o.id = r.opportunity_id
     WHERE o.project_id = ? AND r.status != 'rejected' ORDER BY r.status = 'accepted' DESC, r.created_at`, projectId).map((r) => ({ ...r, body: JSON.parse(r.body_json), evidence: JSON.parse(r.evidence_ids_json) as string[] }));

  const products = projectProducts(projectId);
  const productStats = products.map((p) => {
    const rows = all<{ sentiment: string; n: number }>("SELECT a.sentiment, COUNT(*) AS n FROM feedback_records f JOIN feedback_analyses a ON a.feedback_id = f.id WHERE f.product_id = ? AND f.project_id = ? AND f.is_irrelevant = 0 GROUP BY a.sentiment", p.id, projectId);
    const total = rows.reduce((s, r) => s + r.n, 0);
    return { name: p.name, brand: p.brand, total, negative: rows.find((r) => r.sentiment === "negative")?.n ?? 0, positive: rows.find((r) => r.sentiment === "positive")?.n ?? 0, mixed: rows.find((r) => r.sentiment === "mixed")?.n ?? 0 };
  });

  const compProducts = all<{ id: string; name: string; competitor: string; compared_product_id: string | null; price: number | null; price_source: string | null; research_date: string | null }>(
    "SELECT cp.id, cp.name, c.name AS competitor, cp.compared_product_id, cp.price, cp.price_source, cp.research_date FROM competitor_products cp JOIN competitors c ON c.id = cp.competitor_id");
  const matrix = products.length ? comparisonMatrix(projectId, [
    ...products.slice(0, 2).map((p) => ({ key: p.id, label: p.name, productId: p.id })),
    ...compProducts.filter((c) => !c.compared_product_id || products.some((p) => p.id === c.compared_product_id)).slice(0, 3).map((c) => ({ key: c.id, label: `${c.competitor} — ${c.name}`, competitorProductId: c.id })),
  ]) : null;

  const appendix = problems.slice(0, 8).map((p) => ({
    problem: p.title,
    items: clusterEvidence(p.id, 50)
      .filter((e) => e.kind === "feedback" || opts.includeInterviewExcerpts)
      .slice(0, 6)
      .map((e) => {
        const meta = e.kind === "feedback"
          ? get<{ source: string | null; type: string }>("SELECT s.source_name AS source, f.evidence_type AS type FROM feedback_records f LEFT JOIN feedback_sources s ON s.id = f.source_id WHERE f.id = ?", e.id)
          : get<{ source: string; type: string }>("SELECT 'Interview ' || i.reference_code AS source, 'direct' AS type FROM interview_responses r JOIN interviews i ON i.id = r.interview_id WHERE r.id = ?", e.id);
        return { id: e.id, excerpt: redact(e.excerpt), date: e.date, product: e.product, rating: e.rating, source: meta?.source ?? "Unknown source", type: meta?.type ?? "public" };
      }),
  }));

  const interviewMatrix = problems.filter((p) => p.distinct_interviews > 0).map((p) => ({ problem: p.title, interviews: p.distinct_interviews, of: consented.length }));

  const sent = (k: string) => sentiment.find((x) => x.sentiment === k)?.n ?? 0;
  const findings: string[] = [];
  if (analysed) findings.push(`${sent("negative")} of ${analysed} analysed customer records (${Math.round((100 * sent("negative")) / analysed)}%) are negative and ${sent("mixed")} are mixed.`);
  problems.slice(0, 3).forEach((p, i) => findings.push(`Problem #${i + 1}: “${p.title}” — ${p.frequency} supporting records/interviews from ${p.distinct_customers} distinct customers${p.distinct_interviews ? ` (${p.distinct_interviews} of ${consented.length} interviews)` : ""}; severity ${p.severity}/100; ${p.status === "approved" ? "analyst-approved" : "awaiting analyst review"}.`));
  if (opportunities[0]) findings.push(`Highest-priority opportunity: “${opportunities[0].title}” (score ${opportunities[0].score}, status ${opportunities[0].status.replace("_", " ")}).`);

  const limitations = [
    lastRun?.provider === "claude" ? `Classification by ${lastRun.model_version}; AI output is an estimate and was not fully human-verified.` : `Classification by a rule-based heuristic (${LEXICON_VERSION}), not an LLM. It can miss sarcasm, unusual wording and implicit complaints.`,
    "Frequencies describe the collected sample only; they are not market-wide prevalence estimates.",
    "Opportunity scores are a prioritisation heuristic, not revenue predictions.",
    ...(consented.length < 5 ? [`Only ${consented.length} consented customer interview(s) — below the recommended minimum of five.`] : []),
    ...(totals.sample ? ["This project contains SYNTHETIC SAMPLE DATA created for demonstration. These are not research findings."] : []),
    ...(sources.some((s) => s.permission !== "permitted") ? ["Some sources have not been marked as permitted; check usage rights before sharing externally."] : []),
  ];

  const w = weights();
  return {
    meta: { title: `${def.label} — ${project.name}`, type: def.key, typeLabel: def.label, sections: def.sections, project: project.name, research_question: project.research_question, objective: project.objective, generated_at: now(), data_cutoff: totals.last ?? now().slice(0, 10), method: lastRun ? `${lastRun.provider} (${lastRun.model_version})` : "No analysis run yet", contains_sample: !!totals.sample, include_interview_excerpts: opts.includeInterviewExcerpts, weights: w, provider: aiProvider() },
    summary: { findings },
    methodology: { totals, sources, interviews: interviews.map((i) => ({ reference_code: i.reference_code, interview_date: i.interview_date, method: i.method, relationship: i.relationship, consent_status: i.consent_status, product: i.product, answered: i.answered })), consented: consented.length, analysed, limitations, date_range: project.date_from || project.date_to ? `${project.date_from ?? "…"} to ${project.date_to ?? "…"}` : null },
    understanding: { needs: [...needs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, count]) => ({ label, count })), sentiment: { positive: sent("positive"), negative: sent("negative"), neutral: sent("neutral"), mixed: sent("mixed"), analysed } },
    products: productStats,
    problems: problems.map((p) => ({ title: p.title, need: p.customer_need, frequency: p.frequency, customers: p.distinct_customers, interviews: p.distinct_interviews, severity: p.severity, strength: p.evidence_strength, status: p.status, emerging: !!p.emerging, explanation: p.explanation, notes: p.analyst_notes })),
    contradictions: contradictions(projectId).slice(0, 6).map((c) => ({ product: c.product, label: c.label, pos: c.pos.length, neg: c.neg.length, posEx: c.pos.slice(0, 2).map((x) => redact(x.text)), negEx: c.neg.slice(0, 2).map((x) => redact(x.text)) })),
    personas: personas.map((p) => ({ title: p.title, description: p.description, status: p.status, count: p.record_count, total: p.data.share.total, strength: p.evidence_strength, needs: p.data.needs, dissatisfaction: p.data.dissatisfaction, question: p.data.research_question })),
    competitors: { matrix, products: compProducts.map((c) => ({ name: c.name, competitor: c.competitor, price: c.price, price_source: c.price_source, research_date: c.research_date })) },
    interviews: interviewMatrix,
    opportunities,
    recommendations: recs.map((r) => ({ title: r.title, kind: r.kind, status: r.status, opportunity: r.opportunity, provider: r.provider, body: JSON.parse(redact(JSON.stringify(r.body))), evidence: r.evidence.length })),
    appendix,
  };
}

export function buildReport(projectId: string, type: string, opts: { includeInterviewExcerpts: boolean; includeSample?: boolean }) {
  const snap = snapshot(projectId, type, opts);
  const id = uid("rep");
  insert("reports", { id, project_id: projectId, report_type: type, title: snap.meta.title, snapshot_json: JSON.stringify(snap), data_cutoff: snap.meta.data_cutoff, contains_sample: snap.meta.contains_sample, created_at: now() });
  audit("report.generated", "report", id, snap.meta.title);
  return id;
}
