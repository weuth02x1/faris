import { createHash, randomBytes, randomInt } from "node:crypto";
import { absorb, asksWorld, cover, emptyDraft, intentLabel, isWork, mightBeWork, socialReply, unsure, type Draft } from "../src/dialogue";
import type { Employee, Role } from "../src/directory";
import {
  assigneeLetter,
  checkLeave,
  decisionMails,
  issueMails,
  requesterOf,
  sameEmail,
  type LeaveRequest,
  type Mail,
} from "../src/handover";
import { canManageFiles, canManagePeople, companyEmail, roleOf } from "./access";
import { type Database, shared } from "./db";
import { answerFromFiles, policyQuestion } from "./knowledge";
import { companyAnswer, companyFiles } from "./profile";
import { handoverOtpEnabled, sendHandoverCode, verifyHandoverCode } from "./handover-otp";
import { deliverMail, sendVerification } from "./mailer";
import { ollamaStatus, talk, type TurnMessage } from "./ollama";
import { cleanNote, searchQuery, spokenNote, webSearch } from "./search";
import { hashPassword, verifyPassword } from "./passwords";
import { companyShared, farisDocument, leaveFromShared, type SharedLink, type SharedPerson } from "./shared";

const REQUEST_LIMIT = 40;
const FILE_LIMIT = 40;
const FILE_CHARS = 4000;

export type Actor = { sub: string; email: string; name: string; emailVerified: boolean };

type Row = Record<string, unknown>;

function id() {
  return randomBytes(8).toString("hex");
}

function text(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : value == null ? null : String(value);
}

function employeeFrom(row: Row): Employee {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    employeeNumber: String(row.employee_number),
    title: String(row.title),
    department: String(row.department),
    managerId: row.manager_id ? String(row.manager_id) : null,
    hr: row.hr === true,
    role: roleOf(row.role),
    approved: row.approved !== false,
  };
}

function requestFrom(row: Row): LeaveRequest {
  return {
    id: String(row.id),
    token: String(row.token),
    ownerSub: String(row.owner_sub),
    requesterId: String(row.requester_id),
    requesterName: String(row.requester_name),
    requesterEmail: String(row.requester_email),
    assigneeId: String(row.assignee_id),
    start: String(row.start_on),
    end: String(row.end_on),
    tasks: String(row.tasks),
    leftover: String(row.leftover),
    status: row.status as LeaveRequest["status"],
    rejectReason: text(row.reject_reason),
    hrNote: text(row.hr_note),
    decidedAt: text(row.decided_at),
    issuedAt: text(row.issued_at),
    createdAt: text(row.created_at) ?? "",
  };
}

function mailFrom(row: Row): Mail & { delivery: string } {
  return {
    id: String(row.id),
    requestId: String(row.request_id),
    to: String(row.to_email),
    toName: String(row.to_name),
    subject: String(row.subject),
    body: String(row.body),
    href: row.href ? String(row.href) : null,
    createdAt: text(row.created_at) ?? "",
    delivery: String(row.delivery ?? "stored"),
  };
}

function clip(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function historyFrom(value: unknown): TurnMessage[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { role?: unknown; content?: unknown };
      const role = row.role === "assistant" ? "assistant" : row.role === "user" ? "user" : null;
      const content = typeof row.content === "string" ? row.content.trim().slice(0, 800) : "";
      if (!role || !content || content === "…") return [];
      return [{ role, content } satisfies TurnMessage];
    })
    .slice(-12);
}

