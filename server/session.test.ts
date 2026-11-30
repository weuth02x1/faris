import { afterEach, describe, expect, it } from "vitest";
import { issueSession, passwordOk, readSession, safeEqual } from "./session";

const previous = {
  password: process.env.FARIS_STAFF_PASSWORD,
  app: process.env.CURSOR_APP_ID,
};

afterEach(() => {
  if (previous.password === undefined) delete process.env.FARIS_STAFF_PASSWORD;
  else process.env.FARIS_STAFF_PASSWORD = previous.password;
  if (previous.app === undefined) delete process.env.CURSOR_APP_ID;
  else process.env.CURSOR_APP_ID = previous.app;
});

describe("staff session", () => {
  it("accepts the configured company password only", () => {
    process.env.FARIS_STAFF_PASSWORD = "company-secret-1";
    process.env.CURSOR_APP_ID = "app";
    expect(passwordOk("company-secret-1")).toBe("ok");
    expect(passwordOk("other-password")).toBe("bad");
    expect(safeEqual("a", "a")).toBe(true);
    expect(safeEqual("a", "b")).toBe(false);
  });

  it("refuses login in production when the password is not set", () => {
    delete process.env.FARIS_STAFF_PASSWORD;
    process.env.CURSOR_APP_ID = "app";
    expect(passwordOk("company-secret-1")).toBe("missing");
  });

  it("round-trips a staff session", () => {
    delete process.env.CURSOR_APP_ID;
    const token = issueSession("shahad");
    expect(readSession(token)).toBe("shahad");
    expect(readSession(`${token}x`)).toBe("");
    expect(readSession("hind.1.bad")).toBe("");
  });
});
