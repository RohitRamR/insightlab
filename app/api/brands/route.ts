import { NextResponse } from "next/server";
import { z } from "zod";
import { all, audit, insert, now, uid, WORKSPACE_ID } from "@/lib/db";

export async function GET() {
  return NextResponse.json(all("SELECT * FROM brands WHERE archived = 0 ORDER BY name"));
}
export async function POST(req: Request) {
  const b = z.object({ name: z.string().min(1).max(120), description: z.string().max(2000).optional(), category: z.string().max(120).optional() }).safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: b.error.issues }, { status: 400 });
  const id = uid("brand");
  insert("brands", { id, workspace_id: WORKSPACE_ID, name: b.data.name, description: b.data.description ?? null, category: b.data.category ?? null, created_at: now() });
  audit("brand.created", "brand", id, b.data.name);
  return NextResponse.json({ id }, { status: 201 });
}
