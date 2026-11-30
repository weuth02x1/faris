import { describe, expect, it } from "vitest";
import { clearSessionCookie, cookieValue, sessionCookie } from "./session";

describe("session cookie", () => {
  it("reads the staff cookie and clears it", () => {
    const header = sessionCookie("abc", false);
    expect(cookieValue(header)).toBe("abc");
    expect(header).toContain("HttpOnly");
    expect(clearSessionCookie(true)).toContain("Max-Age=0");
    expect(cookieValue("")).toBe("");
  });
});
