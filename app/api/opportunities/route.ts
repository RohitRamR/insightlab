import { NextResponse } from "next/server";
import { all } from "@/lib/db";

export async function GET(req: Request) {
  const project = new URL(req.url).searchParams.get("project_id");
  if (!project) return NextResponse.json({ error: "project_id is required" }, { status: 400 });
  return NextResponse.json(all("SELECT * FROM opportunities WHERE project_id = ? ORDER BY score DESC", project));
}
