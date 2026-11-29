import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { getIdentity } from "../cursor/identity";
import { createApi, type Actor } from "./api";
import { blockedPath, fetchSiteAllowed, jsonContentType, originAllowed, readBody } from "./guard";

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "private, no-store");
  res.setHeader("x-content-type-options", "nosniff");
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
      if (!identity.verified || identity.kind !== "person") {
        send(res, 401, { error: "لازم تسجيل الدخول." });
        return;
      }
      if (!identity.email || identity.emailVerified !== true) {
        send(res, 401, { error: "الإيميل غير موثّق." });
        return;
      }
      const actor: Actor = {
        sub: identity.sub,
        email: identity.email,
        name: identity.name,
        emailVerified: true,
      };
      const api = identity.stage === "preview" ? preview : production;
      const result = await api.dispatch(req.method ?? "GET", url, body, actor);
      send(res, result.status, result.body);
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
