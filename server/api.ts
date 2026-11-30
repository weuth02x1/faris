import { randomBytes } from "node:crypto";
import { turn, type Draft } from "../src/dialogue";
import type { Employee } from "../src/directory";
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
import { type Database, shared } from "./db";
import { deliverMail } from "./mailer";
import { ollamaStatus, phraseReply } from "./ollama";
import { hashPassword, verifyPassword } from "./passwords";

const REQUEST_LIMIT = 40;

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

export function createApi(database: Database = shared()) {
  async function people() {
    const rows = await database.query("select * from employees order by name");
    return rows.map(employeeFrom);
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
    for (const letter of letters) {
      const delivery = await deliverMail(letter);
      await database.query(
        `insert into mails (id, request_id, to_email, to_name, subject, body, href, delivery, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [letter.id, letter.requestId, letter.to, letter.toName, letter.subject, letter.body.slice(0, 4000), letter.href, delivery, letter.createdAt],
      );
    }
  }

  async function noteFailure(actor: Actor, attempt: Row[], lockedUntil: Date | null) {
    const expired = Boolean(lockedUntil && lockedUntil.getTime() <= Date.now());
    const fresh = !attempt[0] || expired ? 1 : Number(attempt[0]?.failures ?? 0) + 1;
    const until = fresh >= 8 ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : null;
    await database.query(
      `insert into login_attempts (viewer_sub, failures, locked_until) values ($1,$2,$3)
       on conflict (viewer_sub) do update set failures = $2, locked_until = $3`,
      [actor.sub, fresh, until],
    );
  }

  async function account(actor: Actor) {
    const rows = actor.emailVerified
      ? await database.query<Row>("select (password_hash is not null) as has_password from employees where lower(email) = lower($1)", [actor.email])
      : [];
    return {
      name: actor.name || actor.email,
      email: actor.email,
      title: "",
      hr: false,
      employee: false,
      registered: rows.length > 0,
      hasPassword: rows[0]?.has_password === true,
    };
  }

  async function login(actor: Actor, body?: unknown) {
    if (!actor?.emailVerified || !actor.sub || !actor.email) return { status: 401, body: { error: "سجل الدخول." } };
    const attempt = await database.query<Row>("select failures, locked_until from login_attempts where viewer_sub = $1", [actor.sub]);
    const lockedUntil = attempt[0]?.locked_until ? new Date(String(attempt[0].locked_until)) : null;
    if (lockedUntil && lockedUntil.getTime() > Date.now() && Number(attempt[0]?.failures ?? 0) >= 8) {
      return { status: 429, body: { error: "محاولات كثيرة. جرّب بعد قليل." } };
    }
    const payload = body && typeof body === "object" ? (body as { email?: unknown; password?: unknown }) : {};
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const password = typeof payload.password === "string" ? payload.password : "";
    const rows = await database.query<Row>(
      "select id, name, email, title, hr, password_hash from employees where lower(email) = lower($1)",
      [actor.email],
    );
    const employee = rows[0];
    if (!employee || !sameEmail(String(employee.email), email)) {
      await noteFailure(actor, attempt, lockedUntil);
      return { status: 403, body: { error: "الدخول يكون بإيميل حسابك إذا كان ضمن موظفي الشركة." } };
    }
    if (password.length < 8 || password.length > 200) {
      return { status: 400, body: { error: "كلمة المرور ٨ أحرف على الأقل." } };
    }
    const stored = typeof employee.password_hash === "string" ? employee.password_hash : "";
    if (!stored) {
      await database.query("update employees set password_hash = $2 where id = $1 and password_hash is null", [employee.id, await hashPassword(password)]);
    } else if (!(await verifyPassword(password, stored))) {
      await noteFailure(actor, attempt, lockedUntil);
      return { status: 403, body: { error: "الإيميل أو كلمة المرور غير صحيحة." } };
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
      },
      sessionId,
    };
  }

  async function logout(actor: Actor, sessionId: string) {
    if (actor?.sub && sessionId) {
      await database.query("delete from sessions where id = $1 and viewer_sub = $2", [sessionId, actor.sub]);
    }
    return { status: 200, body: { ok: true } };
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
    if (!row || !sameEmail(String(row.email), actor.email)) return null;
    return { sub: `staff:${row.id}`, email: String(row.email), name: String(row.name), emailVerified: true };
  }

  async function dispatch(method: string, url: string, body?: unknown, actor?: Actor | null) {
    const parsed = new URL(url, "http://faris.local");
    const parts = parsed.pathname.split("/").filter(Boolean);
    const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    if (!actor?.sub || !actor.email) return { status: 401, body: { error: "سجل الدخول." } };

    const list = await people();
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
        },
      };
    }

    if (method === "GET" && parsed.pathname === "/api/directory") {
      if (!employee) return companyOnly;
      return {
        status: 200,
        body: list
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

    if (method === "POST" && parsed.pathname === "/api/chat") {
      if (!employee) return companyOnly;
      const draft = payload.draft as Draft;
      const message = clip(payload.text, 2000);
      const result = turn(draft, message);
      const phrased = await phraseReply(`قل للموظف هذا الرد بالمعنى نفسه، باختصار:\n${result.say}`);
      return { status: 200, body: { ...result, say: phrased ?? result.say, engine: phrased ? "ollama" : "rules" } };
    }

    if (method === "POST" && parsed.pathname === "/api/requests") {
      if (!employee) return companyOnly;
      const input = {
        recipientId: typeof payload.recipientId === "string" ? payload.recipientId : null,
        start: clip(payload.start, 80) || null,
        end: clip(payload.end, 80) || null,
        tasks: clip(payload.tasks, 2000) || null,
        leftover: clip(payload.leftover, 2000) || null,
      };
      const checked = checkLeave(input, { id: employee.id, email: employee.email }, list);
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
      const letter = assigneeLetter(request, checked.assignee, requesterOf(request, list));
      const written = await phraseReply(`اكتب إيميلًا قصيرًا بهذا المحتوى، واذكر الرابط ${href}:\n${letter}`);
      const requester = requesterOf(request, list);
      await saveMails([
        {
          id: id(),
          requestId: request.id,
          to: checked.assignee.email,
          toName: checked.assignee.name,
          subject: `تسليم مهام أثناء إجازة ${requester.name}`,
          body: written ?? `${letter}\n\nالرابط: ${href}`,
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
      return { status: 201, body: view(request, list) };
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
      const { letters: _letters, ...result } = outcome;
      return result;
    }

    if (method === "GET" && parsed.pathname === "/api/hr") {
      if (!employee?.hr) return { status: 403, body: { error: "هذه الصفحة للموارد البشرية." } };
      const rows = await database.query<Row>("select * from leave_requests order by created_at desc limit 100");
      return { status: 200, body: rows.map((row) => view(requestFrom(row), list)) };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "hr" && parts[2]) {
      if (!employee?.hr) return { status: 403, body: { error: "هذا الإجراء للموارد البشرية." } };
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

  return { dispatch, login, logout, sessionActor, account };
}
