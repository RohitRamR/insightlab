"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, audit, get, insert, now, run, setSetting, tx, uid, update, WORKSPACE_ID } from "./db";
import { importRows, ImportRequest, hashText } from "./ingest";
import { startAnalysis, refreshClusterCounts } from "./analysis/engine";
import { classifyHeuristic } from "./analysis/classify";
import { normalize } from "./analysis/classify";
import { score, suggestInputs, weights as currentWeights } from "./scoring";
import { generateRecommendations } from "./solutions";
import { buildReport } from "./reports";
import { loadSampleData, purgeSampleData } from "./sample";
import { DEFAULT_QUESTIONS, OPPORTUNITY_STATUSES } from "./analysis/lexicon";
import { currentProject } from "./project";
import { answer } from "./assistant";

const s = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };
const n = (f: FormData, k: string) => { const v = s(f, k); return v == null ? null : Number(v); };
const done = (path = "/", target?: string) => { revalidatePath("/", "layout"); if (target) redirect(target); void path; };

/* ---------- projects ---------- */
export async function setCurrentProject(id: string) {
  (await cookies()).set("il_project", id, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}

export async function createProject(f: FormData) {
  const id = uid("proj");
  const name = s(f, "name");
  if (!name) throw new Error("Project name is required");
  tx(() => {
    insert("projects", { id, workspace_id: WORKSPACE_ID, name, research_question: s(f, "research_question"), objective: s(f, "objective"), status: "active", date_from: s(f, "date_from"), date_to: s(f, "date_to"), created_at: now() });
    for (const p of f.getAll("products")) insert("project_products", { project_id: id, product_id: String(p) });
  });
  audit("project.created", "project", id, name);
  await setCurrentProject(id);
  done("/projects", "/dashboard");
}

export async function updateProject(f: FormData) {
  const id = s(f, "id")!;
  tx(() => {
    update("projects", id, { name: s(f, "name") ?? undefined, research_question: s(f, "research_question"), objective: s(f, "objective"), status: s(f, "status") ?? "active", date_from: s(f, "date_from"), date_to: s(f, "date_to") });
    run("DELETE FROM project_products WHERE project_id = ?", id);
    for (const p of f.getAll("products")) insert("project_products", { project_id: id, product_id: String(p) });
  });
  audit("project.updated", "project", id);
  done("/projects");
}

/* ---------- brands & products ---------- */
export async function createBrand(f: FormData) {
  const name = s(f, "name");
  if (!name) throw new Error("Brand name is required");
  const id = uid("brand");
  insert("brands", { id, workspace_id: WORKSPACE_ID, name, description: s(f, "description"), category: s(f, "category"), target_segments: s(f, "target_segments"), created_at: now() });
  audit("brand.created", "brand", id, name);
  done("/brands");
}
export async function updateBrand(f: FormData) {
  const id = s(f, "id")!;
  update("brands", id, { name: s(f, "name") ?? undefined, description: s(f, "description"), category: s(f, "category"), target_segments: s(f, "target_segments") });
  audit("brand.updated", "brand", id);
  done("/brands");
}
export async function createProduct(f: FormData) {
  const name = s(f, "name"); const brand = s(f, "brand_id");
  if (!name || !brand) throw new Error("Product name and brand are required");
  const id = uid("prod");
  insert("products", { id, brand_id: brand, name, category: s(f, "category"), variant: s(f, "variant"), url: s(f, "url"), created_at: now() });
  const project = s(f, "add_to_project");
  if (project) insert("project_products", { project_id: project, product_id: id });
  audit("product.created", "product", id, name);
  done("/products");
}
export async function toggleArchiveProduct(id: string) {
  run("UPDATE products SET archived = 1 - archived WHERE id = ?", id);
  audit("product.archive_toggled", "product", id);
  done("/products");
}

/* ---------- sources ---------- */
export async function createSource(f: FormData) {
  const name = s(f, "source_name");
  if (!name) throw new Error("Source name is required");
  const id = uid("src");
  insert("feedback_sources", {
    id, workspace_id: WORKSPACE_ID, source_name: name, source_type: s(f, "source_type") ?? "csv", permission_status: s(f, "permission_status") ?? "unverified",
    terms_reference: s(f, "terms_reference"), usage_restrictions: s(f, "usage_restrictions"), retention_days: n(f, "retention_days"),
    allow_ai_processing: f.get("allow_ai_processing") === "on", created_at: now(),
  });
  audit("source.created", "source", id, name);
  done("/settings");
  return id;
}
export async function updateSource(f: FormData) {
  const id = s(f, "id")!;
  update("feedback_sources", id, { permission_status: s(f, "permission_status") ?? undefined, terms_reference: s(f, "terms_reference"), usage_restrictions: s(f, "usage_restrictions"), retention_days: n(f, "retention_days"), allow_ai_processing: f.get("allow_ai_processing") === "on" });
  audit("source.updated", "source", id);
  done("/settings");
}
export async function deleteSourceRecords(f: FormData) {
  const id = s(f, "id")!;
  if (s(f, "confirm") !== "DELETE") throw new Error("Type DELETE to confirm");
  const r = run("DELETE FROM feedback_records WHERE source_id = ?", id);
  audit("data.deleted", "source", id, `${r.changes} feedback records deleted`);
  done("/settings");
}

/* ---------- feedback ---------- */
export async function importFeedback(payload: unknown) {
  const req = ImportRequest.parse(payload); // permission check happens inside importRows
  const r = importRows(req);
  revalidatePath("/", "layout");
  return r;
}

export async function addFeedbackManually(f: FormData) {
  const project = s(f, "project_id")!; const text = s(f, "text");
  if (!text) throw new Error("Feedback text is required");
  const rating = n(f, "rating");
  if (rating != null && (rating < 0 || rating > 5)) throw new Error("Rating must be between 0 and 5");
  const id = uid("fb");
  insert("feedback_records", {
    id, project_id: project, product_id: s(f, "product_id"), competitor_product_id: s(f, "competitor_product_id"), source_id: s(f, "source_id"),
    original_text: text, normalized_text: normalize(text), content_hash: hashText(text), rating, feedback_date: s(f, "feedback_date"),
    evidence_type: s(f, "evidence_type") ?? "public", customer_segment: s(f, "customer_segment"),
    verification_status: s(f, "verification_status") ?? "unverified", created_at: now(),
  });
  audit("feedback.created", "feedback", id);
  done("/customer-voice");
}

export async function correctAnalysis(f: FormData) {
  const fid = s(f, "feedback_id"); const rid = s(f, "interview_response_id");
  const col = fid ? "feedback_id" : "interview_response_id";
  const key = (fid ?? rid)!;
  const a = get<{ id: string; statements_json: string; aspects_json: string }>(`SELECT * FROM feedback_analyses WHERE ${col} = ?`, key);
  if (!a) throw new Error("Run analysis before correcting it");
  const statements = JSON.parse(a.statements_json) as { topic: string | null; sentiment: string; is_problem: boolean; concept: string | null; severity: number }[];
  statements.forEach((st, i) => {
    const sent = s(f, `st_${i}_sentiment`); const prob = f.get(`st_${i}_problem`) === "on";
    if (sent) st.sentiment = sent;
    st.is_problem = prob && st.sentiment === "negative";
    if (!st.is_problem) st.severity = 0;
  });
  const aspects = [...new Set(statements.filter((x) => x.topic).map((x) => x.topic))].map((topic) => {
    const xs = statements.filter((x) => x.topic === topic);
    const p = xs.filter((x) => x.sentiment === "positive").length, ng = xs.filter((x) => x.sentiment === "negative").length;
    return { topic, sentiment: ng > p ? "negative" : p > ng ? "positive" : "neutral" };
  });
  update("feedback_analyses", a.id, { sentiment: s(f, "sentiment") ?? undefined, statements_json: JSON.stringify(statements), aspects_json: JSON.stringify(aspects), analyst_corrected: true, analyst_note: s(f, "analyst_note") });
  if (fid) {
    const irr = f.get("is_irrelevant") === "on";
    update("feedback_records", fid, { verification_status: s(f, "verification_status") ?? undefined, is_irrelevant: irr, ...(irr ? {} : { exclusion_reason: null }) });
  }
  audit("analysis.corrected", col, key);
  done("/evidence");
}

export async function deleteFeedback(id: string) {
  run("DELETE FROM feedback_records WHERE id = ?", id);
  audit("feedback.deleted", "feedback", id);
  done("/evidence", "/evidence");
}

/* ---------- interviews ---------- */
export async function createInterview(f: FormData) {
  const project = s(f, "project_id")!;
  const consent = s(f, "consent_status") ?? "pending";
  const id = uid("int");
  const count = get<{ c: number }>("SELECT COUNT(*) AS c FROM interviews WHERE project_id = ?", project)!.c;
  tx(() => {
    insert("interviews", {
      id, project_id: project, reference_code: s(f, "reference_code") ?? `INT-${String(count + 1).padStart(3, "0")}`, interview_date: s(f, "interview_date"),
      consent_status: consent, product_id: s(f, "product_id"), relationship: s(f, "relationship"), interviewer: s(f, "interviewer"), method: s(f, "method"),
      customer_segment: s(f, "customer_segment"), notes: s(f, "notes"), created_at: now(),
    });
    const qs = (s(f, "questions") ?? DEFAULT_QUESTIONS.join("\n")).split("\n").map((q) => q.trim()).filter(Boolean);
    qs.forEach((q, i) => insert("interview_responses", { id: uid("ir"), interview_id: id, question: q, response: "", sort: i, created_at: now() }));
  });
  audit("interview.created", "interview", id);
  done("/research", `/research/${id}`);
}

export async function saveInterviewResponses(f: FormData) {
  const id = s(f, "interview_id")!;
  tx(() => {
    update("interviews", id, { consent_status: s(f, "consent_status") ?? undefined, notes: s(f, "notes"), interview_date: s(f, "interview_date"), customer_segment: s(f, "customer_segment") });
    for (const r of all<{ id: string }>("SELECT id FROM interview_responses WHERE interview_id = ?", id)) {
      const v = f.get(`r_${r.id}`);
      if (typeof v === "string") update("interview_responses", r.id, { response: v.trim() });
    }
    const q = s(f, "new_question");
    if (q) insert("interview_responses", { id: uid("ir"), interview_id: id, question: q, response: s(f, "new_response") ?? "", sort: 999, created_at: now() });
    run("DELETE FROM interview_responses WHERE interview_id = ? AND response = '' AND question = ''", id);
  });
  audit("interview.updated", "interview", id);
  done(`/research/${id}`);
}

export async function attachTranscript(f: FormData) {
  const id = s(f, "interview_id")!;
  const file = f.get("transcript");
  if (!(file instanceof File) || !file.size) throw new Error("Choose a .txt or .md transcript file");
  if (file.size > 2_000_000) throw new Error("Transcript must be under 2 MB");
  if (!/\.(txt|md|vtt|srt)$/i.test(file.name)) throw new Error("Upload a plain-text transcript (.txt, .md, .vtt or .srt)");
  const text = (await file.text()).replace(/\r/g, "");
  const passages = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 20);
  tx(() => {
    passages.forEach((p, i) => insert("interview_responses", { id: uid("ir"), interview_id: id, question: `Transcript passage ${i + 1}`, response: p, sort: 1000 + i, created_at: now() }));
    update("interviews", id, { transcript_name: file.name });
  });
  audit("interview.transcript_attached", "interview", id, `${passages.length} passages from ${file.name}`);
  done(`/research/${id}`);
}

