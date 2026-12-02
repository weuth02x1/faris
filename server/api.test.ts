import { describe, expect, it } from "vitest";
import { emptyDraft } from "../src/dialogue";
import { createApi, type Actor } from "./api";
import { companyAnswer } from "./profile";
import { createTestDatabase, type Database } from "./db";
import { groundedPhrase, isEcho, ollamaBase, singleReply } from "./ollama";
import { handleWeb } from "./plugin";

async function seed(database: Database) {
  await database.query(
    `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role)
     values
      ('owner', 'مالك', 'owner@alfarisgrp.com', '1', 'مالك', 'الإدارة', null, false, 'owner'),
      ('admin', 'مشرف', 'admin@alfarisgrp.com', '2', 'مشرف', 'الإدارة', 'owner', false, 'admin'),
      ('staff', 'موظف', 'staff@alfarisgrp.com', '3', 'موظف', 'العمل', 'owner', false, 'employee'),
      ('hr', 'موارد', 'hr@alfarisgrp.com', '4', 'موارد', 'الموارد', 'owner', true, 'admin')`,
  );
  await database.query("insert into company_files (id, name, body) values ('hours', 'ساعات الدوام', 'الدوام من الأحد إلى الخميس.')");
}

async function api() {
  const database = await createTestDatabase();
  await seed(database);
  return createApi(database);
}

const admin: Actor = { sub: "user:admin", email: "admin@alfarisgrp.com", name: "مشرف", emailVerified: true };
const owner: Actor = { sub: "user:owner", email: "owner@alfarisgrp.com", name: "مالك", emailVerified: true };
const staff: Actor = { sub: "user:staff", email: "staff@alfarisgrp.com", name: "موظف", emailVerified: true };
const hr: Actor = { sub: "user:hr", email: "hr@alfarisgrp.com", name: "موارد", emailVerified: true };
const stranger: Actor = { sub: "user:stranger", email: "stranger@example.com", name: "غريب", emailVerified: true };
const unverifiedHr: Actor = { sub: "user:fake-hr", email: "hr@alfarisgrp.com", name: "موارد", emailVerified: false };

