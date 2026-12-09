/**
 * ML Lab data: human labels, a frozen random test set, training with active learning, evaluation
 * against the keyword rules, and predictions for every record.
 * Everything lives in the local SQLite database (git-ignored). The existing heuristic analysis,
 * clusters and scores are never modified.
 */
import { READ_ONLY, all, db, get, now, run, tx } from "@/lib/db";
import { THEMES } from "@/lib/benchmark";
import {
  type Binary, type Counts, type Sparse, DIM, bootstrapDiff, confusion, f1, fitIdf, normalise, precision, recall, rng, score, select, train, vectorise,
} from "./model";

export const LABELS = ["relevant", "question", "problem"] as const;
export type Label = (typeof LABELS)[number];
export const LABEL_INFO: Record<Label, { title: string; key: string; help: string }> = {
  relevant: { title: "Relevant", key: "1", help: "About a wellness product, treatment, order, delivery, app or service (any brand). Not: jokes, greetings to the creator, emojis only, unrelated chat." },
  question: { title: "Asks a question", key: "2", help: "Asks something about using it, timing, results, safety/suitability, buying or price — with or without a “?”." },
  problem: { title: "Reports a problem", key: "3", help: "Describes a bad experience: no results, side effect, worse hair fall, delivery/support issue, too expensive, can’t keep up the routine." },
};
export const TEST_SIZE = 200;
export const MIN_TEST = 150;
export const MIN_TRAIN = 200;