export async function deleteInterview(id: string) {
  run("DELETE FROM interviews WHERE id = ?", id);
  audit("interview.deleted", "interview", id);
  done("/research", "/research");
}

/* ---------- analysis ---------- */
export async function runAnalysis(projectId: string) {
  const id = startAnalysis(projectId);
  revalidatePath("/", "layout");
  return id;
}

export async function previewClassification(text: string) {
  return classifyHeuristic(text, null);
}

export async function askEvidence(question: string) {
  const p = await currentProject();
  if (!p) return { intent: "No project", summary: "Select a research project first.", items: [], insufficient: true };
  return answer(p.id, question.slice(0, 500));
}

/* ---------- problems ---------- */
export async function reviewProblem(f: FormData) {
  const id = s(f, "id")!;
  const status = s(f, "status");
  const sev = n(f, "severity_override");
  update("problem_clusters", id, { title: s(f, "title") ?? undefined, description: s(f, "description"), customer_need: s(f, "customer_need"), status: status ?? undefined, analyst_notes: s(f, "analyst_notes"), severity_override: sev, updated_at: now() });
  audit("problem.reviewed", "problem", id, status ?? undefined);
  done(`/problems/${id}`);
}

export async function mergeProblems(f: FormData) {
  const target = s(f, "target")!; const source = s(f, "source")!;
  if (target === source) throw new Error("Choose a different problem to merge");
  const t = get<{ key: string; project_id: string }>("SELECT key, project_id FROM problem_clusters WHERE id = ?", target)!;
  const src = get<{ key: string }>("SELECT key FROM problem_clusters WHERE id = ?", source)!;
  if (get("SELECT 1 FROM opportunities WHERE cluster_id = ?", source)) throw new Error("The problem being merged has opportunities — move or delete them first.");
  tx(() => {
    for (const l of all<{ id: string; feedback_id: string | null; interview_response_id: string | null }>("SELECT * FROM evidence_links WHERE cluster_id = ?", source)) {
      const dup = get("SELECT 1 FROM evidence_links WHERE cluster_id = ? AND (feedback_id = ? OR interview_response_id = ?)", target, l.feedback_id, l.interview_response_id);
      if (dup) run("DELETE FROM evidence_links WHERE id = ?", l.id); else run("UPDATE evidence_links SET cluster_id = ? WHERE id = ?", target, l.id);
    }
    run("INSERT INTO cluster_merges (project_id, from_key, to_key) VALUES (?,?,?) ON CONFLICT DO UPDATE SET to_key = excluded.to_key", t.project_id, src.key, t.key);
    run("UPDATE cluster_merges SET to_key = ? WHERE to_key = ?", t.key, src.key);
    run("DELETE FROM problem_clusters WHERE id = ?", source);
    refreshClusterCounts(target);
  });
  audit("problem.merged", "problem", target, `merged ${src.key}`);
  done("/problems", `/problems/${target}`);
}

