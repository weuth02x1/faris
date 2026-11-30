import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { getIdentity } from "../cursor/identity";
import { createApi, type Actor } from "./api";
import { blockedPath, fetchSiteAllowed, header, jsonContentType, originAllowed, readBody, securityHeaders } from "./guard";
import { clearSessionCookie, cookieValue, sessionCookie } from "./session";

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

export function handoverApi(): Plugin {
  const api = createApi();
  const attach = (middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      void handle(req, res, next);
    });
  };

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = req.url ?? "";
    const secure = secureRequest(req);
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
      if (!identity.verified || identity.kind !== "person" || !identity.emailVerified || !identity.email || !identity.sub) {
        send(res, 401, { error: "لازم تسجيل الدخول." }, secure);
        return;
      }
      const pathname = url.split("?")[0];
      const viewer: Actor = {
        sub: identity.sub,
        email: identity.email,
        name: identity.name,
        emailVerified: true,
      };
      const sessionId = cookieValue(header(req.headers, "cookie"));
      if (req.method === "POST" && pathname === "/api/login") {
        const result = await api.login(viewer, body);
        send(res, result.status, result.body, secure, result.sessionId ? sessionCookie(result.sessionId, secure) : undefined);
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
      const result = await api.dispatch(req.method ?? "GET", url, body, staff);
      send(res, result.status, result.body, secure);
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === "too-large";
      if (!res.headersSent) send(res, tooLarge ? 413 : 500, { error: tooLarge ? "الطلب أكبر من اللازم." : "تعذر التنفيذ." }, secure);
    }
  }

  return {
    name: "faris-handover",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}
