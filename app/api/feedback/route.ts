import { NextResponse } from "next/server";
import { all } from "@/lib/db";
import { feedbackWhere, FEEDBACK_FROM } from "@/lib/project";

/** GET /api/feedback?project_id=…&sentiment=…&topic=…&q=… — filtered evidence search. */
export async function GET(req: Request) {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  if (!sp.project_id) return NextResponse.json({ error: "project_id is required" }, { status: 400 });
  const w = feedbackWhere(sp.project_id, sp);
  const rows = all(`SELECT f.id, f.original_text, f.rating, f.feedback_date, f.evidence_type, s.source_name, p.name AS product, a.sentiment, a.aspects_json ${FEEDBACK_FROM} WHERE ${w.sql} ORDER BY f.feedback_date DESC LIMIT 500`, ...w.params);
  return NextResponse.json({ count: rows.length, records: rows });
}