export async function splitProblem(f: FormData) {
  const id = s(f, "id")!; const title = s(f, "new_title");
  const links = f.getAll("links").map(String);
  if (!title || !links.length) throw new Error("Give the new problem a title and select at least one evidence record");
  const c = get<{ project_id: string; topic: string | null; severity: number }>("SELECT project_id, topic, severity FROM problem_clusters WHERE id = ?", id)!;
  const newId = uid("pc");
  tx(() => {
    insert("problem_clusters", { id: newId, project_id: c.project_id, key: `manual:${newId}`, manual: true, title, topic: c.topic, severity: c.severity, status: "approved", explanation: "Created by an analyst by splitting an AI-generated cluster.", created_at: now(), updated_at: now() });
    for (const l of links) run("UPDATE evidence_links SET cluster_id = ?, pinned = 1 WHERE id = ? AND cluster_id = ?", newId, l, id);
    refreshClusterCounts(id); refreshClusterCounts(newId);
  });
  audit("problem.split", "problem", id, `${links.length} records moved to ${newId}`);
  done("/problems", `/problems/${newId}`);
}

/* ---------- personas ---------- */
export async function reviewPersona(f: FormData) {
  const id = s(f, "id")!;
  update("personas", id, { status: s(f, "status") ?? undefined, analyst_notes: s(f, "analyst_notes"), title: s(f, "title") ?? undefined });
  audit("persona.reviewed", "persona", id, s(f, "status") ?? undefined);
  done("/personas");
}

