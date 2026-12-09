import { NextResponse } from "next/server";
import { all } from "@/lib/db";

export async function GET(req: Request) {
  const project = new URL(req.url).searchParams.get("project_id");
  if (!project) return NextResponse.json({ error: "project_id is required" }, { status: 400 });
  const rows = all("SELECT id, title, topic, customer_need, frequency, distinct_customers, distinct_interviews, severity, severity_override, evidence_strength, emerging, status FROM problem_clusters WHERE project_id = ? ORDER BY frequency DESC", project);
  return NextResponse.json(rows);
}
