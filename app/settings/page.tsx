import Link from "next/link";
import { all, getSetting } from "@/lib/db";
import { createSource, deleteSourceRecords, loadSample, purgeSample, saveAiProvider, updateSource } from "@/lib/actions";
import { aiProvider } from "@/lib/analysis/engine";
import { claudeConfigured, CLAUDE_MODEL } from "@/lib/analysis/claude";
import { currentProject, hasSampleData } from "@/lib/project";
import { weights } from "@/lib/scoring";
import { Badge, Card, Field, fmtDate, Note, PageHeader, StatusBadge } from "@/components/ui";
import { AnalyzeButton } from "@/components/analyze-button";

export const metadata = { title: "Settings" };

const SOURCE_TYPES = ["csv", "excel", "marketplace_export", "support_tickets", "survey", "social_export", "manual", "interview"];
const PERMISSIONS = ["permitted", "unverified", "restricted", "not_permitted"];

async function addSource(f: FormData) {
  "use server";
  await createSource(f);
}

export default async function Settings() {
  const p = await currentProject();
  const sources = all<{ id: string; source_name: string; source_type: string; permission_status: string; terms_reference: string | null; usage_restrictions: string | null; retention_days: number | null; allow_ai_processing: number; is_sample: number; n: number; last: string | null }>(
    `SELECT s.*, (SELECT COUNT(*) FROM feedback_records f WHERE f.source_id = s.id) AS n, (SELECT MAX(created_at) FROM imports i WHERE i.source_id = s.id) AS last
     FROM feedback_sources s ORDER BY s.created_at`);
  const ai = getSetting<{ provider: string; consent: boolean }>("ai_provider", { provider: "heuristic", consent: false });
  const active = aiProvider();
  const keyPresent = claudeConfigured();
  const imports = all<{ id: string; file_name: string | null; total_rows: number; imported: number; duplicates: number; invalid: number; needs_review: number; created_at: string; source: string | null; project: string }>(
    "SELECT i.*, s.source_name AS source, p.name AS project FROM imports i LEFT JOIN feedback_sources s ON s.id = i.source_id JOIN projects p ON p.id = i.project_id ORDER BY i.created_at DESC LIMIT 20");
  const runs = all<{ id: string; status: string; provider: string; model_version: string | null; started_at: string | null; finished_at: string | null; error: string | null; stats_json: string | null; created_at: string; project: string; project_id: string }>(
    "SELECT r.*, p.name AS project FROM analysis_runs r JOIN projects p ON p.id = r.project_id ORDER BY r.created_at DESC LIMIT 15");
  const logs = all<{ id: string; action: string; entity: string | null; entity_id: string | null; detail: string | null; created_at: string }>("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 60");
  const w = weights();
  const sample = hasSampleData();

  return (
    <>
      <PageHeader title="Settings & governance" subtitle="Data sources and usage permissions, AI provider, sample data, deletion and the audit trail." />
      <div className="mb-6"><Note>Local mode: data is stored in a SQLite file on this machine (data/insightlab.db). User accounts and role-based access are not enabled in local mode — use the included Supabase migration for multi-user deployment.</Note></div>
      <div className="space-y-6">
        <Card id="sources" title="Data sources and permissions">
          <p className="mb-3 text-sm text-muted">Every record keeps its source. Only import data you have the right to use; sources marked <em>not permitted</em> cannot receive new imports. Turn off AI processing to keep a source’s text out of any external AI provider (the local heuristic is still used).</p>
          {sources.length ? (
            <div className="space-y-3">
              {sources.map((s) => (
                <details key={s.id} className="rounded border border-line">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm">
                    <span className="font-medium">{s.source_name}</span><Badge>{s.source_type}</Badge><StatusBadge status={s.permission_status} />
                    {!s.allow_ai_processing && <Badge tone="warn">no external AI</Badge>}{s.is_sample ? <Badge tone="warn">synthetic</Badge> : null}
                    <span className="ml-auto text-xs text-muted">{s.n} records · last import {fmtDate(s.last)}</span>
                  </summary>
                  <div className="grid gap-4 border-t border-line p-3 md:grid-cols-2">
                    <form action={updateSource} className="space-y-2">
                      <input type="hidden" name="id" value={s.id} />
                      <Field label="Permission status"><select name="permission_status" defaultValue={s.permission_status} className="input">{PERMISSIONS.map((x) => <option key={x}>{x}</option>)}</select></Field>
                      <Field label="Terms / licence reference"><input name="terms_reference" defaultValue={s.terms_reference ?? ""} className="input" /></Field>
                      <Field label="Usage restrictions"><input name="usage_restrictions" defaultValue={s.usage_restrictions ?? ""} className="input" /></Field>
                      <Field label="Retention (days)"><input name="retention_days" type="number" min={1} defaultValue={s.retention_days ?? ""} className="input" /></Field>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allow_ai_processing" defaultChecked={!!s.allow_ai_processing} /> Allow processing by an external AI provider</label>
                      <button className="btn-secondary">Save source</button>
                    </form>
                    <form action={deleteSourceRecords} className="space-y-2">
                      <input type="hidden" name="id" value={s.id} />
                      <div className="text-sm font-medium text-bad">Delete all records from this source</div>
                      <p className="text-xs text-muted">Permanently deletes {s.n} feedback records and their analyses. This cannot be undone. Re-run analysis afterwards.</p>
                      <Field label="Type DELETE to confirm"><input name="confirm" className="input" autoComplete="off" /></Field>
                      <button className="btn-danger">Delete records</button>
                    </form>
                  </div>
                </details>
              ))}
            </div>
          ) : <p className="text-sm text-muted">No sources yet.</p>}
          <form action={addSource} className="mt-4 grid gap-3 rounded border border-dashed border-line p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="New source name"><input name="source_name" required className="input" placeholder="e.g. Amazon review export Nov 2026" /></Field>
            <Field label="Type"><select name="source_type" className="input">{SOURCE_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Permission"><select name="permission_status" defaultValue="unverified" className="input">{PERMISSIONS.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Terms reference"><input name="terms_reference" className="input" /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allow_ai_processing" defaultChecked /> Allow processing by an external AI provider</label>
            <div className="sm:col-span-2 lg:text-right"><button className="btn-primary">Add source</button></div>
          </form>
        </Card>

        <Card id="ai" title="AI provider">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">Currently used: <Badge tone={active === "claude" ? "ai" : "neutral"}>{active === "claude" ? `Claude (${CLAUDE_MODEL})` : "Local heuristic classifier"}</Badge>
            {ai.provider === "claude" && active !== "claude" && <Badge tone="warn">Claude selected but no credentials found — falling back to heuristic</Badge>}</div>
          <p className="mb-3 text-sm text-muted">The local heuristic runs entirely on this machine and never sends data anywhere. Claude gives better classification of nuanced feedback but sends feedback text (not customer IDs) to Anthropic. Credentials are read only on the server from <code>ANTHROPIC_API_KEY</code> or an <code>ant auth login</code> profile — never entered here. {keyPresent ? "Credentials detected." : "No credentials detected."}</p>
          <form action={saveAiProvider} className="space-y-3 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="provider" value="heuristic" defaultChecked={ai.provider !== "claude"} /> Local heuristic (no data leaves this machine)</label>
            <label className="flex items-center gap-2"><input type="radio" name="provider" value="claude" defaultChecked={ai.provider === "claude"} /> Claude via the Anthropic API</label>
            <label className="flex items-start gap-2 rounded border border-line bg-subtle p-2"><input type="checkbox" name="consent" defaultChecked={ai.consent} className="mt-0.5" /> <span>I confirm Mosaic has the right to send this research data to Anthropic for processing, and that sources which must not leave the company have AI processing turned off above.</span></label>
            <button className="btn-primary">Save AI settings</button>
          </form>
        </Card>

        <Card title="Opportunity scoring">
          <p className="text-sm">Current weights: Frequency {w.F} · Severity {w.S} · Business impact {w.I} · Market gap {w.M} · Evidence confidence {w.C}. <Link className="link" href="/opportunities">Adjust on the Opportunity Radar</Link>.</p>
        </Card>

        <Card id="sample" title="Synthetic sample data">
          <p className="mb-3 text-sm text-muted">A small invented dataset (fictional brand and products, clearly flagged everywhere) to explore the workflow. It is never mixed into real reports without a warning, and can be removed completely.</p>
          <div className="flex flex-wrap gap-2">
            {!sample && <form action={loadSample}><button className="btn-secondary">Load synthetic sample data</button></form>}
            {sample && <form action={purgeSample}><button className="btn-danger">Remove all synthetic sample data</button></form>}
          </div>
        </Card>

        <Card title="Import history" pad={false}>
          {imports.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead><tr className="border-b border-line"><th className="th">Date</th><th className="th">File</th><th className="th">Source</th><th className="th">Project</th><th className="th">Rows</th><th className="th">Imported</th><th className="th">Duplicates</th><th className="th">Invalid</th><th className="th">Needs review</th></tr></thead>
            <tbody>{imports.map((i) => <tr key={i.id} className="border-b border-line last:border-0"><td className="td text-xs">{fmtDate(i.created_at)}</td><td className="td max-w-[200px] truncate">{i.file_name ?? "—"}</td><td className="td">{i.source ?? "—"}</td><td className="td text-xs">{i.project}</td><td className="td tabular-nums">{i.total_rows}</td><td className="td tabular-nums">{i.imported}</td><td className="td tabular-nums">{i.duplicates}</td><td className="td tabular-nums">{i.invalid}</td><td className="td tabular-nums">{i.needs_review}</td></tr>)}</tbody></table></div>
            : <p className="p-4 text-sm text-muted">No imports yet.</p>}
        </Card>

        <Card title="Analysis runs" pad={false}>
          {runs.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead><tr className="border-b border-line"><th className="th">Started</th><th className="th">Project</th><th className="th">Status</th><th className="th">Method</th><th className="th">Result</th></tr></thead>
            <tbody>{runs.map((r) => { const st = r.stats_json ? JSON.parse(r.stats_json) : null; return (
              <tr key={r.id} className="border-b border-line last:border-0"><td className="td text-xs">{fmtDate(r.created_at)}</td><td className="td text-xs">{r.project}</td><td className="td"><StatusBadge status={r.status} /></td><td className="td text-xs">{r.provider}{r.model_version ? ` · ${r.model_version}` : ""}</td>
                <td className="td text-xs">{r.error ? <span className="text-bad">{r.error}</span> : st ? Object.entries(st).filter(([, v]) => typeof v === "number").map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(" · ") : "—"}</td></tr>); })}</tbody></table></div>
            : <p className="p-4 text-sm text-muted">No analysis has been run yet.</p>}
          {p && runs.some((r) => r.status === "failed" && r.project_id === p.id) && <div className="border-t border-line p-3"><AnalyzeButton projectId={p.id} label="Retry analysis for current project" /></div>}
        </Card>

        <Card title="Audit log" pad={false}>
          {logs.length ? <div className="max-h-[420px] overflow-y-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-surface"><tr className="border-b border-line"><th className="th">When</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Detail</th></tr></thead>
            <tbody>{logs.map((l) => <tr key={l.id} className="border-b border-line last:border-0"><td className="td whitespace-nowrap text-xs">{fmtDate(l.created_at)}</td><td className="td font-mono text-xs">{l.action}</td><td className="td text-xs text-muted">{l.entity}{l.entity_id ? ` · ${l.entity_id}` : ""}</td><td className="td text-xs">{l.detail ?? ""}</td></tr>)}</tbody></table></div>
            : <p className="p-4 text-sm text-muted">No activity yet.</p>}
        </Card>
      </div>
    </>
  );
}