/* ---------- competitors ---------- */
export async function createCompetitor(f: FormData) {
  const name = s(f, "name");
  if (!name) throw new Error("Competitor name is required");
  const id = uid("comp");
  insert("competitors", { id, workspace_id: WORKSPACE_ID, name, website: s(f, "website"), category: s(f, "category"), notes: s(f, "notes"), brand_id: s(f, "brand_id"), created_at: now() });
  audit("competitor.created", "competitor", id, name);
  done("/competitors");
}
export async function createCompetitorProduct(f: FormData) {
  const name = s(f, "name"); const comp = s(f, "competitor_id");
  if (!name || !comp) throw new Error("Product name and competitor are required");
  const price = n(f, "price");
  if (price != null && !s(f, "price_source")) throw new Error("Add a source reference for the price (where and when it was verified)");
  const id = uid("cprod");
  insert("competitor_products", { id, competitor_id: comp, name, category: s(f, "category"), price, price_source: s(f, "price_source"), research_date: s(f, "research_date"), positioning: s(f, "positioning"), claims: s(f, "claims"), compared_product_id: s(f, "compared_product_id"), created_at: now() });
  audit("competitor_product.created", "competitor_product", id, name);
  done("/competitors");
}

/* ---------- opportunities ---------- */
export async function createOpportunity(f: FormData) {
  const cluster = s(f, "cluster_id")!;
  const c = get<{ project_id: string; title: string; customer_need: string | null; frequency: number }>("SELECT project_id, title, customer_need, frequency FROM problem_clusters WHERE id = ?", cluster);
  if (!c) throw new Error("Problem not found");
  if (!c.frequency) throw new Error("An opportunity needs a problem with supporting evidence");
  const sug = suggestInputs(cluster);
  const x = { f: n(f, "f") ?? sug.inputs.f, s: n(f, "s") ?? sug.inputs.s, i: n(f, "i") ?? sug.inputs.i, m: n(f, "m") ?? sug.inputs.m, c: n(f, "c") ?? sug.inputs.c };
  for (const v of Object.values(x)) if (v < 0 || v > 100) throw new Error("Score inputs must be between 0 and 100");
  const id = uid("opp");
  insert("opportunities", {
    id, project_id: c.project_id, cluster_id: cluster, title: s(f, "title") ?? `Address: ${c.title}`, category: s(f, "category") ?? "Existing product improvement",
    customer_need: s(f, "customer_need") ?? c.customer_need, target_segment: s(f, "target_segment"), potential_solution: s(f, "potential_solution"),
    f: x.f, s: x.s, i: x.i, m: x.m, c: x.c, score: score(x).total, score_notes: JSON.stringify(sug.notes), estimated_impact: s(f, "estimated_impact"),
    difficulty: s(f, "difficulty") ?? "medium", validation_experiment: s(f, "validation_experiment"), status: "discovered", owner: s(f, "owner"), created_at: now(), updated_at: now(),
  });
  insert("opportunity_events", { id: uid("oe"), opportunity_id: id, event: "created", note: `Created from problem “${c.title}” with score ${score(x).total}`, created_at: now() });
  audit("opportunity.created", "opportunity", id);
  done("/opportunities", `/opportunities/${id}`);
}

