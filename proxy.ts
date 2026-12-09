import { NextResponse, type NextRequest } from "next/server";

/**
 * Hosted demo gate: HTTP Basic auth when INSIGHTLAB_PASSWORD is set (any username).
 * Locally the variable is unset and nothing changes.
 */
export function proxy(req: NextRequest) {
  const pass = process.env.INSIGHTLAB_PASSWORD;
  if (!pass) return NextResponse.next();
  const h = req.headers.get("authorization") ?? "";
  if (h.startsWith("Basic ")) {
    const decoded = atob(h.slice(6));
    const given = decoded.slice(decoded.indexOf(":") + 1);
    if (given.length === pass.length && crypto.subtle && timingSafe(given, pass)) return NextResponse.next();
  }
  return new NextResponse("InsightLab demo — password required.", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="InsightLab demo", charset="UTF-8"' } });
}

function timingSafe(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
