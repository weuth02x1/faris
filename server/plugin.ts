import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { getIdentity } from "../cursor/identity";
import { employeeById } from "../src/directory";
import { createApi, type Actor } from "./api";
import { blockedPath, fetchSiteAllowed, header, jsonContentType, originAllowed, readBody } from "./guard";
import { clearSessionCookie, cookieValue, issueSession, readSession, sessionCookie } from "./session";

function secureRequest(req: IncomingMessage) {
  const proto = header(req.headers, "x-forwarded-proto").split(",")[0].trim();
  const origin = header(req.headers, "origin");
  return proto === "https" || origin.startsWith("https://");
}

function send(res: ServerResponse, status: number, body: unknown, cookie?: string) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "private, no-store");
  res.setHeader("x-content-type-options", "nosniff");
  if (cookie) res.setHeader("set-cookie", cookie);
  res.end(JSON.stringify(body));
}

export function handoverApi(): Plugin {
  const production = createApi(path.join(os.tmpdir(), "faris", "handover-production.json"));
  const preview = createApi(path.join(os.tmpdir(), "faris", "handover-preview.json"));
  const attach = (middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      void handle(req, res, next);
    });
  };

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = req.url ?? "";
    if (blockedPath(url)) {
      res.statusCode = 404;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.end("غير موجود");
      return;
    }
    if (!url.startsWith("/api/")) return next();
    try {
      if (req.method === "OPTIONS" || !fetchSiteAllowed(req.headers)) {
        send(res, 403, { error: "الطلب من موقع ثاني." });
        return;
      }
      const remote = req.socket.remoteAddress ?? "";
      let body: unknown;
      if (req.method === "POST") {
        if (!jsonContentType(req.headers) || !originAllowed(req.headers, remote)) {
          send(res, 403, { error: "الطلب من موقع ثاني." });
          return;
        }
        const raw = await readBody(req);
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          send(res, 400, { error: "الطلب غير مفهوم." });
          return;
        }
      } else if (req.method === "GET") {
        const origin = req.headers.origin;
        if (origin && !originAllowed(req.headers, remote)) {
          send(res, 403, { error: "الطلب من موقع ثاني." });
          return;
        }
      } else {
        send(res, 405, { error: "الطريقة غير مدعومة." });
        return;
      }

      const identity = await getIdentity(req);
      if (!identity.verified || identity.kind !== "person" || !identity.emailVerified) {
        send(res, 401, { error: "لازم تسجيل الدخول." });
        return;
      }
      const pathname = url.split("?")[0];
      const secure = secureRequest(req);
      const api = identity.stage === "preview" ? preview : production;
      let actor: Actor | null = null;
      if (pathname !== "/api/login" && pathname !== "/api/logout") {
        const employee = employeeById(readSession(cookieValue(header(req.headers, "cookie"))));
        if (!employee) {
          send(res, 401, { error: "سجل الدخول." });
          return;
        }
        actor = {
          sub: `staff:${employee.id}`,
          email: employee.email,
          name: employee.name,
          emailVerified: true,
        };
      }
      const result = await api.dispatch(req.method ?? "GET", url, body, actor);
      const sessionId = "sessionEmployeeId" in result ? result.sessionEmployeeId : undefined;
      const cookie = sessionId
        ? sessionCookie(issueSession(sessionId), secure)
        : "clearSession" in result && result.clearSession
          ? clearSessionCookie(secure)
          : undefined;
      send(res, result.status, result.body, cookie);
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === "too-large";
      if (!res.headersSent) send(res, tooLarge ? 413 : 500, { error: tooLarge ? "الطلب أكبر من اللازم." : "تعذر التنفيذ." });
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