export async function updateOpportunity(f: FormData) {
  const id = s(f, "id")!;
  const o = get<{ status: string; f: number; s: number; i: number; m: number; c: number; owner: string | null }>("SELECT * FROM opportunities WHERE id = ?", id)!;
  const x = { f: n(f, "f") ?? o.f, s: n(f, "s") ?? o.s, i: n(f, "i") ?? o.i, m: n(f, "m") ?? o.m, c: n(f, "c") ?? o.c };
  for (const v of Object.values(x)) if (v < 0 || v > 100) throw new Error("Score inputs must be between 0 and 100");
  const status = s(f, "status") ?? o.status;
  if (!OPPORTUNITY_STATUSES.some((st) => st.key === status)) throw new Error("Unknown status");
  const sc = score(x).total;
  tx(() => {
    update("opportunities", id, { ...x, score: sc, status, owner: s(f, "owner"), title: s(f, "title") ?? undefined, category: s(f, "category") ?? undefined, customer_need: s(f, "customer_need"), target_segment: s(f, "target_segment"), potential_solution: s(f, "potential_solution"), estimated_impact: s(f, "estimated_impact"), difficulty: s(f, "difficulty") ?? undefined, validation_experiment: s(f, "validation_experiment"), updated_at: now() });
    const note = s(f, "decision_note");
    if (status !== o.status) insert("opportunity_events", { id: uid("oe"), opportunity_id: id, event: `status: ${o.status} → ${status}`, note, created_at: now() });
    else if (note) insert("opportunity_events", { id: uid("oe"), opportunity_id: id, event: "note", note, created_at: now() });
    if ((["f", "s", "i", "m", "c"] as const).some((k) => x[k] !== o[k])) insert("opportunity_events", { id: uid("oe"), opportunity_id: id, event: "score updated", note: `F${x.f} S${x.s} I${x.i} M${x.m} C${x.c} → ${sc}`, created_at: now() });
    if ((s(f, "owner") ?? null) !== o.owner) insert("opportunity_events", { id: uid("oe"), opportunity_id: id, event: "owner assigned", note: s(f, "owner") ?? "unassigned", created_at: now() });
  });
  audit("opportunity.updated", "opportunity", id, status);
  done(`/opportunities/${id}`);
}

