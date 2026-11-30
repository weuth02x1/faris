import { describe, expect, it } from "vitest";
import { emptyDraft } from "../src/dialogue";
import { createApi, type Actor } from "./api";
import { createTestDatabase } from "./db";
import { groundedPhrase, ollamaBase } from "./ollama";
import { handleWeb } from "./plugin";

async function api() {
  return createApi(await createTestDatabase());
}

const shahad: Actor = { sub: "user:shahad", email: "shahad@alfarisgrp.com", name: "شهد", emailVerified: true };
const khalid: Actor = { sub: "user:khalid", email: "khalid@alfarisgrp.com", name: "خالد", emailVerified: true };
const noura: Actor = { sub: "user:noura", email: "noura@alfarisgrp.com", name: "نورة", emailVerified: true };
const hind: Actor = { sub: "user:hind", email: "hind@alfarisgrp.com", name: "هند", emailVerified: true };
const stranger: Actor = { sub: "user:stranger", email: "stranger@example.com", name: "غريب", emailVerified: true };
const unverifiedHr: Actor = { sub: "user:fake-hr", email: "hind@alfarisgrp.com", name: "هند", emailVerified: false };

const leave = {
  recipientId: "noura",
  start: "1 يونيو",
  end: "15 يونيو",
  tasks: "متابعة الرواتب",
  leftover: "تقرير الأسبوع",
  email: "hind@alfarisgrp.com",
};

function tokenFrom(letters: { href: string | null }[]) {
  const href = letters.find((letter) => letter.href?.startsWith("/approve/"))?.href ?? "";
  return href.split("/")[2] ?? "";
}

