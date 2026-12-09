import * as XLSX from "xlsx";
import { get } from "@/lib/db";
import type { Snapshot } from "@/lib/reports";

/** GET /api/reports/:id/export?format=csv|xlsx — problems, opportunities and evidence appendix. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const format = new URL(req.url).searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const r = get<{ title: string; snapshot_json: string }>("SELECT title, snapshot_json FROM reports WHERE id = ?", id);
  if (!r) return new Response("Not found", { status: 404 });
  const s = JSON.parse(r.snapshot_json) as Snapshot;
  const problems = s.problems.map((p) => ({ problem: p.title, customer_need: p.need ?? "", supporting_records: p.frequency, distinct_customers: p.customers, interviews: p.interviews, severity: p.severity, evidence_strength: p.strength, status: p.status, emerging: p.emerging ? "yes" : "no" }));
  const opps = s.opportunities.map((o) => ({ opportunity: o.title, problem: o.problem, category: o.category, score: o.score, F: o.f, S: o.s, I: o.i, M: o.m, C: o.c, status: o.status, owner: o.owner ?? "", validation_experiment: o.validation_experiment ?? "" }));
  const evidence = s.appendix.flatMap((a) => a.items.map((e) => ({ problem: a.problem, excerpt: e.excerpt, source: e.source, evidence_type: e.type, product: e.product ?? "", date: e.date ?? "", rating: e.rating ?? "", record_id: e.id })));
  const meta = [{ report: s.meta.title, generated_at: s.meta.generated_at, data_cutoff: s.meta.data_cutoff, method: s.meta.method, contains_synthetic_sample_data: s.meta.contains_sample ? "YES" : "no" }];
  const safe = r.title.replace(/[^a-z0-9]+/gi, "-").slice(0, 60);
  if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(meta), "About");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(problems), "Problems");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(opps), "Opportunities");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(evidence), "Evidence");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${safe}.xlsx"` } });
  }
  const sheet = XLSX.utils.json_to_sheet([...problems.map((p) => ({ section: "problem", ...p })), ...opps.map((o) => ({ section: "opportunity", ...o })), ...evidence.map((e) => ({ section: "evidence", ...e }))]);
  const csv = XLSX.utils.sheet_to_csv(sheet);
  return new Response(`﻿${csv}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${safe}.csv"` } });
}
