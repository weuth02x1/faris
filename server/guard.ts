import type { IncomingHttpHeaders } from "node:http";

const MAX_BODY = 16_384;

export function header(headers: IncomingHttpHeaders, name: string) {
  const value = headers[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function isLoopback(address: string) {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function isInternalHost(host: string) {
  const name = host.split(":")[0];
  return name === "localhost" || name === "127.0.0.1" || name === "::1";
}

export function originAllowed(headers: IncomingHttpHeaders, remoteAddress = "") {
  const origin = header(headers, "origin");
  if (!origin) return false;
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = header(headers, "host");
  if (host && originHost === host) return true;
  const forwarded = header(headers, "x-forwarded-host").split(",")[0].trim();
  if (!forwarded || originHost !== forwarded) return false;
  return isLoopback(remoteAddress) || isInternalHost(host);
}

export function fetchSiteAllowed(headers: IncomingHttpHeaders) {
  const site = header(headers, "sec-fetch-site");
  if (!site) return true;
  return site === "same-origin" || site === "none";
}

export function jsonContentType(headers: IncomingHttpHeaders) {
  return header(headers, "content-type").split(";")[0].trim().toLowerCase() === "application/json";
}

export function blockedPath(url: string) {
  const path = url.split("?")[0];
  return (
    path === "/data/handover.json" ||
    path.startsWith("/data/") ||
    path.endsWith("/handover.json") ||
    path === "/ollama" ||
    path.startsWith("/ollama/") ||
    path.startsWith("/api/ollama/") ||
    path === "/api/tags"
  );
}

export function securityHeaders(secure: boolean) {
  const headers: Record<string, string> = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-frame-options": "DENY",
  };
  if (secure) headers["strict-transport-security"] = "max-age=31536000";
  return headers;
}

export function readBody(req: import("node:http").IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("too-large"));
        req.destroy();
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
