import "server-only";
import { all, audit, get, insert, now, uid } from "./db";
import { CONCEPTS, SOLUTIONS, TOPICS } from "./analysis/lexicon";
import { aiProvider } from "./analysis/engine";
import { recommendWithClaude } from "./analysis/claude";

type Ev = { id: string; excerpt: string; kind: "feedback" | "interview"; rating: number | null; date: string | null; product: string | null };

export function clusterEvidence(clusterId: string, limit = 500): Ev[] {
  return all<Ev>(
    `SELECT COALESCE(e.feedback_id, e.interview_response_id) AS id, e.excerpt,
            CASE WHEN e.feedback_id IS NOT NULL THEN 'feedback' ELSE 'interview' END AS kind,
            f.rating, COALESCE(f.feedback_date, i.interview_date) AS date, p.name AS product
     FROM evidence_links e
     LEFT JOIN feedback_records f ON f.id = e.feedback_id
     LEFT JOIN interview_responses r ON r.id = e.interview_response_id
     LEFT JOIN interviews i ON i.id = r.interview_id
     LEFT JOIN products p ON p.id = COALESCE(f.product_id, i.product_id)
     WHERE e.cluster_id = ? ORDER BY e.feedback_id IS NULL DESC, date DESC LIMIT ?`, clusterId, limit);
}

export async function generateRecommendations(opportunityId: string) {
  const o = get<{ id: string; cluster_id: string; title: string; customer_need: string; category: string; target_segment: string | null; project_id: string }>(
    "SELECT * FROM opportunities WHERE id = ?", opportunityId);
  if (!o) throw new Error("Opportunity not found");
  const c = get<{ key: string; title: string; frequency: number; distinct_interviews: number; distinct_customers: number; severity: number; topic: string | null; analyst_notes: string | null }>(
    "SELECT * FROM problem_clusters WHERE id = ?", o.cluster_id)!;
  const ev = clusterEvidence(o.cluster_id, 40);
  if (!ev.length) throw new Error("This problem has no supporting evidence, so no recommendation can be generated.");
  const evidenceIds = ev.slice(0, 8).map((e) => e.id);
  const competitorMentions = get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM feedback_records f JOIN feedback_analyses a ON a.feedback_id = f.id
     WHERE f.project_id = ? AND f.competitor_product_id IS NOT NULL AND a.statements_json LIKE ?`, o.project_id, `%"concept":"${c.key}"%`)?.n ?? 0;
  const missing: string[] = [];
  if (c.distinct_interviews === 0) missing.push("No direct customer interviews support this problem yet — interview affected customers.");
  if (c.frequency < 10) missing.push(`Only ${c.frequency} supporting records — treat as an early signal.`);
  if (!competitorMentions) missing.push("No competitor feedback mentions this problem — it is unknown whether competitors solve it better.");
  missing.push("Cost, feasibility and margin impact have not been assessed.");

  const provider = aiProvider();
  const created: string[] = [];
  const save = (kind: string, title: string, body: Record<string, unknown>, ids: string[], prov: string) => {
    const id = uid("rec");
    insert("recommendations", { id, opportunity_id: o.id, kind, title, body_json: JSON.stringify(body), evidence_ids_json: JSON.stringify(ids), provider: prov, created_at: now() });
    created.push(id);
  };

  if (provider === "claude") {
    const recs = await recommendWithClaude({
      problem: { title: c.title, frequency: c.frequency, distinct_customers: c.distinct_customers, interviews: c.distinct_interviews, severity: c.severity, analyst_notes: c.analyst_notes },
      opportunity: { title: o.title, category: o.category, need: o.customer_need, segment: o.target_segment },
      evidence: ev.map((e) => ({ id: e.id, type: e.kind, excerpt: e.excerpt, rating: e.rating, date: e.date, product: e.product })),
      competitor_feedback_mentions: competitorMentions,
      known_missing_information: missing,
    });
    const valid = new Set(ev.map((e) => e.id));
    for (const r of recs) {
      const ids = r.evidence_ids.filter((id) => valid.has(id));
      save(r.kind, r.title, { recommendation: r.recommendation, problem: c.title, reasoning: r.reasoning, expected_benefit: r.expected_benefit_hypothesis, risks: r.risks, validation: r.validation_experiment, missing: r.missing_information }, ids.length ? ids : evidenceIds, "claude");
    }
  } else {
    const lib = SOLUTIONS[c.key] ?? fallback(c.topic);
    const concept = CONCEPTS.find((x) => x.key === c.key);
    const reasoning = `${c.frequency} records/interviews (${c.distinct_customers} distinct customers${c.distinct_interviews ? `, ${c.distinct_interviews} interviews` : ""}) describe “${c.title.toLowerCase()}”. Average severity ${c.severity}/100.`;
    lib.ideas.forEach((idea, k) => save("solution", idea, {
      recommendation: idea, problem: c.title, reasoning, expected_benefit: `Hypothesis: addressing this may reduce “${c.title.toLowerCase()}” complaints among affected customers.`,
      risks: lib.risks, validation: lib.experiments[k % lib.experiments.length], missing,
    }, evidenceIds, "heuristic"));
    save("concept", lib.concept, {
      recommendation: lib.concept, problem: c.title, target_segment: o.target_segment ?? "Customers affected by this problem",
      customer_need: concept?.need ?? o.customer_need, reasoning, expected_benefit: "Hypothesis — requires validation before investment.",
      risks: lib.risks, validation: lib.experiments[0], questions: ["Would affected customers switch to or pay for this?", "Does it remove the problem without hurting what customers like today?"], missing,
    }, evidenceIds, "heuristic");
    lib.experiments.forEach((x) => save("experiment", x, { recommendation: x, problem: c.title, reasoning: "Suggested experiment — not completed research.", expected_benefit: "Produces evidence to confirm or reject the hypothesis.", risks: ["Small samples may not represent all customers"], validation: x, missing }, evidenceIds, "heuristic"));
    save("marketing", "Use the customer's own language", {
      recommendation: "Messaging opportunities should reflect how customers actually describe the problem.", problem: c.title,
      customer_language: ev.slice(0, 5).map((e) => e.excerpt), reasoning, expected_benefit: "Hypothesis — clearer messaging may set better expectations.",
      risks: ["Any product claim requires substantiation before use"], validation: "Test message comprehension with affected customers.", missing,
    }, evidenceIds, "heuristic");
  }
  audit("recommendations.generated", "opportunity", o.id, `${created.length} via ${provider}`);
  return created.length;
}

function fallback(topic: string | null) {
  const label = topic && topic in TOPICS ? TOPICS[topic as keyof typeof TOPICS].toLowerCase() : "this problem";
  return {
    category: "Customer experience",
    ideas: [`Interview affected customers to understand ${label} in depth`, `Review ${label} with the product and CX teams`],
    concept: `Targeted improvement addressing ${label}`,
    experiments: ["Interview 5–8 affected customers", "Run a short survey to size the problem"],
    risks: ["The cluster may combine different underlying problems — review its evidence first"],
  };
}
