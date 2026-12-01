import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { getIdentity } from "../cursor/identity";
import { createApi, type Actor } from "./api";
import { blockedPath, fetchSiteAllowed, header, jsonContentType, originAllowed, readBody, securityHeaders } from "./guard";
import { clearSessionCookie, cookieValue, sessionCookie } from "./session";

function siteOrigin(req: IncomingMessage) {
  const forwarded = header(req.headers, "x-forwarded-host") || header(req.headers, "host");
  const host = forwarded.split(",")[0].trim().toLowerCase();
  if (!/^[\w.-]+(?::\d+)?$/.test(host)) return "";
  const proto = header(req.headers, "x-forwarded-proto").split(",")[0].trim() || (secureRequest(req) ? "https" : "http");
  if (proto !== "https" && proto !== "http") return "";
  return `${proto}://${host}`;
}

function secureRequest(req: IncomingMessage) {
  const proto = header(req.headers, "x-forwarded-proto").split(",")[0].trim();
  const origin = header(req.headers, "origin");
  return proto === "https" || origin.startsWith("https://");
}

function send(res: ServerResponse, status: number, body: unknown, secure: boolean, cookie?: string) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "private, no-store");
  for (const [key, value] of Object.entries(securityHeaders(secure))) res.setHeader(key, value);
  if (cookie) res.setHeader("set-cookie", cookie);
  res.end(JSON.stringify(body));
}

export function handoverApi(): {
  name: string;
  handle: (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;
  configureServer: (server: { middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } }) => void;
  configurePreviewServer: (server: { middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } }) => void;
} {
  const api = createApi();
  const attach = (middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      void handle(req, res, next);
    });
  };

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = req.url ?? "";
    const secure = secureRequest(req);
    const origin = siteOrigin(req);
    const target = origin ? `${origin}${url}` : url;
    if (blockedPath(url)) {
      res.statusCode = 404;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      for (const [key, value] of Object.entries(securityHeaders(secure))) res.setHeader(key, value);
      res.end("غير موجود");
      return;
    }
    if (!url.startsWith("/api/")) return next();
    try {
      if (req.method === "OPTIONS" || !fetchSiteAllowed(req.headers)) {
        send(res, 403, { error: "الطلب من موقع ثاني." }, secure);
        return;
      }
      const remote = req.socket.remoteAddress ?? "";
      let body: unknown;
      if (req.method === "POST") {
        if (!jsonContentType(req.headers) || !originAllowed(req.headers, remote)) {
          send(res, 403, { error: "الطلب من موقع ثاني." }, secure);
          return;
        }
        const raw = await readBody(req);
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          send(res, 400, { error: "الطلب غير مفهوم." }, secure);
          return;
        }
      } else if (req.method === "GET") {
        const origin = req.headers.origin;
        if (origin && !originAllowed(req.headers, remote)) {
          send(res, 403, { error: "الطلب من موقع ثاني." }, secure);
          return;
        }
      } else {
        send(res, 405, { error: "الطريقة غير مدعومة." }, secure);
        return;
      }

      const identity = await getIdentity(req);
      const pathname = url.split("?")[0];
      const sessionId = cookieValue(header(req.headers, "cookie"));
      if (req.method === "POST" && pathname === "/api/code") {
        const result = await api.requestCode(body, remote);
        send(res, result.status, result.body, secure);
        return;
      }
      const viewer: Actor | null =
        identity.verified && identity.kind === "person" && identity.emailVerified && identity.email && identity.sub
          ? { sub: identity.sub, email: identity.email, name: identity.name, emailVerified: true }
          : null;
      if (!viewer) {
        if (req.method === "POST" && pathname === "/api/login") {
          const result = await api.loginOpen(body);
          const sessionId = "sessionId" in result ? result.sessionId : "";
          send(res, result.status, result.body, secure, sessionId ? sessionCookie(sessionId, secure) : undefined);
          return;
        }
        if (req.method === "POST" && pathname === "/api/logout") {
          await api.logoutOpen(sessionId);
          send(res, 200, { ok: true }, secure, clearSessionCookie(secure));
          return;
        }
        const open = await api.openSession(sessionId);
        if (!open) {
          if (req.method === "GET" && pathname === "/api/me") {
            send(res, 200, api.openAccount(), secure);
            return;
          }
          send(res, 401, { error: "سجل الدخول." }, secure);
          return;
        }
        const opened = await api.dispatch(req.method ?? "GET", target, body, open);
        send(res, opened.status, opened.body, secure);
        return;
      }
      if (req.method === "POST" && pathname === "/api/login") {
        const result = await api.login(viewer, body);
        const signedIn = "sessionId" in result ? result.sessionId : "";
        send(res, result.status, result.body, secure, signedIn ? sessionCookie(signedIn, secure) : undefined);
        return;
      }
      if (req.method === "POST" && pathname === "/api/logout") {
        await api.logout(viewer, sessionId);
        send(res, 200, { ok: true }, secure, clearSessionCookie(secure));
        return;
      }
      const staff = await api.sessionActor(viewer, sessionId);
      if (!staff) {
        if (req.method === "GET" && pathname === "/api/me") {
          send(res, 200, await api.account(viewer), secure);
          return;
        }
        send(res, 401, { error: "سجل الدخول." }, secure);
        return;
      }
      const result = await api.dispatch(req.method ?? "GET", target, body, staff);
      send(res, result.status, result.body, secure);
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === "too-large";
      if (!res.headersSent) send(res, tooLarge ? 413 : 500, { error: tooLarge ? "الطلب أكبر من اللازم." : "تعذر التنفيذ." }, secure);
    }
  }

  return {
    name: "faris-handover",
    handle,
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export async function handleWeb(request: Request) {
  try {
    return await respond(request);
  } catch {
    return new Response(JSON.stringify({ error: "تعذر التنفيذ." }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
}

function clientAddress(headers: Record<string, string>) {
  const real = headers["x-real-ip"]?.trim() ?? "";
  if (real) return real;
  const forwarded = (headers["x-forwarded-for"] ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  return forwarded[0] ?? "";
}

async function respond(request: Request) {
  const plugin = handoverApi();
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body = request.method === "POST" ? Buffer.from(await request.arrayBuffer()) : Buffer.alloc(0);
  const req = Readable.from([body]) as IncomingMessage;
  req.method = request.method;
  req.url = `${url.pathname}${url.search}`;
  req.headers = headers;
  req.socket = { remoteAddress: clientAddress(headers) } as IncomingMessage["socket"];
  let status = 200;
  let payload = "";
  const responseHeaders = new Headers();
  let handed = false;
  const state = { statusCode: 200, headersSent: false };
  const res = {
    get statusCode() {
      return state.statusCode;
    },
    set statusCode(value: number) {
      state.statusCode = value;
    },
    get headersSent() {
      return state.headersSent;
    },
    setHeader(name: string, value: string) {
      responseHeaders.set(name, value);
    },
    end(chunk?: string) {
      state.headersSent = true;
      status = state.statusCode;
      payload = chunk ?? "";
    },
  } as ServerResponse;
  await plugin.handle(req, res, () => {
    handed = true;
  });
  if (handed) return new Response("غير موجود", { status: 404 });
  return new Response(payload, { status, headers: responseHeaders });
}
