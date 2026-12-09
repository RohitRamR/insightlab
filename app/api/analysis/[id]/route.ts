import { NextResponse } from "next/server";
import { get } from "@/lib/db";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = get<{ id: string; status: string; error: string | null; stats_json: string | null; provider: string; model_version: string; started_at: string; finished_at: string }>("SELECT * FROM analysis_runs WHERE id = ?", id);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ...r, stats: r.stats_json ? JSON.parse(r.stats_json) : null });
}