const leave = {
  recipientId: "staff",
  start: "1 يونيو",
  end: "15 يونيو",
  tasks: "متابعة الرواتب",
  leftover: "تقرير الأسبوع",
  email: "hr@alfarisgrp.com",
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
    const created = await dispatch("POST", "/api/requests", leave, admin);
    expect(created.status).toBe(201);
    const request = (created.body as { request: { id: string; requesterEmail: string } }).request;
    expect(request.requesterEmail).toBe("admin@alfarisgrp.com");
    expect(request).not.toHaveProperty("token");

    const ownMail = (await dispatch("GET", "/api/mail", undefined, admin)).body as { href: string | null; body: string }[];
    const assigneeMail = (await dispatch("GET", "/api/mail", undefined, staff)).body as { to: string; href: string | null }[];
    const leaked = JSON.stringify(await dispatch("GET", "/api/mail", undefined, stranger));
    const token = tokenFrom(assigneeMail);
    expect(ownMail.every((letter) => !letter.href?.includes("/approve/"))).toBe(true);
    expect(JSON.stringify(ownMail)).not.toContain(token);
    expect(assigneeMail[0].to).toBe("staff@alfarisgrp.com");
    expect(assigneeMail[0].href).toBe(`/approve/${token}`);
    expect(leaked).not.toContain(token);

    expect((await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, stranger)).status).toBe(403);
    expect((await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, admin)).status).toBe(404);
    expect((await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, unverifiedHr)).status).toBe(403);
    const approved = await dispatch("POST", `/api/approve/${token}`, { decision: "approve" }, staff);
    expect(approved.status).toBe(200);
    expect((approved.body as { request: { status: string } }).request.status).toBe("awaiting_hr");
    expect(JSON.stringify(approved.body)).not.toContain(token);

    expect((await dispatch("GET", "/api/hr", undefined, stranger)).status).toBe(403);
    expect((await dispatch("GET", "/api/hr", undefined, admin)).status).toBe(403);
    expect((await dispatch("GET", "/api/me", undefined, unverifiedHr)).body).toMatchObject({ hr: false });
    expect((await dispatch("GET", "/api/mail", undefined, unverifiedHr)).status).toBe(403);
    const hrForHind = (await dispatch("GET", "/api/hr", undefined, hr)).body as { request: { id: string } }[];
    expect(hrForHind.map((row) => row.request.id)).toContain(request.id);
    expect(JSON.stringify(hrForHind)).not.toContain(token);

    expect((await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, stranger)).status).toBe(403);
    expect((await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, admin)).status).toBe(403);
    expect((await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, unverifiedHr)).status).toBe(403);
    const issued = await dispatch("POST", `/api/hr/${request.id}`, { action: "issue" }, hr);
    expect((issued.body as { request: { status: string } }).request.status).toBe("issued");

    expect((await dispatch("GET", `/api/form/${request.id}`, undefined, stranger)).status).toBe(403);
    expect((await dispatch("GET", `/api/form/${request.id}`, undefined, admin)).status).toBe(200);
    const finalMail = (await dispatch("GET", "/api/mail", undefined, admin)).body as { href: string | null }[];
    expect(finalMail.some((letter) => letter.href === `/form/${request.id}`)).toBe(true);
  });

  it("returns a rejection to the requester and keeps the form unissued", async () => {
    const { dispatch } = await api();
    const created = await dispatch("POST", "/api/requests", leave, admin);
    const request = (created.body as { request: { id: string } }).request;
    const token = tokenFrom((await dispatch("GET", "/api/mail", undefined, staff)).body as { href: string | null }[]);
    const missing = await dispatch("POST", `/api/approve/${token}`, { decision: "reject", reason: " " }, staff);
    expect(missing.status).toBe(400);
    const rejected = await dispatch("POST", `/api/approve/${token}`, { decision: "reject", reason: "عندي تسليم ثاني" }, staff);
    expect((rejected.body as { request: { status: string } }).request.status).toBe("rejected");
    const form = await dispatch("GET", `/api/form/${request.id}`, undefined, admin);
    expect(form.status).toBe(409);
    const letters = (await dispatch("GET", "/api/mail", undefined, admin)).body as { body: string }[];
    expect(letters.some((letter) => letter.body.includes("عندي تسليم ثاني"))).toBe(true);
  });

  it("signs in only the verified company account and ends the session on logout", async () => {
    const app = await api();
    const other = await app.login(admin, { email: "staff@alfarisgrp.com", password: "admin-pass-1" });
    expect(other.status).toBe(403);
    expect(await app.account(admin)).toMatchObject({ registered: true, hasPassword: false });
    const short = await app.login(admin, { email: "admin@alfarisgrp.com", password: "short" });
    expect(short.status).toBe(400);
    const ok = await app.login(admin, { email: "admin@alfarisgrp.com", password: "admin-pass-1" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ employee: true, email: "admin@alfarisgrp.com" });
    expect(JSON.stringify(ok.body)).not.toContain("scrypt");
    const sessionId = "sessionId" in ok ? ok.sessionId : "";
    expect(await app.sessionActor(staff, sessionId)).toBeNull();
    expect((await app.sessionActor(admin, sessionId))?.email).toBe("admin@alfarisgrp.com");
    await app.logout(admin, sessionId);
    expect(await app.sessionActor(admin, sessionId)).toBeNull();
    expect((await app.login(admin, { email: "admin@alfarisgrp.com", password: "other-pass-1" })).status).toBe(403);
    expect((await app.login(admin, { email: "admin@alfarisgrp.com", password: "admin-pass-1" })).status).toBe(200);
    expect(await app.account(admin)).toMatchObject({ hasPassword: true });
  });

  it("refuses a mailbox outside the company domain", async () => {
    const app = await api();
    const outside = { sub: "user:outside", email: "person@example.net", name: "شخص", emailVerified: true };
    expect(await app.account(outside)).toMatchObject({ registered: false });
    expect((await app.login(outside, { email: "admin@alfarisgrp.com", password: "admin-pass-1" })).status).toBe(403);
    expect((await app.loginOpen({ email: "person@example.net", code: "482913" })).status).toBe(400);
    expect(await app.sessionActor(outside, "missing")).toBeNull();
  });

  it("does not let a visitor invent the first password", async () => {
    const database = await createTestDatabase();
    await seed(database);
    const app = createApi(database, { nextCode: () => "482913", deliver: async () => "sent" });
    expect(app.openAccount()).toMatchObject({ registered: true, employee: false, hasPassword: true });
    expect((await app.loginOpen({ email: "ghost@alfarisgrp.com" })).status).toBe(400);
    const claimed = await app.loginOpen({ email: "staff@alfarisgrp.com", code: "000000" });
    const unknown = await app.loginOpen({ email: "ghost@alfarisgrp.com", code: "000000" });
    expect(claimed.status).toBe(403);
    expect(unknown.status).toBe(403);
    expect(claimed.body).toEqual(unknown.body);
    expect(await app.account(staff)).toMatchObject({ hasPassword: false });
    const saved = await app.login(staff, { email: "staff@alfarisgrp.com", password: "staff-pass-1" });
    expect(saved.status).toBe(200);
    expect((await app.loginOpen({ email: "staff@alfarisgrp.com", code: "111111" })).status).toBe(403);
    expect((await app.requestCode({ email: "staff@alfarisgrp.com" })).status).toBe(200);
    const opened = await app.loginOpen({ email: "staff@alfarisgrp.com", code: "482913" });
    expect(opened.status).toBe(200);
    expect(await app.openSession("sessionId" in opened ? opened.sessionId : "")).toMatchObject({ email: "staff@alfarisgrp.com" });
    const page = await handleWeb(new Request("http://127.0.0.1:4471/api/me", { headers: { host: "127.0.0.1:4471" } }));
    expect(page.status).toBe(200);
    expect(await page.json()).toMatchObject({ registered: false, employee: false, hasPassword: false });
  });

  it("says no to a personal email and tells an existing account it is already there", async () => {
    const database = await createTestDatabase();
    await seed(database);
    const app = createApi(database, { nextCode: () => "482913", deliver: async () => "sent" });
    const personal = await app.requestCode({ email: "person@gmail.com", purpose: "signup" });
    expect(personal.status).toBe(400);
    expect(personal.body).toMatchObject({ error: "لا، الإيميل لازم يكون من الفارس." });
    expect((await app.loginOpen({ email: "person@gmail.com", code: "482913" })).body).toMatchObject({
      error: "لا، الإيميل لازم يكون من الفارس.",
    });
    expect((await app.login(staff, { email: staff.email, password: "staff-pass-1" })).status).toBe(200);
    const taken = await app.requestCode({ email: staff.email });
    expect(taken.status).toBe(200);
    const opened = await app.loginOpen({ email: staff.email, code: "482913" });
    expect(opened.status).toBe(200);
    expect(opened.body).toMatchObject({ email: staff.email, employee: true });
  });

  it("creates an account only after a code is sent to a company email", async () => {
    const database = await createTestDatabase();
    await seed(database);
    const app = createApi(database, { nextCode: () => "482913", deliver: async () => "sent" });
    expect((await app.requestCode({ email: "person@example.net" })).status).toBe(400);
    expect((await app.requestCode({ email: "name+1@alfarisgrp.com" })).status).toBe(400);
    expect((await app.requestCode({ email: "new.person@alfarisgrp.com" })).status).toBe(200);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", code: "000000" })).status).toBe(403);
    const created = await app.loginOpen({ email: "new.person@alfarisgrp.com", code: "482913" });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ employee: true, email: "new.person@alfarisgrp.com", role: "employee", approved: false });
    const newbie = { sub: "user:new", email: "new.person@alfarisgrp.com", name: "new", emailVerified: true as const };
    expect((await app.dispatch("GET", "/api/directory", undefined, newbie)).status).toBe(403);
    const createdRows = await database.query<{ id: string }>("select id from employees where lower(email) = lower($1)", ["new.person@alfarisgrp.com"]);
    expect((await app.dispatch("POST", `/api/people/${createdRows[0]?.id}`, { approved: true }, owner)).status).toBe(200);
    expect((await app.dispatch("GET", "/api/directory", undefined, newbie)).status).toBe(200);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", code: "482913" })).status).toBe(403);
    expect((await app.requestCode({ email: "new.person@alfarisgrp.com" })).status).toBe(200);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", code: "000000" })).status).toBe(403);
    expect((await app.loginOpen({ email: "new.person@alfarisgrp.com", code: "482913" })).status).toBe(200);
    expect((await app.requestCode({ email: "new.person@alfarisgrp.com" })).status).toBe(200);
    expect((await app.requestCode({ email: "new.person@alfarisgrp.com" })).status).toBe(429);
    const blocked = createApi(database, { nextCode: () => "111111", deliver: async () => "stored" });
    expect((await blocked.requestCode({ email: "later.person@alfarisgrp.com" })).status).toBe(503);
    expect((await blocked.loginOpen({ email: "later.person@alfarisgrp.com", code: "111111" })).status).toBe(403);
    expect((await app.requestCode({ email: "staff@alfarisgrp.com" })).status).toBe(200);
    expect((await app.loginOpen({ email: "staff@alfarisgrp.com" })).status).toBe(400);
    const first = await app.loginOpen({ email: "staff@alfarisgrp.com", code: "482913" });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ email: "staff@alfarisgrp.com", role: "employee", approved: true });
  });

  it("mails a company address that is not in the directory and asks her to agree", async () => {
    const database = await createTestDatabase();
    await seed(database);
    const app = createApi(database);
    const created = await app.dispatch(
      "POST",
      "/api/requests",
      {
        recipientEmail: "lamia@alfarisgrp.com",
        recipientName: "لمياء قسم التقنية",
        start: "بكرة",
        end: "23 ديسمبر",
        tasks: "تنظيم العمل",
        leftover: "ولا شي",
      },
      admin,
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      assignee: { email: "lamia@alfarisgrp.com", name: "لمياء", department: "التقنية" },
      mailed: false,
    });
    const letters = await database.query<{ to_email: string; body: string }>("select to_email, body from mails");
    const letter = letters.find((item) => item.to_email === "lamia@alfarisgrp.com");
    expect(letter?.body).toContain("تنظيم العمل");
    expect(letter?.body).toContain("توافقين");
    const refused = await app.dispatch(
      "POST",
      "/api/requests",
      { ...leave, recipientId: null, recipientEmail: "lamia@gmail.com" },
      admin,
    );
    expect(refused.status).toBe(400);
  });

  it("refuses an assignee outside the company directory", async () => {
    const { dispatch } = await api();
    const result = await dispatch("POST", "/api/requests", { ...leave, recipientId: "ghost" }, admin);
    expect(result.status).toBe(400);
    expect((await dispatch("POST", "/api/requests", leave, stranger)).status).toBe(403);
    expect((await dispatch("POST", "/api/requests", leave, unverifiedHr)).status).toBe(403);
    const directory = await dispatch("GET", "/api/directory", undefined, admin);
    expect(JSON.stringify(directory.body)).not.toContain("@");
    expect(JSON.stringify(directory.body)).not.toContain("employeeNumber");
    expect((await dispatch("GET", "/api/directory", undefined, stranger)).status).toBe(403);
    const me = (await dispatch("GET", "/api/me", undefined, admin)).body as { employee: boolean };
    expect(me.employee).toBe(true);
    expect((await dispatch("GET", "/api/me", undefined, stranger)).body).toMatchObject({ employee: false });
  });

  it("answers company questions from the files and keeps a leave request on the same chat", async () => {
    const { dispatch } = await api();
    const hours = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش ساعات الدوام؟" }, admin);
    expect(hours.status).toBe(200);
    const answer = hours.body as { say: string; draft: { intent: string | null }; ready: boolean };
    expect(answer.say).toContain("الخميس");
    expect(answer.draft.intent).toBeNull();
    expect(answer.ready).toBe(false);

    const unknown = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش لون المبنى؟" }, admin);
    expect((unknown.body as { say: string }).say).toContain("ما لقيت");

    expect(companyAnswer("وش لون هوية الفارس")).toContain("#0f145b");
    expect(companyAnswer("وش خط تأجير السيارات")).toContain("GE SS Two");
    expect(companyAnswer("لون مصنع الورق")).toContain("#1D384B");
    expect(companyAnswer("أبي طلب هوية")).toBeNull();
    expect(companyAnswer("وش لون المبنى")).toBeNull();
    expect(companyAnswer("مين مؤسس الدولة السعودية الأولى")).toBeNull();
    expect(companyAnswer("مين أسسها")).toContain("الهاجري");
    const founder = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "مين أسسها" }, admin);
    expect((founder.body as { say: string }).say).toContain("سعيد بن علي الهاجري");
    expect((founder.body as { say: string }).say).not.toContain("الدليل");
    const correction = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "يا غبي سعيد الهاجري أسسها" }, admin);
    expect((correction.body as { say: string }).say).toContain("مؤسس");
    expect((correction.body as { say: string }).say).not.toContain("لست");
    const name = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش اسمك" }, admin);
    expect((name.body as { say: string }).say).toContain("فارس");
    expect((name.body as { say: string }).say).not.toContain("ما لقيت");
    const both = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "كيفك يا وحش وش اسمك" }, admin);
    expect((both.body as { say: string }).say).toContain("وحش");
    expect((both.body as { say: string }).say).toContain("فارس");
    const companies = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش أنواع شركات الفارس" }, admin);
    expect((companies.body as { say: string }).say).toContain("تأجير السيارات");
    expect((companies.body as { say: string }).say).toContain("الورق");
    const files = (await dispatch("GET", "/api/files", undefined, admin)).body as { name: string }[];
    expect(files.some((file) => file.name.includes("مجموعة الفارس"))).toBe(true);

    const hello = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "السلام عليكم" }, admin);
    expect((hello.body as { say: string; draft: { intent: string | null } }).say).toContain("وعليكم السلام");
    expect((hello.body as { draft: { intent: string | null } }).draft.intent).toBeNull();
    const mood = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "كيف حالك" }, admin);
    expect((mood.body as { say: string }).say).toContain("بخير");

    const leave = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "أبي إجازة" }, admin);
    expect((leave.body as { draft: { intent: string } }).draft.intent).toBe("vacation");
    expect((await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش ساعات الدوام؟" }, stranger)).status).toBe(403);
  });

  it("lets the owner approve company emails and the admin keep the files", async () => {
    const { dispatch } = await api();
    expect((await dispatch("GET", "/api/me", undefined, owner)).body).toMatchObject({ role: "owner" });
    expect((await dispatch("GET", "/api/me", undefined, admin)).body).toMatchObject({ role: "admin" });
    expect((await dispatch("GET", "/api/me", undefined, staff)).body).toMatchObject({ role: "employee" });
    expect((await dispatch("GET", "/api/people", undefined, admin)).status).toBe(403);
    expect((await dispatch("GET", "/api/people", undefined, staff)).status).toBe(403);

    const outside = await dispatch("POST", "/api/people", { name: "مضافة", email: "added.person@gmail.com", title: "محاسبة", department: "المالية", employeeNumber: "1401" }, owner);
    expect(outside.status).toBe(400);
    const added = await dispatch(
      "POST",
      "/api/people",
      { name: "مضافة", email: "added.person@alfarisgrp.com", title: "محاسبة", department: "المالية", employeeNumber: "1401", role: "employee" },
      owner,
    );
    expect(added.status).toBe(201);
    const people = (await dispatch("GET", "/api/people", undefined, owner)).body as unknown as { email: string }[];
    expect(people.some((person) => person.email === "added.person@alfarisgrp.com")).toBe(true);
    expect(JSON.stringify(people)).not.toContain("password");
    expect((await dispatch("POST", "/api/people", { name: "مضافة", email: "added.person@alfarisgrp.com", title: "محاسبة", department: "المالية", employeeNumber: "1401" }, staff)).status).toBe(403);

    expect((await dispatch("POST", "/api/files", { name: "بدل السكن", body: "بدل السكن يصرف مع الراتب الشهري حسب درجة الموظف." }, staff)).status).toBe(403);
    const file = await dispatch("POST", "/api/files", { name: "بدل السكن", body: "بدل السكن يصرف مع الراتب الشهري حسب درجة الموظف." }, admin);
    expect(file.status).toBe(201);
    const asked = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش بدل السكن؟" }, staff);
    expect((asked.body as { say: string }).say).toContain("الراتب الشهري");
    const fileId = (file.body as { id: string }).id;
    expect((await dispatch("POST", `/api/files/${fileId}`, {}, staff)).status).toBe(403);
    expect((await dispatch("POST", `/api/files/${fileId}`, {}, admin)).status).toBe(200);
    const gone = await dispatch("POST", "/api/chat", { draft: emptyDraft(), text: "وش بدل السكن؟" }, staff);
    expect((gone.body as { say: string }).say).toContain("ما لقيت");
  });

  it("stops guessing a verification code", async () => {
    const database = await createTestDatabase();
    const app = createApi(database, { nextCode: () => "482913", deliver: async () => "sent" });
    expect((await app.requestCode({ email: "fresh.person@alfarisgrp.com" })).status).toBe(200);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await app.loginOpen({ email: "fresh.person@alfarisgrp.com", code: "000000" })).status).toBe(403);
    }
    expect((await app.loginOpen({ email: "fresh.person@alfarisgrp.com", code: "482913" })).status).toBe(429);
    expect((await app.requestCode({ email: "fresh.person@alfarisgrp.com" })).status).toBe(429);
  });

  it("keeps password failures and lengthens the lock", async () => {
    const database = await createTestDatabase();
    await seed(database);
    const app = createApi(database);
    expect((await app.login(staff, { email: staff.email, password: "staff-pass-1" })).status).toBe(200);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      expect((await app.login(staff, { email: staff.email, password: "wrong-pass-1" })).status).toBe(403);
    }
    expect((await app.login(staff, { email: staff.email, password: "wrong-pass-1" })).status).toBe(403);
    expect((await app.login(staff, { email: staff.email, password: "wrong-pass-1" })).status).toBe(429);
    await database.query(
      "update login_attempts set locked_until = now() - interval '1 minute', next_check_at = now() - interval '1 minute' where viewer_sub = $1",
      [staff.sub],
    );
    expect((await app.login(staff, { email: staff.email, password: "wrong-pass-1" })).status).toBe(403);
    const rows = await database.query<{ failures: number }>("select failures from login_attempts where viewer_sub = $1", [staff.sub]);
    expect(Number(rows[0]?.failures)).toBe(9);
    await database.query("update login_attempts set next_check_at = now() - interval '1 minute' where viewer_sub = $1", [staff.sub]);
    expect((await app.login(staff, { email: staff.email, password: "staff-pass-1" })).status).toBe(200);
  });

  it("keeps Ollama on the machine and ignores a public address", () => {
    const previous = process.env.OLLAMA_HOST;
    const previousToken = process.env.OLLAMA_TOKEN;
    process.env.OLLAMA_HOST = "http://203.0.113.10:11434";
    process.env.OLLAMA_TOKEN = "secret";
    expect(ollamaBase()).toBeNull();
    process.env.OLLAMA_HOST = "https://ollama.example.com";
    delete process.env.OLLAMA_TOKEN;
    expect(ollamaBase()).toBeNull();
    process.env.OLLAMA_TOKEN = "secret";
    expect(ollamaBase()).toBe("https://ollama.example.com");
    process.env.OLLAMA_HOST = "http://127.0.0.1:11434";
    expect(ollamaBase()).toBe("http://127.0.0.1:11434");
    expect(singleReply("وعليكم السلام.\n\n1. كيف أساعدك؟\n2. تبي إجازة؟\n3. أرسل الطلب؟")).toBe("وعليكم السلام.");
    expect(singleReply("أول جواب\nثاني جواب\nثالث جواب")).toBe("أول جواب");
    expect(isEcho("كيفك؟", "كيفك")).toBe(true);
    expect(isEcho("شفيك تردد.", "شفيك تردد")).toBe(true);
    expect(isEcho("بخير، الحمد لله. كيفك؟", "كيفك")).toBe(false);
    process.env.OLLAMA_HOST = previous;
    if (previousToken === undefined) delete process.env.OLLAMA_TOKEN;
    else process.env.OLLAMA_TOKEN = previousToken;
    const excerpt = "الدوام من الأحد إلى الخميس.";
    expect(groundedPhrase("الدوام من الأحد إلى الخميس حسب الملف.", excerpt)).toContain("الأحد");
    expect(groundedPhrase("تواصل مع thief@evil.example للمزيد.", excerpt)).toBeNull();
    expect(groundedPhrase("ما أعرف شيء عن هذا الموضوع إطلاقًا.", excerpt)).toBeNull();
  });
});
