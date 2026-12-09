import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Local-mode persistence. A single SQLite file whose table names mirror
 * supabase/migrations/0001_init.sql so moving to Supabase is a mechanical swap.
 * Original customer text is never modified after insert; AI output lives in
 * feedback_analyses and is linked back through explicit evidence_links rows.
 */

/** Hosted demo: a read-only snapshot of the database, bundled with the deployment. Every write is refused. */
export const READ_ONLY = process.env.INSIGHTLAB_READONLY === "1";
const DB_PATH = process.env.INSIGHTLAB_DB_PATH || path.join(process.cwd(), "data", READ_ONLY ? "insightlab-demo.db" : "insightlab.db");

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, research_question TEXT, objective TEXT, status TEXT NOT NULL DEFAULT 'active',
  date_from TEXT, date_to TEXT, is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT, category TEXT, target_segments TEXT,
  archived INTEGER NOT NULL DEFAULT 0, is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL, category TEXT, variant TEXT, url TEXT,
  archived INTEGER NOT NULL DEFAULT 0, is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS project_products (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, product_id));

CREATE TABLE IF NOT EXISTS competitors (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, website TEXT, category TEXT, notes TEXT, brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
  is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS competitor_products (
  id TEXT PRIMARY KEY, competitor_id TEXT NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
  name TEXT NOT NULL, category TEXT, price REAL, price_source TEXT, research_date TEXT,
  positioning TEXT, claims TEXT, compared_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS feedback_sources (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL, source_type TEXT NOT NULL, permission_status TEXT NOT NULL DEFAULT 'unverified',
  terms_reference TEXT, usage_restrictions TEXT, retention_days INTEGER, allow_ai_processing INTEGER NOT NULL DEFAULT 1,
  last_import_at TEXT, is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS imports (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_id TEXT REFERENCES feedback_sources(id) ON DELETE SET NULL, file_name TEXT, file_hash TEXT,
  total_rows INTEGER, imported INTEGER, duplicates INTEGER, invalid INTEGER, needs_review INTEGER,
  rejected_json TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS feedback_records (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  competitor_product_id TEXT REFERENCES competitor_products(id) ON DELETE SET NULL,
  source_id TEXT REFERENCES feedback_sources(id) ON DELETE SET NULL,
  import_id TEXT REFERENCES imports(id) ON DELETE SET NULL,
  original_text TEXT NOT NULL, normalized_text TEXT NOT NULL, content_hash TEXT NOT NULL,
  rating REAL, feedback_date TEXT, evidence_type TEXT NOT NULL DEFAULT 'public',
  customer_segment TEXT, customer_ref TEXT, verified_purchase INTEGER,
  verification_status TEXT NOT NULL DEFAULT 'unverified', is_irrelevant INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_fr_project ON feedback_records(project_id);
CREATE INDEX IF NOT EXISTS idx_fr_hash ON feedback_records(project_id, content_hash);

CREATE TABLE IF NOT EXISTS interviews (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reference_code TEXT NOT NULL, interview_date TEXT, consent_status TEXT NOT NULL DEFAULT 'pending',
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL, relationship TEXT, interviewer TEXT,
  method TEXT, customer_segment TEXT, notes TEXT, transcript_name TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS interview_responses (
  id TEXT PRIMARY KEY, interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  question TEXT NOT NULL, response TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS analysis_runs (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL, provider TEXT NOT NULL, model_version TEXT, prompt_version TEXT,
  started_at TEXT, finished_at TEXT, error TEXT, stats_json TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS feedback_analyses (
  id TEXT PRIMARY KEY, run_id TEXT REFERENCES analysis_runs(id) ON DELETE SET NULL,
  feedback_id TEXT REFERENCES feedback_records(id) ON DELETE CASCADE,
  interview_response_id TEXT REFERENCES interview_responses(id) ON DELETE CASCADE,
  sentiment TEXT NOT NULL, aspects_json TEXT NOT NULL, statements_json TEXT NOT NULL,
  needs_json TEXT NOT NULL, is_assumption INTEGER NOT NULL DEFAULT 0, severity INTEGER,
  provider TEXT NOT NULL, model_version TEXT, analyst_corrected INTEGER NOT NULL DEFAULT 0,
  analyst_note TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fa_fb ON feedback_analyses(feedback_id) WHERE feedback_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_fa_ir ON feedback_analyses(interview_response_id) WHERE interview_response_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS problem_clusters (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  run_id TEXT, key TEXT NOT NULL, manual INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL, description TEXT, topic TEXT, customer_need TEXT,
  frequency INTEGER NOT NULL DEFAULT 0, distinct_customers INTEGER NOT NULL DEFAULT 0,
  distinct_interviews INTEGER NOT NULL DEFAULT 0, severity INTEGER NOT NULL DEFAULT 0,
  severity_override INTEGER, evidence_strength INTEGER NOT NULL DEFAULT 0,
  trend_json TEXT, emerging INTEGER NOT NULL DEFAULT 0, explanation TEXT,
  status TEXT NOT NULL DEFAULT 'needs_review', analyst_notes TEXT, updated_at TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pc_key ON problem_clusters(project_id, key);

CREATE TABLE IF NOT EXISTS cluster_merges (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_key TEXT NOT NULL, to_key TEXT NOT NULL, PRIMARY KEY (project_id, from_key));

CREATE TABLE IF NOT EXISTS personas (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key TEXT NOT NULL, title TEXT NOT NULL, description TEXT, data_json TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0, evidence_strength INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'hypothesis', analyst_notes TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_persona_key ON personas(project_id, key);

CREATE TABLE IF NOT EXISTS evidence_links (
  id TEXT PRIMARY KEY,
  cluster_id TEXT REFERENCES problem_clusters(id) ON DELETE CASCADE,
  persona_id TEXT REFERENCES personas(id) ON DELETE CASCADE,
  feedback_id TEXT REFERENCES feedback_records(id) ON DELETE CASCADE,
  interview_response_id TEXT REFERENCES interview_responses(id) ON DELETE CASCADE,
  excerpt TEXT, reason TEXT, pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  CHECK (feedback_id IS NOT NULL OR interview_response_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_el_cluster ON evidence_links(cluster_id);
CREATE INDEX IF NOT EXISTS idx_el_persona ON evidence_links(persona_id);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cluster_id TEXT NOT NULL REFERENCES problem_clusters(id) ON DELETE RESTRICT,
  title TEXT NOT NULL, category TEXT NOT NULL, customer_need TEXT, target_segment TEXT,
  potential_solution TEXT, f INTEGER NOT NULL, s INTEGER NOT NULL, i INTEGER NOT NULL,
  m INTEGER NOT NULL, c INTEGER NOT NULL, score REAL NOT NULL, score_notes TEXT,
  estimated_impact TEXT, difficulty TEXT, validation_experiment TEXT,
  status TEXT NOT NULL DEFAULT 'discovered', owner TEXT, created_at TEXT NOT NULL, updated_at TEXT);

CREATE TABLE IF NOT EXISTS opportunity_events (
  id TEXT PRIMARY KEY, opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  event TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS recommendations (
  id TEXT PRIMARY KEY, opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, body_json TEXT NOT NULL, evidence_ids_json TEXT NOT NULL,
  provider TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'proposed', created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL, title TEXT NOT NULL, snapshot_json TEXT NOT NULL,
  data_cutoff TEXT NOT NULL, contains_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS connectors (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL, name TEXT NOT NULL, config_json TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  competitor_product_id TEXT REFERENCES competitor_products(id) ON DELETE SET NULL,
  source_id TEXT REFERENCES feedback_sources(id) ON DELETE SET NULL,
  schedule_hours INTEGER NOT NULL DEFAULT 24, auto_analyse INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1,
  running INTEGER NOT NULL DEFAULT 0, last_run_at TEXT, last_status TEXT, last_error TEXT, last_stats_json TEXT,
  created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, workspace_id TEXT, actor_id TEXT, action TEXT NOT NULL,
  entity TEXT, entity_id TEXT, detail TEXT, created_at TEXT NOT NULL);
`;

type G = typeof globalThis & { __insightlabDb?: DatabaseSync };

function open(): DatabaseSync {
  if (READ_ONLY) return new DatabaseSync(DB_PATH, { readOnly: true });
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(SCHEMA);
  migrate(db);
  seed(db);
  return db;
}

/** Additive column migrations for databases created by earlier versions. */
function migrate(d: DatabaseSync) {
  const cols = new Set((d.prepare("PRAGMA table_info(feedback_records)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("source_url")) d.exec("ALTER TABLE feedback_records ADD COLUMN source_url TEXT");
  if (!cols.has("external_id")) d.exec("ALTER TABLE feedback_records ADD COLUMN external_id TEXT");
  if (!cols.has("exclusion_reason")) d.exec("ALTER TABLE feedback_records ADD COLUMN exclusion_reason TEXT");
  d.exec("CREATE INDEX IF NOT EXISTS idx_fr_external ON feedback_records(project_id, external_id)");
  // A crashed sync must not leave a connector locked forever.
  d.exec("UPDATE connectors SET running = 0 WHERE running = 1");
}

export function db(): DatabaseSync {
  const g = globalThis as G;
  if (!g.__insightlabDb) g.__insightlabDb = open();
  return g.__insightlabDb;
}

export const uid = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
export const now = () => new Date().toISOString();

type Param = string | number | null | bigint | Uint8Array;
type Row = Record<string, unknown>;

export function all<T = Row>(sql: string, ...params: Param[]): T[] {
  // node:sqlite returns null-prototype rows; copy to plain objects so they can cross the server/client boundary.
  return db().prepare(sql).all(...params).map((r) => ({ ...r })) as T[];
}
export function get<T = Row>(sql: string, ...params: Param[]): T | undefined {
  const r = db().prepare(sql).get(...params);
  return (r ? { ...r } : undefined) as T | undefined;
}
export function run(sql: string, ...params: Param[]) {
  return db().prepare(sql).run(...params);
}
export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN");
  try {
    const r = fn();
    d.exec("COMMIT");
    return r;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

/** Insert helper: keys of obj become columns. */
export function insert(table: string, obj: Record<string, Param | boolean | undefined>) {
  const entries = Object.entries(obj).filter(([, v]) => v !== undefined);
  const cols = entries.map(([k]) => k).join(", ");
  const qs = entries.map(() => "?").join(", ");
  const vals = entries.map(([, v]) => (typeof v === "boolean" ? (v ? 1 : 0) : (v as Param)));
  return run(`INSERT INTO ${table} (${cols}) VALUES (${qs})`, ...vals);
}

export function update(table: string, id: string, obj: Record<string, Param | boolean | undefined>) {
  const entries = Object.entries(obj).filter(([, v]) => v !== undefined);
  if (!entries.length) return;
  const sets = entries.map(([k]) => `${k} = ?`).join(", ");
  const vals = entries.map(([, v]) => (typeof v === "boolean" ? (v ? 1 : 0) : (v as Param)));
  return run(`UPDATE ${table} SET ${sets} WHERE id = ?`, ...vals, id);
}

export function audit(action: string, entity?: string, entityId?: string, detail?: string) {
  run(
    "INSERT INTO audit_logs (id, workspace_id, actor_id, action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?,?,?,?)",
    uid("log"), WORKSPACE_ID, "local-analyst", action, entity ?? null, entityId ?? null, detail ?? null, now(),
  );
}

export function getSetting<T>(key: string, fallback: T): T {
  const r = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
  if (!r) return fallback;
  try { return JSON.parse(r.value) as T; } catch { return fallback; }
}
export function setSetting(key: string, value: unknown) {
  run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
}

export const WORKSPACE_ID = "ws_default";

/**
 * Seed only structure, never evidence: the default workspace and the Mosaic Wellness
 * brand portfolio named in the specification. Descriptions are kept generic and the
 * UI asks analysts to verify portfolio details. No products, feedback or interviews are invented.
 */
function seed(d: DatabaseSync) {
  const has = d.prepare("SELECT id FROM workspaces WHERE id = ?").get(WORKSPACE_ID);
  if (has) return;
  const t = now();
  d.prepare("INSERT INTO workspaces (id, name, created_by, created_at) VALUES (?,?,?,?)").run(WORKSPACE_ID, "Mosaic Wellness Research", "local-analyst", t);
  const brands: [string, string, string][] = [
    ["Man Matters", "Men's personal care and wellness.", "Men's wellness"],
    ["Be Bodywise", "Women's personal care and wellness.", "Women's wellness"],
    ["Little Joys", "Children's nutrition and wellness.", "Kids' nutrition"],
  ];
  const ins = d.prepare("INSERT INTO brands (id, workspace_id, name, description, category, target_segments, created_at) VALUES (?,?,?,?,?,?,?)");
  for (const [name, desc, cat] of brands) ins.run(uid("brand"), WORKSPACE_ID, name, desc, cat, "To be defined from research", t);
  d.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run("score_weights", JSON.stringify({ F: 0.3, S: 0.25, I: 0.2, M: 0.15, C: 0.1 }));
}
