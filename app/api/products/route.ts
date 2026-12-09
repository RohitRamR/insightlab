import { NextResponse } from "next/server";
import { all } from "@/lib/db";

export async function GET(req: Request) {
  const brand = new URL(req.url).searchParams.get("brand_id");
  return NextResponse.json(brand ? all("SELECT * FROM products WHERE brand_id = ? ORDER BY name", brand) : all("SELECT * FROM products ORDER BY name"));
}
