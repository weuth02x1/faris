import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

const API = process.env.API_URL || "http://127.0.0.1:4481";

async function forward(request: NextRequest, path: string[]) {
  const jar = await cookies();
  const token = jar.get("faris_onprem")?.value;
  const headers = new Headers();
  headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${API}/${path.join("/")}`, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  const issued = path.join("/") === "auth/login" && response.ok ? payload.token : undefined;
  if (issued) delete payload.token;
  const next = NextResponse.json(payload, { status: response.status });
  if (issued) {
    next.cookies.set("faris_onprem", issued, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
  }
  if (path.join("/") === "auth/logout") next.cookies.delete("faris_onprem");
  return next;
}

export function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return context.params.then(({ path }) => forward(request, path));
}

export function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return context.params.then(({ path }) => forward(request, path));
}