export function createApi(
  database: Database = shared(),
  options: { nextCode?: () => string; deliver?: (to: string, code: string) => Promise<string>; shared?: SharedLink } = {},
) {
  const nextCode = options.nextCode ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0"));
  const deliver = options.deliver ?? sendVerification;
  const link = options.shared ?? companyShared;
  let syncedUntil = 0;
  let sharedHandovers: LeaveRequest[] = [];

  async function ensureCompanyFiles() {
    for (const file of companyFiles) {
      await database.query(
        `insert into company_files (id, name, body, uploaded_by)
         values ($1,$2,$3,null)
         on conflict (id) do update set name = excluded.name, body = excluded.body`,
        [file.id, file.name, file.body],
      );
    }
  }

  async function people() {
    await syncShared();
    const rows = await database.query("select * from employees order by name");
    return rows.map(employeeFrom);
  }

  async function syncShared() {
    if (!link.ready() || Date.now() < syncedUntil) return;
    syncedUntil = Date.now() + 15_000;
    try {
      const remotePeople = await link.pullPeople();
      if (remotePeople) await mergePeople(remotePeople);
      const remoteRequests = await link.pullRequests();
      sharedHandovers = [];
      if (remoteRequests) {
        sharedHandovers = remoteRequests.flatMap((item) => {
          if (item.source !== "handover") return [];
          const request = leaveFromShared(item.document);
          return request ? [request] : [];
        });
      }
    } catch {
      syncedUntil = 0;
    }
  }

  async function mergePeople(remote: SharedPerson[]) {
    const usable = remote.filter((person) => companyEmail(person.email));
    const remoteEmails = new Set(usable.map((person) => person.email));
    for (const person of usable) {
      const rows = await database.query<Row>("select id from employees where lower(email) = lower($1) or id = $2", [person.email, person.id]);
      if (rows[0]) continue;
      const taken = await database.query<Row>("select id from employees where id = $1", [person.id]);
      if (taken[0]) continue;
      await database.query(
        `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved)
         values ($1,$2,$3,$4,$5,$6,null,false,'employee',false)`,
        [person.id, person.name || person.email, person.email, person.employeeNumber || person.id, person.title || "موظف", person.department || "الفارس"],
      );
    }
    const local = await database.query<Row>("select * from employees");
    for (const row of local) {
      if (remoteEmails.has(String(row.email).toLowerCase())) continue;
      await link.pushPerson(sharedFrom(employeeFrom(row)));
    }
  }

  function sharedFrom(person: Employee): SharedPerson {
    return {
      id: person.id,
      email: person.email,
      name: person.name,
      nameEn: person.name,
      employeeNumber: person.employeeNumber,
      title: person.title,
      titleEn: person.title,
      department: person.department,
      departmentEn: person.department,
      section: "",
      sectionEn: "",
      branchId: "",
      managerId: person.managerId,
      hr: Boolean(person.hr),
      role: roleOf(person.role),
      approved: person.approved !== false,
    };
  }

  async function publishPerson(person: Employee) {
    if (!link.ready()) return;
    try {
      await link.pushPerson(sharedFrom(person));
      syncedUntil = 0;
    } catch {
      syncedUntil = 0;
    }
  }

  async function publishRequestId(requestId: string) {
    if (!link.ready()) return;
    try {
      const rows = await database.query<Row>("select * from leave_requests where id = $1", [requestId]);
      if (!rows[0]) return;
      const request = requestFrom(rows[0]);
      await link.pushRequest({
        id: request.id,
        source: "faris",
        status: request.status,
        requesterEmail: request.requesterEmail,
        document: farisDocument(request),
      });
      syncedUntil = 0;
    } catch {
      syncedUntil = 0;
    }
  }

  function byId(list: Employee[], employeeId: string | null | undefined) {
    return list.find((person) => person.id === employeeId) ?? null;
  }

  function verifiedEmployee(actor: Actor, list: Employee[]) {
    if (actor.emailVerified !== true) return null;
    return list.find((person) => sameEmail(person.email, actor.email)) ?? null;
  }

  function view(request: LeaveRequest, list: Employee[]) {
    const assignee = byId(list, request.assigneeId);
    const requester = requesterOf(request, list);
    const manager = byId(list, requester.managerId);
    const { token: _token, ownerSub: _owner, ...safe } = request;
    return { request: safe, assignee, requester, manager };
  }

  function owns(actor: Actor, request: LeaveRequest) {
    return actor.sub === request.ownerSub;
  }

  async function saveMails(letters: Mail[]) {
    const deliveries: string[] = [];
    for (const letter of letters) {
      const delivery = await deliverMail(letter);
      deliveries.push(delivery);
      await database.query(
        `insert into mails (id, request_id, to_email, to_name, subject, body, href, delivery, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [letter.id, letter.requestId, letter.to, letter.toName, letter.subject, letter.body.slice(0, 4000), letter.href, delivery, letter.createdAt],
      );
    }
    return deliveries;
  }

  const denied = { status: 403, body: { error: "الإيميل أو كلمة المرور أو الرمز غير صحيح." } };

  async function claimAttempt(key: string, limit: number) {
    const rows = await database.query<Row>(
      `insert into login_attempts (viewer_sub, failures, locked_until)
       values ($1, 1, null)
       on conflict (viewer_sub) do update
       set failures = login_attempts.failures + 1,
           locked_until = case when login_attempts.failures + 1 >= $2 then now() + interval '15 minutes' else null end
       where login_attempts.locked_until is null or login_attempts.locked_until <= now()
       returning failures`,
      [key, limit],
    );
    return rows[0] ?? null;
  }

  async function claimSlow(key: string) {
    const rows = await database.query<Row>(
      `update login_attempts
       set next_check_at = now() + interval '30 seconds'
       where viewer_sub = $1 and locked_until > now() and (next_check_at is null or next_check_at <= now())
       returning viewer_sub`,
      [key],
    );
    return rows.length > 0;
  }

  async function account(actor: Actor) {
    const rows = actor.emailVerified && companyEmail(actor.email)
      ? await database.query<Row>(
          "select email, (password_hash is not null) as has_password from employees where lower(email) = lower($1)",
          [actor.email],
        )
      : [];
    return {
      name: actor.name || actor.email,
      email: rows[0] ? String(rows[0].email) : actor.email,
      title: "",
      hr: false,
      employee: false,
      registered: rows.length > 0,
      hasPassword: rows[0]?.has_password === true,
    };
  }

  async function login(actor: Actor, body?: unknown) {
    if (!actor?.emailVerified || !actor.sub || !actor.email) return { status: 401, body: { error: "سجل الدخول." } };
    const payload = body && typeof body === "object" ? (body as { email?: unknown; password?: unknown }) : {};
    const email = companyEmail(payload.email) ?? "";
    const password = typeof payload.password === "string" ? payload.password : "";
    if (!companyEmail(actor.email) || !email) return { status: 403, body: { error: "الدخول يكون بإيميل حسابك إذا كان ضمن موظفي الشركة." } };
    const rows = await database.query<Row>(
      "select id, name, email, title, hr, role, password_hash, approved from employees where lower(email) = lower($1)",
      [actor.email],
    );
    const employee = rows[0];
    if (!employee || !sameEmail(String(employee.email), email)) {
      return { status: 403, body: { error: "الدخول يكون بإيميل حسابك إذا كان ضمن موظفي الشركة." } };
    }
    if (password.length < 10 || password.length > 200) {
      return { status: 400, body: { error: "كلمة المرور ١٠ أحرف على الأقل." } };
    }
    const stored = typeof employee.password_hash === "string" ? employee.password_hash : "";
    if (stored) {
      const slot = await claimAttempt(actor.sub, 8);
      if (!slot && !(await claimSlow(actor.sub))) return { status: 429, body: { error: "محاولات كثيرة. جرّب بعد قليل." } };
      if (!(await verifyPassword(password, stored))) return denied;
    } else {
      await database.query("update employees set password_hash = $2 where id = $1 and password_hash is null", [employee.id, await hashPassword(password)]);
    }
    await database.query("delete from login_attempts where viewer_sub = $1", [actor.sub]);
    const sessionId = randomBytes(32).toString("base64url");
    await database.query(
      "insert into sessions (id, employee_id, viewer_sub, expires_at) values ($1,$2,$3, now() + interval '12 hours')",
      [sessionId, employee.id, actor.sub],
    );
    return {
      status: 200,
      body: {
        name: String(employee.name),
        email: String(employee.email),
        title: String(employee.title),
        hr: employee.hr === true,
        employee: true,
        role: roleOf(employee.role),
        approved: employee.approved !== false,
      },
      sessionId,
    };
  }

  function openAccount() {
    return {
      name: "",
      email: "",
      title: "",
      hr: false,
      employee: false,
      registered: true,
      hasPassword: true,
    };
  }

  async function requestCode(body?: unknown, source = "") {
    const payload = body && typeof body === "object" ? (body as { email?: unknown; purpose?: unknown }) : {};
    const email = companyEmail(payload.email);
    if (!email) return { status: 400, body: { error: "لا، الإيميل لازم يكون من الفارس." } };
    const codeKey = `code:${email}`;
    const locked = await database.query<Row>("select locked_until from login_attempts where viewer_sub = $1 and locked_until > now()", [codeKey]);
    if (locked[0]) return { status: 429, body: { error: "حاولي بعد ربع ساعة." } };
    const bucket = createHash("sha256").update(source || "local").digest("hex").slice(0, 16);
    const codeSendId = id();
    const reserved = await database.transaction(async (query) => {
      await query("select pg_advisory_xact_lock(hashtext($1))", ["faris-code-sends"]);
      const counts = await query<Row>(
        `select
           count(*) filter (where lower(email) = lower($1) and created_at > now() - interval '15 minutes')::int as recent,
           count(*) filter (where lower(email) = lower($1) and created_at > now() - interval '1 day')::int as day,
           count(*) filter (where created_at > now() - interval '1 hour')::int as hour,
           count(*) filter (where source = $2 and created_at > now() - interval '1 hour')::int as bucket
         from code_sends`,
        [email, bucket],
      );
      const row = counts[0] ?? {};
      if (Number(row.recent ?? 0) >= 3) return "soon";
      if (Number(row.day ?? 0) >= 20) return "day";
      if (Number(row.hour ?? 0) >= 40 || Number(row.bucket ?? 0) >= 8) return "hour";
      await query("insert into code_sends (id, email, source) values ($1,$2,$3)", [codeSendId, email, bucket]);
      await query("delete from code_sends where created_at < now() - interval '1 day'");
      return "ok";
    });
    if (reserved === "soon") return { status: 429, body: { error: "حاولي بعد ربع ساعة." } };
    if (reserved === "day") return { status: 429, body: { error: "وصل حد رموز اليوم. حاولي بكرة." } };
    if (reserved !== "ok") return { status: 429, body: { error: "حاولي بعد قليل." } };
    const codeId = id();
    await database.query("delete from email_codes where lower(email) = lower($1) or created_at < now() - interval '1 day'", [email]);
    if (handoverOtpEnabled()) {
      await database.query(
        "insert into email_codes (id, email, code_hash, expires_at) values ($1,$2,'handover', now() + interval '10 minutes')",
        [codeId, email],
      );
      if (!(await sendHandoverCode(email))) {
        await database.query("delete from email_codes where id = $1", [codeId]);
        await database.query("delete from code_sends where id = $1", [codeSendId]);
        return { status: 503, body: { error: "تعذر إرسال الرمز الآن." } };
      }
      return { status: 200, body: { ok: true } };
    }
    const code = nextCode();
    if (!/^\d{6}$/.test(code)) return { status: 500, body: { error: "تعذر إرسال الرمز." } };
    await database.query(
      "insert into email_codes (id, email, code_hash, expires_at) values ($1,$2,$3, now() + interval '10 minutes')",
      [codeId, email, await hashPassword(code)],
    );
    const delivery = await deliver(email, code);
    if (delivery !== "sent") {
      await database.query("delete from email_codes where id = $1", [codeId]);
      await database.query("delete from code_sends where id = $1", [codeSendId]);
      return { status: 503, body: { error: "تعذر إرسال الرمز الآن." } };
    }
    return { status: 200, body: { ok: true } };
  }

  async function takeCode(email: string, code: string) {
    if (!/^\d{6}$/.test(code)) return "bad" as const;
    const rows = await database.transaction(async (query) =>
      query<Row>(
        `with target as (
           select id from email_codes
           where lower(email) = lower($1) and used_at is null and expires_at > now() and attempts < 5
           order by created_at desc
           limit 1
           for update
         )
         update email_codes set attempts = attempts + 1
         where id in (select id from target)
         returning id, code_hash, attempts`,
        [email],
      ),
    );
    const row = rows[0];
    if (!row || typeof row.code_hash !== "string") return "bad" as const;
    if (row.code_hash === "handover") {
      if (!(await verifyHandoverCode(email, code))) {
        if (Number(row.attempts) >= 5) await database.query("update email_codes set used_at = now() where id = $1", [row.id]);
        return "bad" as const;
      }
      const used = await database.query<Row>("update email_codes set used_at = now() where id = $1 and used_at is null returning id", [row.id]);
      return used.length > 0 ? ("ok" as const) : ("bad" as const);
    }
    if (await verifyPassword(code, row.code_hash)) {
      const used = await database.query<Row>("update email_codes set used_at = now() where id = $1 and used_at is null returning id", [row.id]);
      return used.length > 0 ? ("ok" as const) : ("bad" as const);
    }
    if (Number(row.attempts) >= 5) await database.query("update email_codes set used_at = now() where id = $1", [row.id]);
    return "bad" as const;
  }

  function sessionFor(employee: Row) {
    const sessionId = randomBytes(32).toString("base64url");
    return database
      .query("insert into sessions (id, employee_id, viewer_sub, expires_at) values ($1,$2,$3, now() + interval '12 hours')", [
        sessionId,
        employee.id,
        `public:${employee.id}`,
      ])
      .then(() => ({
        status: 200,
        body: {
          name: String(employee.name),
          email: String(employee.email),
          title: String(employee.title),
          hr: employee.hr === true,
          employee: true,
          role: roleOf(employee.role),
          approved: employee.approved !== false,
        },
        sessionId,
      }));
  }

  async function loginOpen(body?: unknown) {
    const payload = body && typeof body === "object" ? (body as { email?: unknown; code?: unknown }) : {};
    const email = companyEmail(payload.email) ?? "";
    const code = typeof payload.code === "string" ? payload.code.trim() : "";
    if (!email) return { status: 400, body: { error: "لا، الإيميل لازم يكون من الفارس." } };
    if (!/^\d{6}$/.test(code)) return { status: 400, body: { error: "اكتبي رمز التحقق." } };
    const codeKey = `code:${email}`;
    if (!(await claimAttempt(codeKey, 5))) return { status: 429, body: { error: "حاولي بعد قليل." } };
    if ((await takeCode(email, code)) !== "ok") return { status: 403, body: { error: "الرمز غير صحيح." } };
    await database.query("delete from login_attempts where viewer_sub = $1", [codeKey]);
    const rows = await database.query<Row>(
      "select id, name, email, title, hr, role, password_hash, approved from employees where lower(email) = lower($1)",
      [email],
    );
    const employee = rows[0];
    if (employee) return sessionFor(employee);
    const count = await database.query<Row>("select count(*)::int as count from employees");
    if (Number(count[0]?.count ?? 0) >= 80) return { status: 429, body: { error: "وصل حد حسابات الشركة." } };
    const name = email.split("@")[0].replace(/[._-]+/g, " ").trim();
    if (name.length < 2) return { status: 400, body: { error: "اكتبي اسم الإيميل." } };
    const employeeNumber = String(2000 + randomInt(0, 7000));
    const personId = id();
    const created: Row = {
      id: personId,
      name,
      email,
      title: "موظف",
      hr: false,
      role: "employee",
      approved: false,
    };
    await database.query(
      `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved, password_hash)
       values ($1,$2,$3,$4,$5,$6,null,false,'employee',false,null)`,
      [personId, name, email, employeeNumber, "موظف", "الفارس"],
    );
    await publishPerson({
      id: personId,
      name,
      email,
      employeeNumber,
      title: "موظف",
      department: "الفارس",
      managerId: null,
      hr: false,
      role: "employee",
      approved: false,
    });
    return sessionFor(created);
  }

  async function logout(actor: Actor, sessionId: string) {
    if (actor?.sub && sessionId) {
      await database.query("delete from sessions where id = $1 and viewer_sub = $2", [sessionId, actor.sub]);
    }
    return { status: 200, body: { ok: true } };
  }

  async function logoutOpen(sessionId: string) {
    if (sessionId) await database.query("delete from sessions where id = $1 and viewer_sub like 'public:%'", [sessionId]);
    return { status: 200, body: { ok: true } };
  }

  async function openSession(sessionId: string): Promise<Actor | null> {
    if (!sessionId) return null;
    const rows = await database.query<Row>(
      `select e.id, e.name, e.email from sessions s
       join employees e on e.id = s.employee_id
       where s.id = $1 and s.viewer_sub = ('public:' || e.id) and s.expires_at > now()`,
      [sessionId],
    );
    const row = rows[0];
    if (!row) return null;
    return { sub: `staff:${row.id}`, email: String(row.email), name: String(row.name), emailVerified: true };
  }

  async function sessionActor(actor: Actor, sessionId: string): Promise<Actor | null> {
    if (!actor?.emailVerified || !actor.sub || !sessionId) return null;
    const rows = await database.query<Row>(
      `select e.id, e.name, e.email from sessions s
       join employees e on e.id = s.employee_id
       where s.id = $1 and s.viewer_sub = $2 and s.expires_at > now()`,
      [sessionId, actor.sub],
    );
    const row = rows[0];
    if (!row || !companyEmail(actor.email) || !sameEmail(String(row.email), actor.email)) return null;
    return { sub: `staff:${row.id}`, email: String(row.email), name: String(row.name), emailVerified: true };
  }

  async function dispatch(method: string, url: string, body?: unknown, actor?: Actor | null) {
    const parsed = new URL(url, "http://faris.local");
    const parts = parsed.pathname.split("/").filter(Boolean);
    const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    if (!actor?.sub || !actor.email) return { status: 401, body: { error: "سجل الدخول." } };

    const list = await people();
    const active = list.filter((person) => person.approved !== false);
    const employee = verifiedEmployee(actor, list);
    const now = new Date().toISOString();
    const companyOnly = { status: 403, body: { error: "الدخول لموظفي الفارس فقط." } };

    if (method === "GET" && parsed.pathname === "/api/me") {
      return {
        status: 200,
        body: {
          name: employee ? employee.name : actor.name || actor.email,
          email: actor.email,
          title: employee?.title ?? "",
          hr: Boolean(employee?.hr),
          employee: Boolean(employee),
          role: employee ? roleOf(employee.role) : "employee",
          approved: employee ? employee.approved !== false : false,
        },
      };
    }

    if (employee && employee.approved === false) return { status: 403, body: { error: "الحساب بانتظار موافقة المالك." } };

    if (method === "GET" && parsed.pathname === "/api/directory") {
      if (!employee) return companyOnly;
      return {
        status: 200,
        body: active
          .filter((person) => person.id !== employee.id)
          .map((person) => ({ id: person.id, name: person.name, department: person.department })),
      };
    }

    if (method === "GET" && parsed.pathname === "/api/ollama") {
      return { status: 200, body: await ollamaStatus() };
    }

    if (method === "GET" && parsed.pathname === "/api/mail") {
      if (!employee) return companyOnly;
      const rows = await database.query<Row>(
        "select * from mails where lower(to_email) = lower($1) order by created_at desc limit 100",
        [employee.email],
      );
      return { status: 200, body: rows.map(mailFrom) };
    }

    if (method === "GET" && parsed.pathname === "/api/people") {
      if (!employee || !canManagePeople(roleOf(employee.role))) return { status: 403, body: { error: "إدارة المعتمدين للمالك." } };
      return {
        status: 200,
        body: list.map((person) => ({
          id: person.id,
          name: person.name,
          email: person.email,
          title: person.title,
          department: person.department,
          role: roleOf(person.role),
          approved: person.approved !== false,
        })),
      };
    }

    if (method === "POST" && parsed.pathname === "/api/people") {
      if (!employee || !canManagePeople(roleOf(employee.role))) return { status: 403, body: { error: "إدارة المعتمدين للمالك." } };
      const email = companyEmail(payload.email);
      const name = clip(payload.name, 80);
      const title = clip(payload.title, 80);
      const department = clip(payload.department, 80);
      const employeeNumber = clip(payload.employeeNumber, 20);
      const role = payload.role === "admin" ? "admin" : payload.role === "employee" || payload.role == null ? "employee" : null;
      if (!email || name.length < 2 || title.length < 2 || department.length < 2 || employeeNumber.length < 2 || !role) {
        return { status: 400, body: { error: "أضف شخصًا بإيميل على نطاق الشركة، واسم ومسمى وقسم." } };
      }
      const managerId = typeof payload.managerId === "string" && list.some((person) => person.id === payload.managerId) ? payload.managerId : null;
      const existing = await database.query<Row>("select id from employees where lower(email) = lower($1)", [email]);
      if (existing.length > 0) return { status: 409, body: { error: "هذا الإيميل مضاف من قبل." } };
      const personId = id();
      await database.query(
        `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved)
         values ($1,$2,$3,$4,$5,$6,$7,false,$8,true)`,
        [personId, name, email, employeeNumber, title, department, managerId, role],
      );
      await publishPerson({ id: personId, name, email, employeeNumber, title, department, managerId, hr: false, role, approved: true });
      return { status: 201, body: { id: personId, name, email, title, department, role } };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "people" && parts[2] && parts.length === 3) {
      if (!employee || !canManagePeople(roleOf(employee.role))) return { status: 403, body: { error: "إدارة المعتمدين للمالك." } };
      if (!/^[a-z0-9_-]{1,80}$/.test(parts[2])) return { status: 404, body: { error: "الشخص غير موجود." } };
      if (payload.approved === true && payload.role == null) {
        const target = list.find((person) => person.id === parts[2]);
        if (!target) return { status: 404, body: { error: "الشخص غير موجود." } };
        await database.query("update employees set approved = true where id = $1", [target.id]);
        await publishPerson({ ...target, approved: true });
        return { status: 200, body: { id: target.id, approved: true } };
      }
      const role: Role | null = payload.role === "owner" || payload.role === "admin" || payload.role === "employee" ? payload.role : null;
      if (!role) return { status: 400, body: { error: "الصلاحية: مالك أو مشرف أو موظف." } };
      const target = list.find((person) => person.id === parts[2]);
      if (!target) return { status: 404, body: { error: "الشخص غير موجود." } };
      if (roleOf(target.role) === "owner" && role !== "owner") {
        const owners = list.filter((person) => roleOf(person.role) === "owner");
        if (owners.length < 2) return { status: 409, body: { error: "لازم يبقى مالك واحد على الأقل." } };
      }
      await database.query("update employees set role = $2 where id = $1", [target.id, role]);
      await publishPerson({ ...target, role });
      return { status: 200, body: { id: target.id, role } };
    }

    if (method === "GET" && parsed.pathname === "/api/files") {
      if (!employee) return companyOnly;
      await ensureCompanyFiles();
      const rows = await database.query<Row>("select id, name from company_files order by created_at limit 40");
      return { status: 200, body: rows.map((row) => ({ id: String(row.id), name: String(row.name) })) };
    }

    if (method === "POST" && parsed.pathname === "/api/files") {
      if (!employee || !canManageFiles(roleOf(employee.role))) return { status: 403, body: { error: "إضافة ملفات الشركة للمشرف أو المالك." } };
      const name = clip(payload.name, 120);
      const bodyText = clip(payload.body, FILE_CHARS);
      if (name.length < 2 || bodyText.length < 12) return { status: 400, body: { error: "اكتب اسم الملف ونصه." } };
      const count = await database.query<Row>("select count(*)::int as count from company_files");
      if (Number(count[0]?.count ?? 0) >= FILE_LIMIT) return { status: 429, body: { error: "وصل حد ملفات الشركة." } };
      const fileId = id();
      await database.query("insert into company_files (id, name, body, uploaded_by) values ($1,$2,$3,$4)", [fileId, name, bodyText, employee.id]);
      return { status: 201, body: { id: fileId, name } };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "files" && parts[2] && parts.length === 3) {
      if (!employee || !canManageFiles(roleOf(employee.role))) return { status: 403, body: { error: "حذف ملفات الشركة للمشرف أو المالك." } };
      if (!/^[a-z0-9_-]{1,40}$/.test(parts[2])) return { status: 404, body: { error: "الملف غير موجود." } };
      const rows = await database.query<Row>("delete from company_files where id = $1 returning id", [parts[2]]);
      if (!rows[0]) return { status: 404, body: { error: "الملف غير موجود." } };
      return { status: 200, body: { id: parts[2], deleted: true } };
    }

    if (method === "POST" && parsed.pathname === "/api/chat") {
      if (!employee) return companyOnly;
      const draft = payload.draft as Draft;
      const message = clip(payload.text, 2000);
      const started = Boolean(
        draft?.intent ||
          draft?.start ||
          draft?.end ||
          draft?.tasks ||
          draft?.leftover ||
          draft?.recipientId ||
          draft?.recipientName ||
          draft?.recipientEmail ||
          draft?.identityFor ||
          draft?.identityReason,
      );
      const people = active.map((person) => ({ id: person.id, name: person.name, department: person.department }));
      const current: Draft = draft && typeof draft === "object" ? draft : emptyDraft();
      const history = historyFrom(payload.history);
      const company = companyAnswer(message);
      const searchNotes = asksWorld(message)
        ? (await webSearch(searchQuery(message)))
            .map((hit) => cleanNote(hit.snippet))
            .filter((snippet) => snippet.length > 20)
            .slice(0, 3)
            .join("\n")
        : "";
      if (started || isWork(message) || mightBeWork(message)) {
        const quick = absorb(current, message, null, people);
        const form = quick.draft.intent
          ? `طلب مفتوح: ${intentLabel(quick.draft.intent)}. من ${quick.draft.start ?? "؟"} إلى ${quick.draft.end ?? "؟"}. المهام: ${quick.draft.tasks ?? "ما انكتبت"}. الباقي: ${quick.draft.leftover ?? "ما انكتب"}.`
          : "";
        const spoken = await talk(history, message, form);
        if (spoken) return { status: 200, body: { ...quick, say: spoken, engine: "ollama" } };
        if (started || isWork(message) || quick.draft.intent) {
          return { status: 200, body: { ...quick, engine: "rules" } };
        }
      }
      const hello = socialReply(message);
      const full = cover(message);
      const notes = searchNotes || (company ?? "").slice(0, 700);
      const spoken = await talk(history, message, notes);
      if (spoken) {
        return { status: 200, body: { draft, say: spoken, ready: false, choices: [], engine: "ollama" } };
      }
      const about = companyAnswer(message);
      if (about) {
        await ensureCompanyFiles();
        return { status: 200, body: { draft, say: about, ready: false, choices: [], engine: "files" } };
      }
      if (policyQuestion(message)) {
        const rows = await database.query<Row>("select name, body from company_files order by created_at limit 40");
        const files = rows.map((row) => ({ name: String(row.name), body: String(row.body) }));
        const found = answerFromFiles(message, files);
        if (found) {
          return { status: 200, body: { draft, say: `من «${found.name}»: ${found.body}`, ready: false, choices: [], engine: "files" } };
        }
      }
      if (full && (!hello || full.length > hello.length + 10)) {
        return { status: 200, body: { draft, say: full, ready: false, choices: [], engine: "rules" } };
      }
      if (hello) return { status: 200, body: { draft, say: hello, ready: false, choices: [], engine: "rules" } };
      const say = spokenNote(searchNotes) || spoken || (asksWorld(message) ? "ما لقيت جواب واضح." : unsure(message));
      return { status: 200, body: { draft, say, ready: false, choices: [], engine: spoken ? "ollama" : notes ? "search" : "rules" } };
    }

    if (method === "POST" && parsed.pathname === "/api/requests") {
      if (!employee) return companyOnly;
      const namedEmail = companyEmail(payload.recipientEmail);
      if (payload.recipientEmail && !namedEmail) return { status: 400, body: { error: "الإيميل لازم يكون من الفارس." } };
      let recipientId = typeof payload.recipientId === "string" ? payload.recipientId : null;
      if (!recipientId && namedEmail) {
        const existing = list.find((person) => sameEmail(person.email, namedEmail));
        if (existing) {
          if (!active.some((person) => person.id === existing.id)) active.push(existing);
          recipientId = existing.id;
        } else {
          const count = await database.query<Row>("select count(*)::int as count from employees");
          if (Number(count[0]?.count ?? 0) >= 80) return { status: 429, body: { error: "وصل حد حسابات الشركة." } };
          const given = clip(payload.recipientName, 80);
          const foldedName = given.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");
          const requestName = /(ابي|ابغى|اطلب|اخلد|اخلا|اجازه)/.test(foldedName);
          const split = !requestName ? given.match(/^(.*?)\s+قسم\s+(.+)$/) : null;
          const localName = namedEmail.split("@")[0].replace(/[._-]+/g, " ").trim();
          const name = (split ? split[1] : requestName ? localName : given || localName).trim();
          const department = (split ? split[2] : "الفارس").trim() || "الفارس";
          if (name.length < 2) return { status: 400, body: { error: "اكتبي اسمها مع الإيميل." } };
          const personId = id();
          const employeeNumber = String(2000 + randomInt(0, 7000));
          const created: Employee = {
            id: personId,
            name,
            email: namedEmail,
            employeeNumber,
            title: "موظف",
            department,
            managerId: null,
            hr: false,
            role: "employee",
            approved: true,
          };
          await database.query(
            `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved, password_hash)
             values ($1,$2,$3,$4,$5,$6,null,false,'employee',true,null)`,
            [personId, name, namedEmail, employeeNumber, "موظف", department],
          );
          active.push(created);
          list.push(created);
          await publishPerson(created);
          recipientId = personId;
        }
      }
      const input = {
        recipientId,
        start: clip(payload.start, 80) || "غير محدد",
        end: clip(payload.end, 80) || "غير محدد",
        tasks: clip(payload.tasks, 2000) || null,
        leftover: clip(payload.leftover, 2000) || "ولا شي",
      };
      const checked = checkLeave(input, { id: employee.id, email: employee.email }, active);
      if ("error" in checked) return { status: 400, body: { error: checked.error } };
      const count = await database.query<Row>("select count(*)::int as count from leave_requests where requester_id = $1", [employee.id]);
      if (Number(count[0]?.count ?? 0) >= REQUEST_LIMIT) return { status: 429, body: { error: "وصل حد طلبات التسليم." } };
      const request: LeaveRequest = {
        id: id(),
        token: id(),
        ownerSub: actor.sub,
        requesterId: employee.id,
        requesterName: employee.name,
        requesterEmail: employee.email,
        assigneeId: checked.assignee.id,
        start: input.start ?? "",
        end: input.end ?? "",
        tasks: input.tasks ?? "",
        leftover: input.leftover ?? "",
        status: "awaiting_assignee",
        rejectReason: null,
        hrNote: null,
        decidedAt: null,
        issuedAt: null,
        createdAt: now,
      };
      await database.query(
        `insert into leave_requests
         (id, token, owner_sub, requester_id, requester_name, requester_email, assignee_id, start_on, end_on, tasks, leftover, status, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          request.id,
          request.token,
          request.ownerSub,
          request.requesterId,
          request.requesterName,
          request.requesterEmail,
          request.assigneeId,
          request.start,
          request.end,
          request.tasks,
          request.leftover,
          request.status,
          request.createdAt,
        ],
      );
      const href = `/approve/${request.token}`;
      const link = parsed.hostname === "faris.local" ? href : `${parsed.origin}${href}`;
      const letter = assigneeLetter(request, checked.assignee, requesterOf(request, list));
      const requester = requesterOf(request, list);
      const deliveries = await saveMails([
        {
          id: id(),
          requestId: request.id,
          to: checked.assignee.email,
          toName: checked.assignee.name,
          subject: `مهام انسندت لك من ${requester.name}`,
          body: `${letter}\n\nالرابط: ${link}`,
          href,
          createdAt: now,
        },
        {
          id: id(),
          requestId: request.id,
          to: requester.email,
          toName: requester.name,
          subject: `انرسل طلب إجازتك إلى ${checked.assignee.name}`,
          body: `انرسل الطلب إلى ${checked.assignee.name} على ${checked.assignee.email}. الموافقة تصير من بريدها، وبعدها الموارد البشرية تصدر النموذج.`,
          href: null,
          createdAt: now,
        },
      ]);
      await publishRequestId(request.id);
      return { status: 201, body: { ...view(request, list), mailed: deliveries[0] === "sent" } };
    }

    if (method === "GET" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      if (!employee) return companyOnly;
      const rows = await database.query<Row>("select * from leave_requests where token = $1", [parts[2]]);
      const request = rows[0] ? requestFrom(rows[0]) : null;
      if (!request || byId(list, request.assigneeId)?.id !== employee.id) return { status: 404, body: { error: "الرابط غير موجود." } };
      return { status: 200, body: view(request, list) };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      if (!employee) return companyOnly;
      const outcome = await database.transaction(async (query) => {
        const rows = await query<Row>("select * from leave_requests where token = $1 for update", [parts[2]]);
        const request = rows[0] ? requestFrom(rows[0]) : null;
        if (!request || byId(list, request.assigneeId)?.id !== employee.id) return { status: 404, body: { error: "الرابط غير موجود." } };
        if (request.status !== "awaiting_assignee") return { status: 409, body: { error: "الطلب اتحدد من قبل." } };
        const decision = payload.decision === "reject" ? "reject" : payload.decision === "approve" ? "approve" : null;
        if (!decision) return { status: 400, body: { error: "اختر الموافقة أو الرفض." } };
        const reason = clip(payload.reason, 500);
        if (decision === "reject" && reason.length < 2) return { status: 400, body: { error: "اكتب سبب الرفض." } };
        request.status = decision === "approve" ? "awaiting_hr" : "rejected";
        request.rejectReason = decision === "reject" ? reason : null;
        request.decidedAt = now;
        await query(
          "update leave_requests set status = $2, reject_reason = $3, decided_at = $4 where id = $1",
          [request.id, request.status, request.rejectReason, request.decidedAt],
        );
        return { status: 200, body: view(request, list), letters: decisionMails(request, now, id, list) };
      });
      if (outcome.letters) await saveMails(outcome.letters);
      if (outcome.status === 200) {
        const saved = await database.query<Row>("select id from leave_requests where token = $1", [parts[2]]);
        if (saved[0]) await publishRequestId(String(saved[0].id));
      }
      const { letters: _letters, ...result } = outcome;
      return result;
    }

    if (method === "GET" && parsed.pathname === "/api/hr") {
      if (!employee?.hr) return { status: 403, body: { error: "هذه الصفحة للموارد البشرية." } };
      const rows = await database.query<Row>("select * from leave_requests order by created_at desc limit 100");
      const local = rows.map((row) => view(requestFrom(row), list));
      const seen = new Set(local.map((item) => item.request.id));
      const extra = sharedHandovers.filter((request) => !seen.has(request.id)).map((request) => view(request, list));
      return { status: 200, body: [...local, ...extra] };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "hr" && parts[2]) {
      if (!employee?.hr) return { status: 403, body: { error: "هذا الإجراء للموارد البشرية." } };
      if (sharedHandovers.some((request) => request.id === parts[2])) {
        return { status: 409, body: { error: "هذا الطلب يتابع من نظام التسليم." } };
      }
      const outcome = await database.transaction(async (query) => {
        const rows = await query<Row>("select * from leave_requests where id = $1 for update", [parts[2]]);
        const request = rows[0] ? requestFrom(rows[0]) : null;
        if (!request) return { status: 404, body: { error: "الطلب غير موجود." } };
        if (request.status !== "awaiting_hr") return { status: 409, body: { error: "الطلب مو عند الموارد البشرية الآن." } };
        const action = payload.action === "return" ? "return" : payload.action === "issue" ? "issue" : null;
        if (!action) return { status: 400, body: { error: "حدد الإجراء." } };
        if (action === "return") {
          const note = clip(payload.note, 500);
          if (note.length < 2) return { status: 400, body: { error: "اكتب سبب الإرجاع." } };
          request.status = "returned";
          request.hrNote = note;
          await query("update leave_requests set status = $2, hr_note = $3 where id = $1", [request.id, request.status, note]);
          const requester = requesterOf(request, list);
          return {
            status: 200,
            body: view(request, list),
            letters: [
              {
                id: id(),
                requestId: request.id,
                to: requester.email,
                toName: requester.name,
                subject: "الموارد البشرية رجّعت الطلب",
                body: `الطلب رجع لأن: ${note}`,
                href: null,
                createdAt: now,
              },
            ],
          };
        }
        request.status = "issued";
        request.issuedAt = now;
        await query("update leave_requests set status = $2, issued_at = $3 where id = $1", [request.id, request.status, now]);
        return { status: 200, body: view(request, list), letters: issueMails(request, now, id, list) };
      });
      if (outcome.letters) await saveMails(outcome.letters);
      if (outcome.status === 200) await publishRequestId(parts[2]);
      const { letters: _letters, ...result } = outcome;
      return result;
    }

    if (method === "GET" && parts[0] === "api" && parts[1] === "form" && parts[2]) {
      if (!employee) return companyOnly;
      const rows = await database.query<Row>("select * from leave_requests where id = $1", [parts[2]]);
      const request = rows[0] ? requestFrom(rows[0]) : null;
      if (!request) return { status: 404, body: { error: "النموذج غير موجود." } };
      const requester = requesterOf(request, list);
      const assignee = byId(list, request.assigneeId);
      const manager = byId(list, requester.managerId);
      const allowed = owns(actor, request) || employee.hr || [requester, assignee, manager].some((person) => person?.id === employee.id);
      if (!allowed) return { status: 404, body: { error: "النموذج غير موجود." } };
      if (request.status !== "issued") return { status: 409, body: { error: "النموذج ما صدر بعد." } };
      return { status: 200, body: view(request, list) };
    }

    return { status: 404, body: { error: "غير موجود." } };
  }

  return { dispatch, login, loginOpen, requestCode, logout, logoutOpen, sessionActor, openSession, account, openAccount };
}
