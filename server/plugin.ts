import type { Plugin } from "vite";
import { createApi } from "./api";

function readBody(req: import("node:http").IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function handoverApi(): Plugin {
  const api = createApi();
  const attach = (middlewares: { use: (handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use(async (req, res, next) => {
      const url = req.url ?? "";
      if (!url.startsWith("/api/")) return next();
      const raw = req.method === "POST" ? await readBody(req) : "";
      let body: unknown = undefined;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          res.statusCode = 400;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "الطلب غير مفهوم." }));
          return;
        }
      }
      const result = await api.dispatch(req.method ?? "GET", url, body);
      res.statusCode = result.status;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify(result.body));
    });
  };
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