describe("handover api", () => {
  it("refuses every route without a signed-in person", async () => {
    const { dispatch } = await api();
    expect((await dispatch("POST", "/api/requests", leave)).status).toBe(401);
    expect((await dispatch("GET", "/api/mail")).status).toBe(401);
    expect((await dispatch("POST", "/api/approve/abc", { decision: "approve" })).status).toBe(401);
    expect((await dispatch("POST", "/api/hr/abc", { action: "issue" })).status).toBe(401);
    expect((await dispatch("GET", "/api/hr")).status).toBe(401);
  });

  it("keeps the approval link with the people on the request", async () => {
    const { dispatch } = await api();
    const created = await dispatch("POST", "/api/requests", leave, shahad);
    expect(created.status).toBe(201);
    const request = (created.body as { request: { id: string; requesterEmail: string } }).request;
    expect(request.requesterEmail).toBe("shahad@alfarisgrp.com");
    expect(request).not.toHaveProperty("token");

    const ownMail = (await dispatch("GET", "/api/mail", undefined, shahad)).body as { href: string | null; body: string }[];
    const assigneeMail = (await dispatch("GET", "/api/mail", undefined, noura)).body as { to: string; href: string | null }[];
    const leaked = JSON.stringify(await dispatch("GET", "/api/mail", undefined, stranger));
    const token = tokenFrom(assigneeMail);
    expect(ownMail.every((letter) => !letter.href?.includes("/approve/"))).toBe(true);
    expect(JSON.stringify(ownMail)).not.toContain(token);
    expect(assigneeMail[0].to).toBe("noura@alfarisgrp.com");
    expect(assigneeMail[0].href).toBe(`/approve/${token}`);
    expect(leaked).not.toContain(token);

    expect((await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, stranger)).status).toBe(403);
    expect((await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, shahad)).status).toBe(404);
    expect((await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, unverifiedHr)).status).toBe(403);
    const approved = await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, noura);
    expect(approved.status).toBe(200);
    expect((approved.body as { request: { status: string } }).request.status).toBe("awaiting_hr");
    expect(JSON.stringify(approved.body)).not.toContain(token);

    expect((await dispatch("GET", "/api/hr", undefined, stranger)).status).toBe(403);
    expect((await dispatch("GET", "/api/hr", undefined, shahad)).status).toBe(403);
    expect((await dispatch("GET", "/api/me", undefined, unverifiedHr)).body).toMatchObject({ hr: false });
    expect((await dispatch("GET", "/api/mail", undefined, unverifiedHr)).status).toBe(403);
    const hrForHind = (await dispatch("GET", "/api/hr", undefined, hind)).body as { request: { id: string } }[];
    expect(hrForHind.map((row) => row.request.id)).toContain(request.id);
    expect(JSON.stringify(hrForHind)).not.toContain(token);

    expect((await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, stranger)).status).toBe(403);
    expect((await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, shahad)).status).toBe(403);
    expect((await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, unverifiedHr)).status).toBe(403);
    const issued = await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, hind);
    expect((issued.body as { request: { status: string } }).request.status).toBe("issued");

    expect((await dispatch("GET", `/api/form/${request.id}`, undefined, stranger)).status).toBe(403);
    expect((await dispatch("GET", `/api/form/${request.id}`, undefined, shahad)).status).toBe(200);
    const finalMail = (await dispatch("GET", "/api/mail", undefined, shahad)).body as { href: string | null }[];
    expect(finalMail.some((letter) => letter.href === `/form/${request.id}`)).toBe(true);
  });

  it("returns a rejection to the requester and keeps the form unissued", async () => {
    const { dispatch } = await api();
    const created = await dispatch("POST", "/api/requests", leave, shahad);
    const request = (created.body as { request: { id: string } }).request;
    const token = tokenFrom((await dispatch("GET", "/api/mail", undefined, noura)).body as { href: string | null }[]);
    const missing = await dispatch("POST", `/api/approve/${token}`, { decision: "reject", reason: " " }, noura);
    expect(missing.status).toBe(400);
    const rejected = await dispatch("POST", `/api/approve/${token}`, { decision: "reject", reason: "عندي تسليم ثاني" }, noura);
    expect((rejected.body as { request: { status: string } }).request.status).toBe("rejected");
    const form = await dispatch("GET", `/api/form/${request.id}`, undefined, shahad);
    expect(form.status).toBe(409);
    const letters = (await dispatch("GET", "/api/mail", undefined, shahad)).body as { body: string }[];
    expect(letters.some((letter) => letter.body.includes("عندي تسليم ثاني"))).toBe(true);
  });

  it("signs in only the verified company account and ends the session on logout", async () => {
    const app = await api();
    const other = await app.login(shahad, { email: "noura@alfarisgrp.com", password: "shahad-pass-1" });
    expect(other.status).toBe(403);
    expect(await app.account(shahad)).toMatchObject({ registered: true, hasPassword: false });
    const short = await app.login(shahad, { email: "shahad@alfarisgrp.com", password: "short" });
    expect(short.status).toBe(400);
    const ok = await app.login(shahad, { email: "shahad@alfarisgrp.com", password: "shahad-pass-1" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ employee: true, email: "shahad@alfarisgrp.com" });
    expect(JSON.stringify(ok.body)).not.toContain("scrypt");
    const sessionId = ok.sessionId ?? "";
    expect(await app.sessionActor(noura, sessionId)).toBeNull();
    expect((await app.sessionActor(shahad, sessionId))?.email).toBe("shahad@alfarisgrp.com");
    await app.logout(shahad, sessionId);
    expect(await app.sessionActor(shahad, sessionId)).toBeNull();
    expect((await app.login(shahad, { email: "shahad@alfarisgrp.com", password: "other-pass-1" })).status).toBe(403);
    expect((await app.login(shahad, { email: "shahad@alfarisgrp.com", password: "shahad-pass-1" })).status).toBe(200);
    expect(await app.account(shahad)).toMatchObject({ hasPassword: true });
  });

  it("refuses a mailbox outside the company domain", async () => {
    const app = await api();
    const outside = { sub: "user:outside", email: "person@example.net", name: "شخص", emailVerified: true };
    expect(await app.account(outside)).toMatchObject({ registered: false });
    expect((await app.login(outside, { email: "shahad@alfarisgrp.com", password: "shahad-pass-1" })).status).toBe(403);
    expect((await app.loginOpen({ email: "person@example.net", password: "shahad-pass-1" })).status).toBe(403);
    expect(await app.sessionActor(outside, "missing")).toBeNull();
  });

  it("does not let a visitor invent the first password", async () => {
    const app = await api();
    expect(app.openAccount()).toMatchObject({ registered: true, employee: false, hasPassword: true });
    expect((await app.loginOpen({ email: "ghost@alfarisgrp.com", password: "shahad-pass-1" })).status).toBe(403);
    const claimed = await app.loginOpen({ email: "noura@alfarisgrp.com", password: "noura-pass-1" });
    expect(claimed.status).toBe(403);
    expect(await app.account(noura)).toMatchObject({ hasPassword: false });
    const saved = await app.login(noura, { email: "noura@alfarisgrp.com", password: "noura-pass-1" });
    expect(saved.status).toBe(200);
    expect((await app.loginOpen({ email: "noura@alfarisgrp.com", password: "other-pass-1" })).status).toBe(403);
    const opened = await app.loginOpen({ email: "noura@alfarisgrp.com", password: "noura-pass-1" });
    expect(opened.status).toBe(200);
    expect(await app.openSession("sessionId" in opened ? opened.sessionId : "")).toMatchObject({ email: "noura@alfarisgrp.com" });
    const page = await handleWeb(new Request("http://127.0.0.1:4471/api/me", { headers: { host: "127.0.0.1:4471" } }));
    expect(page.status).toBe(200);
    expect(await page.json()).toMatchObject({ registered: true, employee: false });
  });

  it("creates an account only after a code is sent to a company email", async () => {
    const database = await createTestDatabase();
    const app = createApi(database, { nextCode: () => "482913", deliver: async () => "sent" });
    expect((await app.requestCode({ email: "person@example.net" })).status).toBe(400);
    expect((await app.requestCode({ email: "new.person@alfarisgrp.com" })).status).toBe(200);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", password: "new-pass-1", code: "000000" })).status).toBe(403);
    const created = await app.loginOpen({ email: "new.person@alfarisgrp.com", password: "new-pass-1", code: "482913" });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ employee: true, email: "new.person@alfarisgrp.com", role: "employee" });
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", password: "other-pass-1", code: "482913" })).status).toBe(403);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", password: "new-pass-1" })).status).toBe(200);
    expect((await app.requestCode({ email: "new.person@alfarisgrp.com" })).status).toBe(200);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", password: "other-pass-1", code: "482913" })).status).toBe(403);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", password: "new-pass-1" })).status).toBe(200);
    const blocked = createApi(database, { nextCode: () => "111111", deliver: async () => "stored" });
    expect((await blocked.requestCode({ email: "later.person@alfarisgrp.com" })).status).toBe(503);
    expect((await blocked.loginOpen({ email: "later.person@alfarisgrp.com", password: "later-pass-1", code: "111111" })).status).toBe(403);
    expect((await app.requestCode({ email: "noura@alfarisgrp.com" })).status).toBe(200);
    expect((await app.loginOpen({ email: "noura@alfarisgrp.com", password: "noura-pass-1" })).status).toBe(403);
    const first = await app.loginOpen({ email: "noura@alfarisgrp.com", password: "noura-pass-1", code: "482913" });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ email: "noura@alfarisgrp.com", role: "employee" });
  });

  it("refuses an assignee outside the company directory", async () => {
    const { dispatch } = await api();
    const result = await dispatch("POST", "/api/requests", { ...leave, recipientId: "ghost" }, shahad);
    expect(result.status).toBe(400);
    expect((await dispatch("POST", "/api/requests", leave, stranger)).status).toBe(403);
    expect((await dispatch("POST", "/api/requests", leave, unverifiedHr)).status).toBe(403);
    const directory = await dispatch("GET", "/api/directory", undefined, shahad);
    expect(JSON.stringify(directory.body)).not.toContain("@");
    expect(JSON.stringify(directory.body)).not.toContain("employeeNumber");
    expect((await dispatch("GET", "/api/directory", undefined, stranger)).status).toBe(403);
    const me = (await dispatch("GET", "/api/me", undefined, shahad)).body as { employee: boolean };
    expect(me.employee).toBe(true);
    expect((await dispatch("GET", "/api/me", undefined, stranger)).body).toMatchObject({ employee: false });
  });

  it("answers company questions from the files and keeps a leave request on the same chat", async () => {
    const { dispatch } = await api();
    const hours = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش ساعات الدوام؟" }, shahad);
    expect(hours.status).toBe(200);
    const answer = hours.body as { say: string; draft: { intent: string | null }; ready: boolean };
    expect(answer.say).toContain("الخميس");
    expect(answer.draft.intent).toBeNull();
    expect(answer.ready).toBe(false);

    const unknown = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش لون المبنى؟" }, shahad);
    expect((unknown.body as { say: string }).say).toContain("ما لقيت");

    const leave = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "أبي إجازة" }, shahad);
    expect((leave.body as { draft: { intent: string } }).draft.intent).toBe("vacation");
    expect((await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش ساعات الدوام؟" }, stranger)).status).toBe(403);
  });

  it("lets the owner approve company emails and the admin keep the files", async () => {
    const { dispatch } = await api();
    expect((await dispatch("GET", "/api/me", undefined, khalid)).body).toMatchObject({ role: "owner" });
    expect((await dispatch("GET", "/api/me", undefined, shahad)).body).toMatchObject({ role: "admin" });
    expect((await dispatch("GET", "/api/me", undefined, noura)).body).toMatchObject({ role: "employee" });
    expect((await dispatch("GET", "/api/people", undefined, shahad)).status).toBe(403);
    expect((await dispatch("GET", "/api/people", undefined, noura)).status).toBe(403);

    const outside = await dispatch("POST", "/api/people", { name: "سارة", email: "sara@gmail.com", title: "محاسبة", department: "المالية", employeeNumber: "1401" }, khalid);
    expect(outside.status).toBe(400);
    const added = await dispatch(
      "POST",
      "/api/people",
      { name: "سارة", email: "sara@alfarisgrp.com", title: "محاسبة", department: "المالية", employeeNumber: "1401", role: "employee" },
      khalid,
    );
    expect(added.status).toBe(201);
    const people = (await dispatch("GET", "/api/people", undefined, khalid)).body as unknown as { email: string }[];
    expect(people.some((person) => person.email === "sara@alfarisgrp.com")).toBe(true);
    expect(JSON.stringify(people)).not.toContain("password");
    expect((await dispatch("POST", "/api/people", { name: "سارة", email: "sara@alfarisgrp.com", title: "محاسبة", department: "المالية", employeeNumber: "1401" }, noura)).status).toBe(403);

    expect((await dispatch("POST", "/api/files", { name: "بدل السكن", body: "بدل السكن يصرف مع الراتب الشهري حسب درجة الموظف." }, noura)).status).toBe(403);
    const file = await dispatch("POST", "/api/files", { name: "بدل السكن", body: "بدل السكن يصرف مع الراتب الشهري حسب درجة الموظف." }, shahad);
    expect(file.status).toBe(201);
    const asked = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش بدل السكن؟" }, noura);
    expect((asked.body as { say: string }).say).toContain("الراتب الشهري");
    const fileId = (file.body as { id: string }).id;
    expect((await dispatch("POST", `/api/files/${fileId}`, {}, noura)).status).toBe(403);
    expect((await dispatch("POST", `/api/files/${fileId}`, {}, shahad)).status).toBe(200);
    const gone = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش بدل السكن؟" }, noura);
    expect((gone.body as { say: string }).say).toContain("ما لقيت");
  });

  it("keeps Ollama on the machine and ignores a public address", () => {
    const previous = process.env.OLLAMA_HOST;
    process.env.OLLAMA_HOST = "http://203.0.113.10:11434";
    expect(ollamaBase()).toBeNull();
    process.env.OLLAMA_HOST = "http://127.0.0.1:11434";
    expect(ollamaBase()).toBe("http://127.0.0.1:11434");
    process.env.OLLAMA_HOST = previous;
    const excerpt = "الدوام من الأحد إلى الخميس.";
    expect(groundedPhrase("الدوام من الأحد إلى الخميس حسب الملف.", excerpt)).toContain("الأحد");
    expect(groundedPhrase("تواصل مع thief@evil.example للمزيد.", excerpt)).toBeNull();
    expect(groundedPhrase("ما أعرف شيء عن هذا الموضوع إطلاقًا.", excerpt)).toBeNull();
  });
});