function ensure() {
  if (READ_ONLY) return; // the demo snapshot already has these tables
  db().exec(`
    CREATE TABLE IF NOT EXISTS ml_test_set (feedback_id TEXT PRIMARY KEY, ord INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ml_labels (
      feedback_id TEXT PRIMARY KEY, split TEXT NOT NULL CHECK (split IN ('test','train')),
      relevant INTEGER NOT NULL, question INTEGER NOT NULL, problem INTEGER NOT NULL,
      picked_by TEXT NOT NULL, labelled_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ml_skips (feedback_id TEXT PRIMARY KEY, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ml_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, metrics_json TEXT NOT NULL, model BLOB, idf BLOB);
    CREATE TABLE IF NOT EXISTS ml_predictions (feedback_id TEXT PRIMARY KEY, run_id INTEGER NOT NULL, relevant REAL, question REAL, problem REAL);`);
  const cols = new Set((db().prepare("PRAGMA table_info(ml_labels)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("labeller")) db().exec("ALTER TABLE ml_labels ADD COLUMN labeller TEXT NOT NULL DEFAULT 'human'");
}

type Rec = { id: string; text: string; mosaic: number; irr: number; excl: string | null; rating: number | null; sentiment: string | null; statements: string | null };

function records(): Rec[] {
  return all<Rec>(`SELECT f.id, f.original_text AS text, (f.competitor_product_id IS NULL) AS mosaic, COALESCE(f.is_irrelevant,0) AS irr,
      f.exclusion_reason AS excl, f.rating, a.sentiment, a.statements_json AS statements
    FROM feedback_records f LEFT JOIN feedback_analyses a ON a.feedback_id = f.id WHERE f.is_sample = 0`);
}

/** The current keyword rules' verdict for each label (the baseline the model is compared with). */
export function ruleVerdict(r: Rec): Record<Label, boolean> {
  const positive = (r.rating != null && r.rating >= 4) || r.sentiment === "positive";
  let problemStmt = false;
  try { problemStmt = (JSON.parse(r.statements ?? "[]") as { is_problem?: boolean }[]).some((s) => s.is_problem); } catch { /* none */ }
  return {
    relevant: !r.irr && !r.excl,
    question: THEMES.some((t) => t.kind === "question" && t.rx.test(r.text)),
    problem: problemStmt || (!positive && THEMES.some((t) => t.kind === "issue" && t.rx.test(r.text))),
  };
}

/** Side signals for the hybrid model: the keyword rules' verdicts and theme hits, star rating and lexicon sentiment. */
export function extras(r: Rec): string[] {
  const v = ruleVerdict(r);
  const out = LABELS.filter((l) => v[l]).map((l) => `rule_${l}`);
  for (const t of THEMES) if (t.rx.test(r.text)) out.push(`theme_${t.key}`);
  out.push(`rating_${r.rating == null ? "na" : r.rating <= 2 ? "low" : r.rating === 3 ? "mid" : "high"}`);
  out.push(`sent_${r.sentiment ?? "na"}`);
  return out;
}

/** Creates the frozen test set once: a seeded random sample of de-duplicated Mosaic records. */
function testSet(): string[] {
  ensure();
  const have = all<{ feedback_id: string }>("SELECT feedback_id FROM ml_test_set ORDER BY ord");
  if (have.length) return have.map((r) => r.feedback_id);
  const seen = new Set<string>();
  const pool = records().filter((r) => r.mosaic).filter((r) => { const k = normalise(r.text); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  pool.sort((a, b) => a.id.localeCompare(b.id));
  const rand = rng(20261209);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const pick = pool.slice(0, TEST_SIZE);
  tx(() => pick.forEach((r, i) => run("INSERT INTO ml_test_set (feedback_id, ord) VALUES (?, ?)", r.id, i)));
  return pick.map((r) => r.id);
}

export function progress() {
  ensure();
  testSet();
  const c = (split: string) => get<{ n: number }>("SELECT COUNT(*) AS n FROM ml_labels WHERE split = ?", split)!.n;
  return { test: c("test"), train: c("train"), testSize: TEST_SIZE };
}

/** Next record to label. Test: fixed random order. Train: most uncertain for the current model (active learning). */
export function nextToLabel(split: "test" | "train"): { id: string; text: string; pickedBy: string; left: number } | null {
  ensure();
  const test = testSet();
  const done = new Set(all<{ feedback_id: string }>("SELECT feedback_id FROM ml_labels UNION SELECT feedback_id FROM ml_skips").map((r) => r.feedback_id));
  if (split === "test") {
    const id = test.find((t) => !done.has(t));
    if (!id) return null;
    return { id, text: get<{ t: string }>("SELECT original_text AS t FROM feedback_records WHERE id = ?", id)!.t, pickedBy: "random test sample", left: test.filter((t) => !done.has(t)).length };
  }
  // Training pool: every record except the test set and anything with the same text as a test record (no leakage).
  const testIds = new Set(test);
  const testTexts = new Set(all<{ t: string }>(`SELECT f.original_text AS t FROM feedback_records f JOIN ml_test_set s ON s.feedback_id = f.id`).map((r) => normalise(r.t)));
  const labelledTexts = new Set(all<{ t: string }>(`SELECT f.original_text AS t FROM feedback_records f JOIN ml_labels l ON l.feedback_id = f.id`).map((r) => normalise(r.t)));
  const pool = records().filter((r) => !testIds.has(r.id) && !done.has(r.id) && !testTexts.has(normalise(r.text)) && !labelledTexts.has(normalise(r.text)) && normalise(r.text).length > 0);
  if (!pool.length) return null;
  const rand = rng(1000 + done.size); // stable between renders, changes after each save/skip
  const sample = Array.from({ length: Math.min(3000, pool.length) }, () => pool[Math.floor(rand() * pool.length)]);
  const nTrain = get<{ n: number }>("SELECT COUNT(*) AS n FROM ml_labels WHERE split = 'train'")!.n;
  // First 40 picks are random so the model sees the natural mix. After that, rotate:
  // uncertainty sampling · likely examples of the rarest label · rule-flagged examples of the rarest label
  // (training only, never the test set) · random. Rare labels would otherwise barely appear.
  if (nTrain < 40) return { ...pick(sample[0]), pickedBy: "random", left: pool.length };
  const m = quickModel();
  const pos = get<Record<Label, number>>("SELECT SUM(relevant) AS relevant, SUM(question) AS question, SUM(problem) AS problem FROM ml_labels WHERE split = 'train'")!;
  const rarest = (["question", "problem"] as const).reduce((a, b) => ((pos[a] ?? 0) <= (pos[b] ?? 0) ? a : b));
  const mode = nTrain % 4;
  if (mode === 3 || !m) return { ...pick(sample[0]), pickedBy: "random", left: pool.length };
  if (mode === 2) {
    const flagged = sample.find((r) => ruleVerdict(r)[rarest]);
    if (flagged) return { ...pick(flagged), pickedBy: `keyword-rule suggestion (${rarest})`, left: pool.length };
  }
  let best = sample[0], bestU = -1;
  for (const r of sample) {
    const x = vectorise(r.text, m.idf);
    const u = mode === 1 ? score(m.models[rarest], x) : Math.max(...LABELS.map((l) => 1 - Math.abs(score(m.models[l], x) - 0.5) * 2));
    if (u > bestU) { bestU = u; best = r; }
  }
  return { ...pick(best), pickedBy: mode === 1 ? `likely ${rarest} (model)` : "active learning (model unsure)", left: pool.length };
}
const pick = (r: Rec) => ({ id: r.id, text: r.text });

/** labeller: "human" (the labelling screen) or "claude" (an AI annotator; shown as such on every result). */
export function saveLabel(id: string, split: "test" | "train", v: Record<Label, boolean>, pickedBy: string, labeller: "human" | "claude" = "human") {
  ensure();
  // Off-topic comments can't be product questions or problems.
  const rel = v.relevant;
  run(`INSERT INTO ml_labels (feedback_id, split, relevant, question, problem, picked_by, labelled_at, labeller) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(feedback_id) DO UPDATE SET relevant=excluded.relevant, question=excluded.question, problem=excluded.problem, labelled_at=excluded.labelled_at, labeller=excluded.labeller`,
    id, split, rel ? 1 : 0, rel && v.question ? 1 : 0, rel && v.problem ? 1 : 0, pickedBy, now(), labeller);
  cache = null;
}
export function skip(id: string) { ensure(); run("INSERT OR IGNORE INTO ml_skips (feedback_id, at) VALUES (?, ?)", id, now()); }
export function undoLast(split: "test" | "train") {
  ensure();
  const last = get<{ feedback_id: string }>("SELECT feedback_id FROM ml_labels WHERE split = ? ORDER BY labelled_at DESC LIMIT 1", split);
  if (last) run("DELETE FROM ml_labels WHERE feedback_id = ?", last.feedback_id);
  cache = null;
}

type LabelRow = { feedback_id: string; split: string; picked_by: string; labeller: string; relevant: number; question: number; problem: number; text: string };
const labelled = () => all<LabelRow>(`SELECT l.*, f.original_text AS text FROM ml_labels l JOIN feedback_records f ON f.id = l.feedback_id`);

let idfCache: Float32Array | null = null;
function idf() {
  if (!idfCache) idfCache = fitIdf(records().map((r) => r.text));
  return idfCache;
}

/** Cheap model on current training labels, used only to choose what to label next. */
let cache: { idf: Float32Array; models: Record<Label, Binary> } | null = null;
function quickModel() {
  if (cache) return cache;
  const tr = labelled().filter((r) => r.split === "train");
  if (tr.length < 40) return null;
  const I = idf();
  const xs = tr.map((r) => vectorise(r.text, I));
  const models = Object.fromEntries(LABELS.map((l) => [l, train(xs, tr.map((r) => !!r[l]), { l2: 1e-4, epochs: 10 })])) as Record<Label, Binary>;
  cache = { idf: I, models };
  return cache;
}

export type LabelResult = {
  label: Label; testN: number; positives: number; threshold: number; l2: number; cvF1: number;
  /** Feature set chosen by cross-validation on training data: text n-grams only, or n-grams + rule/rating signals. */
  features?: "text" | "hybrid"; cvF1Text?: number; cvF1Hybrid?: number;
  ml: Counts & { p: number; r: number; f1: number }; rules: Counts & { p: number; r: number; f1: number };
  diffCI: { lo: number; hi: number };
};
export type RunMetrics = { trainN: number; testN: number; labellers?: Record<string, number>; results: LabelResult[]; corpus?: { total: number; mosaic: number; byLabel: Record<Label, { ml: number; rules: number; mlOnly: number; rulesOnly: number }> } };

/**
 * Trains on the training labels (model settings chosen by cross-validation on training data only),
 * then evaluates ML and the keyword rules once on the frozen test labels, and scores every record.
 */
export function trainAndEvaluate(): RunMetrics {
  ensure();
  const rows = labelled();
  const tr = rows.filter((r) => r.split === "train"), te = rows.filter((r) => r.split === "test");
  if (tr.length < 20 || te.length < 20) throw new Error("Label at least 20 test and 20 training records first.");
  const I = idf();
  const recById = new Map(records().map((r) => [r.id, r]));
  const vec = (r: { feedback_id: string; text: string }, hybrid: boolean) => vectorise(r.text, I, hybrid ? extras(recById.get(r.feedback_id)!) : []);
  const X = { text: { tr: tr.map((r) => vec(r, false)), te: te.map((r) => vec(r, false)) }, hybrid: { tr: tr.map((r) => vec(r, true)), te: te.map((r) => vec(r, true)) } };
  const natural = tr.map((r) => r.picked_by === "random");
  const models = {} as Record<Label, Binary>, thresholds = {} as Record<Label, number>, feats = {} as Record<Label, "text" | "hybrid">;
  const results: LabelResult[] = [];
  for (const l of LABELS) {
    const ytr = tr.map((r) => !!r[l]);
    // Choose the feature set by cross-validation on the training labels only; the test set is not consulted.
    const selT = select(X.text.tr, ytr, natural), selH = select(X.hybrid.tr, ytr, natural);
    const f: "text" | "hybrid" = selH.cvF1 > selT.cvF1 ? "hybrid" : "text";
    const sel = f === "hybrid" ? selH : selT;
    const m = train(X[f].tr, ytr, { l2: sel.l2, seed: 5 });
    models[l] = m; thresholds[l] = sel.threshold; feats[l] = f;
    const gold = te.map((r) => !!r[l]);
    const ml = X[f].te.map((x) => score(m, x) >= sel.threshold);
    const rules = te.map((r) => ruleVerdict(recById.get(r.feedback_id)!)[l]);
    const cm = confusion(ml, gold), cr = confusion(rules, gold);
    results.push({
      label: l, testN: te.length, positives: gold.filter(Boolean).length, threshold: sel.threshold, l2: sel.l2, cvF1: sel.cvF1,
      features: f, cvF1Text: selT.cvF1, cvF1Hybrid: selH.cvF1,
      ml: { ...cm, p: precision(cm), r: recall(cm), f1: f1(cm) }, rules: { ...cr, p: precision(cr), r: recall(cr), f1: f1(cr) },
      diffCI: bootstrapDiff(ml, rules, gold),
    });
  }

  // Score every record (predictions only; the heuristic analysis is untouched).
  const all_ = [...recById.values()];
  const byLabel = Object.fromEntries(LABELS.map((l) => [l, { ml: 0, rules: 0, mlOnly: 0, rulesOnly: 0 }])) as NonNullable<RunMetrics["corpus"]>["byLabel"];
  const labellers: Record<string, number> = {};
  for (const r of rows) labellers[r.labeller] = (labellers[r.labeller] ?? 0) + 1;
  const metrics: RunMetrics = { trainN: tr.length, testN: te.length, labellers, results };
  const blob = (a: Float32Array) => new Uint8Array(a.buffer.slice(0));
  const packed = new Float32Array(LABELS.length * (DIM + 2));
  LABELS.forEach((l, i) => { packed.set(models[l].w, i * (DIM + 2)); packed[i * (DIM + 2) + DIM] = models[l].b; packed[i * (DIM + 2) + DIM + 1] = thresholds[l]; });
  tx(() => {
    const id = Number(run("INSERT INTO ml_runs (created_at, metrics_json, model, idf) VALUES (?, '{}', ?, ?)", now(), blob(packed), blob(I)).lastInsertRowid);
    run("DELETE FROM ml_predictions");
    const ins = db().prepare("INSERT INTO ml_predictions (feedback_id, run_id, relevant, question, problem) VALUES (?,?,?,?,?)");
    for (const r of all_) {
      const xt = vectorise(r.text, I), xh = vectorise(r.text, I, extras(r));
      const p = LABELS.map((l) => score(models[l], feats[l] === "hybrid" ? xh : xt));
      ins.run(r.id, id, p[0], p[1], p[2]);
      if (!r.mosaic) continue;
      const rv = ruleVerdict(r);
      LABELS.forEach((l, i) => {
        const a = p[i] >= thresholds[l], b = rv[l];
        const s = byLabel[l]; if (a) s.ml++; if (b) s.rules++; if (a && !b) s.mlOnly++; if (b && !a) s.rulesOnly++;
      });
    }
    metrics.corpus = { total: all_.length, mosaic: all_.filter((r) => r.mosaic).length, byLabel };
    run("UPDATE ml_runs SET metrics_json = ? WHERE id = ?", JSON.stringify(metrics), id);
  });
  return metrics;
}

export function latestRun(): { id: number; created_at: string; metrics: RunMetrics } | null {
  ensure();
  const r = get<{ id: number; created_at: string; metrics_json: string }>("SELECT id, created_at, metrics_json FROM ml_runs ORDER BY id DESC LIMIT 1");
  return r ? { id: r.id, created_at: r.created_at, metrics: JSON.parse(r.metrics_json) } : null;
}

/** Mosaic records the model flags but the keyword rules miss, most confident first (for analyst review). */
export function mlOnlyExamples(label: Label, limit = 12) {
  ensure();
  const run_ = latestRun();
  if (!run_) return [];
  const thr = run_.metrics.results.find((x) => x.label === label)?.threshold ?? 0.5;
  const rows = all<Rec & { p: number }>(`SELECT f.id, f.original_text AS text, 1 AS mosaic, COALESCE(f.is_irrelevant,0) AS irr, f.exclusion_reason AS excl, f.rating,
      a.sentiment, a.statements_json AS statements, p.${label} AS p
    FROM ml_predictions p JOIN feedback_records f ON f.id = p.feedback_id LEFT JOIN feedback_analyses a ON a.feedback_id = f.id
    WHERE f.competitor_product_id IS NULL AND p.${label} >= ? ORDER BY p.${label} DESC LIMIT 400`, thr);
  return rows.filter((r) => !ruleVerdict(r)[label]).slice(0, limit).map((r) => ({ id: r.id, text: r.text, p: r.p }));
}

export type { Sparse };
