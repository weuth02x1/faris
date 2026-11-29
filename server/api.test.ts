import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApi } from "./api";

const files: string[] = [];

function api() {
  const file = path.join(os.tmpdir(), `faris-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  files.push(file);
  return createApi(file);
}

afterEach(() => {
  for (const file of files.splice(0)) fs.rmSync(file, { force: true });
});

const leave = {
  recipientId: "noura",
  start: "1 يونيو",
  end: "15 يونيو",
  tasks: "متابعة الرواتب",
  leftover: "تقرير الأسبوع",
};

describe("handover api", () => {
  it("sends the leave to the employee email, then HR issues the form", async () => {
    const { dispatch } = api();
    const created = await dispatch("POST", "/api/requests", leave);
    expect(created.status).toBe(201);
    const request = (created.body as { request: { id: string; token: string } }).request;

    const mail = await dispatch("GET", "/api/mail");
    const letters = mail.body as { to: string; href: string | null }[];
    expect(letters[0].to).toBe("noura@alfarisgrp.com");
    expect(letters[0].href).toBe(`/approve/${request.token}`);

    const approved = await dispatch("POST", `/api/approve/${request.token}`, { decision: "approve" });
    expect(approved.status).toBe(200);
    expect((approved.body as { request: { status: string } }).request.status).toBe("awaiting_hr");

    const after = (await dispatch("GET", "/api/mail")).body as { to: string }[];
    expect(after.map((item) => item.to)).toContain("shahad@alfarisgrp.com");
    expect(after.map((item) => item.to)).toContain("hind@alfarisgrp.com");

    const issued = await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" });
    expect((issued.body as { request: { status: string } }).request.status).toBe("issued");

    const form = await dispatch("GET", `/api/form/${request.id}`);
    expect(form.status).toBe(200);
    const finalMail = (await dispatch("GET", "/api/mail")).body as { to: string; href: string | null }[];
    expect(finalMail.filter((item) => item.href === `/form/${request.id}`).map((item) => item.to).sort()).toEqual([
      "khalid@alfarisgrp.com",
      "noura@alfarisgrp.com",
      "shahad@alfarisgrp.com",
    ]);
  });

  it("returns a rejection to the requester and keeps the form unissued", async () => {
    const { dispatch } = api();
    const created = await dispatch("POST", "/api/requests", leave);
    const request = (created.body as { request: { token: string; id: string } }).request;
    const missing = await dispatch("POST", `/api/approve/${request.token}`, { decision: "reject", reason: " " });
    expect(missing.status).toBe(400);
    const rejected = await dispatch("POST", `/api/approve/${request.token}`, { decision: "reject", reason: "عندي تسليم ثاني" });
    expect((rejected.body as { request: { status: string } }).request.status).toBe("rejected");
    const form = await dispatch("GET", `/api/form/${request.id}`);
    expect(form.status).toBe(409);
    const letters = (await dispatch("GET", "/api/mail")).body as { to: string; body: string }[];
    expect(letters[0].to).toBe("shahad@alfarisgrp.com");
    expect(letters[0].body).toContain("عندي تسليم ثاني");
  });

  it("refuses an assignee outside the company directory", async () => {
    const { dispatch } = api();
    const result = await dispatch("POST", "/api/requests", { ...leave, recipientId: "ghost" });
    expect(result.status).toBe(400);
  });
});