export async function deleteOpportunity(id: string) {
  run("DELETE FROM opportunities WHERE id = ?", id);
  audit("opportunity.deleted", "opportunity", id);
  done("/opportunities", "/opportunities");
}

export async function saveWeights(f: FormData) {
  const w = { F: n(f, "F") ?? 0, S: n(f, "S") ?? 0, I: n(f, "I") ?? 0, M: n(f, "M") ?? 0, C: n(f, "C") ?? 0 };
  if (Object.values(w).some((v) => v < 0) || Object.values(w).reduce((a, b) => a + b, 0) <= 0) throw new Error("Weights must be non-negative and not all zero");
  setSetting("score_weights", w);
  const nw = currentWeights();
  for (const o of all<{ id: string; f: number; s: number; i: number; m: number; c: number }>("SELECT * FROM opportunities")) run("UPDATE opportunities SET score = ? WHERE id = ?", score(o, nw).total, o.id);
  audit("settings.weights", "settings", "score_weights", JSON.stringify(w));
  done("/opportunities");
}

/* ---------- solution lab ---------- */
export async function generateRecs(opportunityId: string) {
  const count = await generateRecommendations(opportunityId);
  revalidatePath("/", "layout");
  return count;
}
export async function setRecommendationStatus(id: string, status: "accepted" | "rejected" | "proposed") {
  run("UPDATE recommendations SET status = ? WHERE id = ?", status, id);
  audit("recommendation.reviewed", "recommendation", id, status);
  done("/solution-lab");
}

/* ---------- reports ---------- */
export async function createReport(f: FormData) {
  const project = s(f, "project_id")!;
  const type = s(f, "report_type") ?? "executive";
  const id = buildReport(project, type, { includeInterviewExcerpts: f.get("include_interviews") === "on", includeSample: f.get("include_sample") === "on" });
  done("/reports", `/reports/${id}`);
}
export async function deleteReport(id: string) {
  run("DELETE FROM reports WHERE id = ?", id);
  audit("report.deleted", "report", id);
  done("/reports", "/reports");
}

/* ---------- settings ---------- */
export async function saveAiProvider(f: FormData) {
  const provider = s(f, "provider") === "claude" ? "claude" : "heuristic";
  const consent = f.get("consent") === "on";
  if (provider === "claude" && !consent) throw new Error("Confirm you have the right to send this research data to Anthropic before enabling Claude.");
  setSetting("ai_provider", { provider, consent });
  audit("settings.ai_provider", "settings", "ai_provider", provider);
  done("/settings");
}
export async function loadSample() {
  const id = loadSampleData();
  await setCurrentProject(id);
  done("/settings", "/dashboard");
}
export async function purgeSample() {
  purgeSampleData();
  (await cookies()).delete("il_project");
  done("/settings", "/settings");
}

