import "server-only";
import { cookies } from "next/headers";
import { all, get } from "./db";

export type Project = {
  id: string; name: string; research_question: string | null; objective: string | null; status: string;
  date_from: string | null; date_to: string | null; is_sample: number; created_at: string;
};

export async function currentProject(): Promise<Project | null> {
  const id = (await cookies()).get("il_project")?.value;
  const p = id ? get<Project>("SELECT * FROM projects WHERE id = ?", id) : undefined;
  return p ?? get<Project>("SELECT * FROM projects WHERE status != 'archived' ORDER BY created_at DESC LIMIT 1") ?? null;
}

export function listProjects() {
  return all<Project>("SELECT * FROM projects ORDER BY status = 'archived', created_at DESC");
}

export function projectProducts(projectId: string) {
  return all<{ id: string; name: string; brand_id: string; brand: string; category: string | null; variant: string | null }>(
    `SELECT p.id, p.name, p.brand_id, b.name AS brand, p.category, p.variant FROM project_products pp
     JOIN products p ON p.id = pp.product_id JOIN brands b ON b.id = p.brand_id WHERE pp.project_id = ? ORDER BY b.name, p.name`, projectId);
}

export function hasSampleData() {
  return !!get("SELECT 1 FROM feedback_records WHERE is_sample = 1 LIMIT 1") || !!get("SELECT 1 FROM projects WHERE is_sample = 1 LIMIT 1");
}

/** Shared WHERE builder for feedback filters (brand, product, sentiment, topic, source, date, rating, segment, type). */
export type FeedbackFilters = {
  q?: string; brand?: string; product?: string; sentiment?: string; topic?: string; source?: string;
  from?: string; to?: string; rating?: string; segment?: string; type?: string; scope?: string;
};

export function feedbackWhere(projectId: string, f: FeedbackFilters) {
  const where = ["f.project_id = ?", "f.is_irrelevant = 0"];
  const params: (string | number)[] = [projectId];
  if (f.scope === "competitor") where.push("f.competitor_product_id IS NOT NULL");
  else if (f.scope !== "all") where.push("f.competitor_product_id IS NULL");
  if (f.brand) { where.push("p.brand_id = ?"); params.push(f.brand); }
  if (f.product) { where.push("f.product_id = ?"); params.push(f.product); }
  if (f.sentiment) { where.push("a.sentiment = ?"); params.push(f.sentiment); }
  if (f.topic) { where.push("a.aspects_json LIKE ?"); params.push(`%"topic":"${f.topic.replace(/[^a-z_]/g, "")}"%`); }
  if (f.source) { where.push("f.source_id = ?"); params.push(f.source); }
  if (f.from) { where.push("f.feedback_date >= ?"); params.push(f.from); }
  if (f.to) { where.push("f.feedback_date <= ?"); params.push(f.to); }
  if (f.rating === "low") where.push("f.rating <= 2");
  else if (f.rating === "high") where.push("f.rating >= 4");
  if (f.segment) { where.push("f.customer_segment = ?"); params.push(f.segment); }
  if (f.type) { where.push("f.evidence_type = ?"); params.push(f.type); }
  if (f.q) { where.push("f.original_text LIKE ?"); params.push(`%${f.q}%`); }
  return { sql: where.join(" AND "), params };
}

export const FEEDBACK_FROM = `FROM feedback_records f
  LEFT JOIN feedback_analyses a ON a.feedback_id = f.id
  LEFT JOIN products p ON p.id = f.product_id
  LEFT JOIN brands b ON b.id = p.brand_id
  LEFT JOIN competitor_products cp ON cp.id = f.competitor_product_id
  LEFT JOIN competitors co ON co.id = cp.competitor_id
  LEFT JOIN feedback_sources s ON s.id = f.source_id`;
