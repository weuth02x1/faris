import http from "node:http";
import { readFileSync } from "node:fs";

const token = (process.env.OLLAMA_TOKEN || readFileSync(process.env.OLLAMA_TOKEN_FILE || "", "utf8")).trim();
const upstream = "http://127.0.0.1:11434";

if (!token) {
  console.error("missing token");
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const path = (req.url || "").split("?")[0];
  const allowed = (req.method === "GET" && path === "/api/tags") || (req.method === "POST" && path === "/api/chat");
  if (!allowed || req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401);
    res.end();
    return;
  }
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > 100_000) {
      res.writeHead(413);
      res.end();
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    fetch(`${upstream}${path}`, {
      method: req.method,
      headers: req.method === "POST" ? { "content-type": "application/json" } : {},
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    })
      .then(async (upstreamResponse) => {
        const body = Buffer.from(await upstreamResponse.arrayBuffer());
        res.writeHead(upstreamResponse.status, { "content-type": upstreamResponse.headers.get("content-type") || "application/json" });
        res.end(body);
      })
      .catch(() => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
  });
});

server.listen(11435, "127.0.0.1");