/* ---------- connectors (automatic collection) ---------- */
export async function createConnector(f: FormData) {
  const { CONNECTOR_TYPES } = await import("./connectors");
  const { parseVideoInput } = await import("./connectors/youtube");
  const project = s(f, "project_id")!;
  const type = s(f, "type") as keyof typeof CONNECTOR_TYPES;
  if (!CONNECTOR_TYPES[type]) throw new Error("Choose a connector type");
  const target = s(f, "target");
  if (!target) throw new Error("Choose which product the collected reviews are about");
  const productId = target.startsWith("cp:") ? null : target;
  const compId = target.startsWith("cp:") ? target.slice(3) : null;
  const list = (k: string, sep = /[,\n]/) => (s(f, k) ?? "").split(sep).map((x) => x.trim()).filter(Boolean);
  let terms = list("terms");
  // Reviews of the brand's own app are on-topic by definition, so App Store connectors default to no term filter.
  if (!terms.length && type !== "appstore") {
    const names = productId
      ? get<{ p: string; b: string }>("SELECT p.name AS p, b.name AS b FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.id = ?", productId)
      : get<{ p: string; b: string }>("SELECT cp.name AS p, c.name AS b FROM competitor_products cp JOIN competitors c ON c.id = cp.competitor_id WHERE cp.id = ?", compId);
    terms = names ? [names.b, names.p] : [];
  }
  let config: Record<string, unknown>;
  if (type === "reddit") {
    if (!s(f, "query")) throw new Error("Enter a Reddit search query");
    config = { query: s(f, "query"), subreddits: list("subreddits"), maxPosts: n(f, "max_posts") ?? 25, includeComments: f.get("include_comments") === "on", timeRange: s(f, "time_range") ?? "year" };
  } else if (type === "youtube") {
    const videoIds = list("video_ids", /[\s,]+/).map(parseVideoInput).filter(Boolean);
    const channelId = s(f, "channel_id");
    if (channelId && !/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) throw new Error("Channel ID looks wrong: it starts with UC and is 24 characters");
    if (!s(f, "query") && !videoIds.length && !channelId) throw new Error("Enter a YouTube search query, video links or a channel ID");
    config = { query: s(f, "query"), videoIds, channelId, maxVideos: n(f, "max_videos") ?? 10, maxCommentsPerVideo: Math.min(n(f, "max_comments") ?? 300, 1000) };
  } else if (type === "appstore") {
    const { parseAppId } = await import("./connectors/appstore");
    const appIds = list("app_ids", /[\s,]+/).map(parseAppId).filter(Boolean);
    if (!appIds.length) throw new Error("Enter at least one App Store app id or link");
    config = { appIds, country: (s(f, "country") ?? "in").toLowerCase().slice(0, 2), pages: Math.min(n(f, "pages") ?? 10, 10) };
  } else {
    const url = s(f, "url");
    if (!url || !/^https?:\/\//i.test(url)) throw new Error("Enter the feed URL (http or https)");
    if (!s(f, "f_text")) throw new Error("Enter the name of the review-text field");
    const tokenEnv = s(f, "token_env");
    if (tokenEnv && !/^[A-Z][A-Z0-9_]*$/.test(tokenEnv)) throw new Error("Token variable must be an environment variable NAME like REVIEWS_FEED_TOKEN, not the token itself");
    config = { url, format: s(f, "format") === "csv" ? "csv" : "json", itemsPath: s(f, "items_path"), tokenEnv,
      fields: { text: s(f, "f_text"), id: s(f, "f_id"), date: s(f, "f_date"), rating: s(f, "f_rating"), author: s(f, "f_author"), url: s(f, "f_url") } };
  }
  config.terms = terms;
  const name = s(f, "name") ?? `${CONNECTOR_TYPES[type].label}: ${(config.query as string) ?? (config.url as string) ?? (config.appIds as string[] | undefined)?.join(", ") ?? ""}`.slice(0, 120);
  const sourceId = uid("src");
  const id = uid("con");
  tx(() => {
    insert("feedback_sources", {
      id: sourceId, workspace_id: WORKSPACE_ID, source_name: name, source_type: type, permission_status: "unverified",
      terms_reference: CONNECTOR_TYPES[type].terms || null, usage_restrictions: "Collected automatically via an official API or public feed. Confirm platform terms allow this research use.",
      allow_ai_processing: true, created_at: now(),
    });
    insert("connectors", {
      id, project_id: project, type, name, config_json: JSON.stringify(config), product_id: productId, competitor_product_id: compId, source_id: sourceId,
      schedule_hours: n(f, "schedule_hours") ?? 24, auto_analyse: f.get("auto_analyse") === "on", enabled: true, created_at: now(),
    });
  });
  audit("connector.created", "connector", id, `${type}: ${name}`);
  done("/connectors", "/connectors");
}

export async function syncConnector(id: string) {
  const { runConnector } = await import("./connectors");
  const r = await runConnector(id, "manual");
  revalidatePath("/", "layout");
  return r;
}

export async function toggleConnector(id: string) {
  run("UPDATE connectors SET enabled = 1 - enabled WHERE id = ?", id);
  audit("connector.toggled", "connector", id);
  done("/connectors");
}

export async function deleteConnector(id: string) {
  run("DELETE FROM connectors WHERE id = ?", id);
  audit("connector.deleted", "connector", id, "Collected records were kept; delete them from Settings → Data sources if needed.");
  done("/connectors");
}
