import { NextResponse } from "next/server";
import { z } from "zod";
import { get } from "@/lib/db";
import { startAnalysis } from "@/lib/analysis/engine";

const Body = z.object({ project_id: z.string(), analysis_modules: z.array(z.string()).optional() });

/** POST /api/analysis — validates, creates an analysis job and returns its id immediately. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues }, { status: 400 });
  if (!get("SELECT id FROM projects WHERE id = ?", parsed.data.project_id)) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const id = startAnalysis(parsed.data.project_id);
  return NextResponse.json({ id, status: "queued" }, { status: 202 });
}
