import "server-only";
import { all, get, getSetting } from "./db";

export type Weights = { F: number; S: number; I: number; M: number; C: number };
export type Inputs = { f: number; s: number; i: number; m: number; c: number };

export const DEFAULT_WEIGHTS: Weights = { F: 0.3, S: 0.25, I: 0.2, M: 0.15, C: 0.1 };

export function weights(): Weights {
  const w = getSetting<Weights>("score_weights", DEFAULT_WEIGHTS);
  const sum = w.F + w.S + w.I + w.M + w.C || 1;
  return { F: w.F / sum, S: w.S / sum, I: w.I / sum, M: w.M / sum, C: w.C / sum };
}

/** O = wF·F + wS·S + wI·I + wM·M + wC·C — a transparent prioritisation heuristic, not a revenue prediction. */
export function score(x: Inputs, w: Weights = weights()) {
  const parts = { F: w.F * x.f, S: w.S * x.s, I: w.I * x.i, M: w.M * x.m, C: w.C * x.c };
  return { total: Math.round((parts.F + parts.S + parts.I + parts.M + parts.C) * 10) / 10, parts };
}

/** Derive default inputs for a problem cluster; analysts can override every value. */
export function suggestInputs(clusterId: string) {
  const c = get<{ project_id: string; frequency: number; severity: number; severity_override: number | null; evidence_strength: number }>(
    "SELECT project_id, frequency, severity, severity_override, evidence_strength FROM problem_clusters WHERE id = ?", clusterId);
  if (!c) throw new Error("Problem cluster not found");
  const max = get<{ m: number }>("SELECT MAX(frequency) AS m FROM problem_clusters WHERE project_id = ? AND status != 'rejected'", c.project_id)?.m || 1;
  const ev = all<{ rating: number | null; needs_json: string | null }>(
    `SELECT f.rating, a.needs_json FROM evidence_links e
     LEFT JOIN feedback_records f ON f.id = e.feedback_id
     LEFT JOIN feedback_analyses a ON (a.feedback_id = e.feedback_id OR a.interview_response_id = e.interview_response_id)
     WHERE e.cluster_id = ?`, clusterId);
  const hurt = ev.filter((e) => (e.rating != null && e.rating <= 2) || (e.needs_json && JSON.parse(e.needs_json).churn)).length;
  const share = ev.length ? hurt / ev.length : 0;
  const f = Math.round((100 * c.frequency) / max);
  const s = c.severity_override ?? c.severity;
  const i = Math.round(30 + 70 * share);
  const m = 50;
  const cc = c.evidence_strength;
  return {
    inputs: { f, s, i, m, c: cc },
    notes: {
      f: `${c.frequency} supporting records/interviews, relative to the most frequent active problem in this project (${max}).`,
      s: c.severity_override != null ? "Analyst-set severity." : "Average heuristic severity of the supporting statements (consequences and language).",
      i: `${hurt} of ${ev.length} supporting records show a low rating (≤2) or a churn signal (stopped, returned, switched).`,
      m: "Analyst estimate — default 50 until market or competitor evidence is reviewed.",
      c: "Evidence strength: volume, source diversity and direct-interview support.",
    },
  };
}
