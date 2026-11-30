import type { IncomingHttpHeaders } from "node:http";
import { describe, expect, it } from "vitest";
import { blockedPath, fetchSiteAllowed, jsonContentType, originAllowed, securityHeaders } from "./guard";

function headers(values: Record<string, string>): IncomingHttpHeaders {
  return values;
}

describe("request guards", () => {
  it("accepts a same-host origin and rejects another site", () => {
    expect(originAllowed(headers({ origin: "http://127.0.0.1:4471", host: "127.0.0.1:4471" }))).toBe(true);
    expect(originAllowed(headers({ origin: "https://evil.example", host: "127.0.0.1:4471" }))).toBe(false);
    expect(originAllowed(headers({ host: "127.0.0.1:4471" }))).toBe(false);
    expect(
      originAllowed(
        headers({ origin: "https://evil.example", host: "faris.example", "x-forwarded-host": "evil.example" }),
        "203.0.113.8",
      ),
    ).toBe(false);
    expect(
      originAllowed(
        headers({ origin: "https://faris.example", host: "127.0.0.1:4471", "x-forwarded-host": "faris.example" }),
        "127.0.0.1",
      ),
    ).toBe(true);
  });

  it("rejects cross-site fetches and non-json posts", () => {
    expect(fetchSiteAllowed(headers({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(fetchSiteAllowed(headers({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(jsonContentType(headers({ "content-type": "application/json; charset=utf-8" }))).toBe(true);
    expect(jsonContentType(headers({ "content-type": "text/plain" }))).toBe(false);
  });

  it("hides the handover file and the local model port", () => {
    expect(blockedPath("/data/handover.json")).toBe(true);
    expect(blockedPath("/data/handover.json?x=1")).toBe(true);
    expect(blockedPath("/ollama")).toBe(true);
    expect(blockedPath("/api/ollama/chat")).toBe(true);
    expect(blockedPath("/api/tags")).toBe(true);
    expect(blockedPath("/api/mail")).toBe(false);
    expect(blockedPath("/api/chat")).toBe(false);
    expect(blockedPath("/api/ollama")).toBe(false);
  });

  it("sends HTTPS locking only on a secure request", () => {
    expect(securityHeaders(true)["strict-transport-security"]).toContain("max-age=");
    expect(securityHeaders(false)["strict-transport-security"]).toBeUndefined();
  });
});
