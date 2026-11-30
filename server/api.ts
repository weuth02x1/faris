import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { turn, type Draft } from "../src/dialogue";
import { employeeById, employees } from "../src/directory";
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
import { ollamaStatus, phraseReply } from "./ollama";
import { passwordOk } from "./session";

const loginFailures = new Map<string, { count: number; until: number }>();

function tooManyLogins(email: string) {
  const row = loginFailures.get(email);
  return Boolean(row && row.until > Date.now() && row.count >= 8);
}

function noteLogin(email: string, ok: boolean) {
  if (ok) {
    loginFailures.delete(email);
    return;
  }
  const row = loginFailures.get(email);
  const count = (row && row.until > Date.now() ? row.count : 0) + 1;
  loginFailures.set(email, { count, until: Date.now() + 10 * 60 * 1000 });
}

type Store = { requests: LeaveRequest[]; mails: Mail[] };

export type Actor = { sub: string; email: string; name: string; emailVerified: boolean };

function emptyStore(): Store {
  return { requests: [], mails: [] };
}

export function createApi(file = path.join(os.tmpdir(), "faris", "handover-local.json")) {
  function load(): Store {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as Store;
    } catch {
      return emptyStore();
    }
  }

  function writeStore(store: Store) {
    const folder = path.dirname(file);
    fs.mkdirSync(folder, { recursive: true });
    const tmp = path.join(folder, `.${path.basename(file)}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  async function locked<T>(fn: (store: Store, mark: () => void) => T | Promise<T>) {
    const lock = `${file}.lock`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const started = Date.now();
    let handle: number | undefined;
    while (handle === undefined) {
      try {
        handle = fs.openSync(lock, "wx", 0o600);
      } catch {
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) fs.rmSync(lock, { force: true });
        } catch {
          /* another request took the lock */
        }
        if (Date.now() - started > 2_000) throw new Error("busy");
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    }
    let dirty = false;
    try {
      const store = load();
      const result = await fn(store, () => {
        dirty = true;
      });
      if (dirty) writeStore(store);
      return result;
    } finally {
      fs.closeSync(handle);
      fs.rmSync(lock, { force: true });
    }
  }

  function id() {
    return randomBytes(8).toString("hex");
  }

  function verifiedEmployee(actor: Actor) {
    if (actor.emailVerified !== true) return null;
    return employees.find((person) => sameEmail(person.email, actor.email)) ?? null;
  }

  function profile(actor: Actor) {
    const employee = verifiedEmployee(actor);
    return {
      employee,
      hr: Boolean(employee?.hr),
      id: employee?.id ?? actor.sub,
      name: employee?.name ?? (actor.name || actor.email),
      email: employee?.email ?? actor.email,
    };
  }

  function view(request: LeaveRequest) {
    const assignee = employeeById(request.assigneeId);
    const requester = requesterOf(request);
    const manager = employeeById(requester.managerId);
    const { token: _token, ownerSub: _owner, ...safe } = request;
    return { request: safe, assignee, requester, manager };
  }

  function owns(actor: Actor, request: LeaveRequest) {
    return actor.sub === request.ownerSub;
  }

  function mailFor(actor: Actor, store: Store) {
    const employee = verifiedEmployee(actor);
    if (!employee) return [];
    return store.mails.filter((letter) => sameEmail(letter.to, employee.email));
  }

  function canSeeForm(actor: Actor, request: LeaveRequest) {
    if (owns(actor, request)) return true;
    const employee = verifiedEmployee(actor);
    if (!employee) return false;
    if (employee.hr) return true;
    const requester = requesterOf(request);
    const assignee = employeeById(request.assigneeId);
    const manager = employeeById(requester.managerId);
    return [requester, assignee, manager].some((person) => person?.id === employee.id);
  }

  function canDecide(actor: Actor, request: LeaveRequest) {
    const employee = verifiedEmployee(actor);
    const assignee = employeeById(request.assigneeId);
    return Boolean(employee && assignee && employee.id === assignee.id);
  }

  async function dispatch(method: string, url: string, body?: unknown, actor?: Actor | null) {
    const parsed = new URL(url, "http://faris.local");
    const parts = parsed.pathname.split("/").filter(Boolean);
    const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};

    if (method === "POST" && parsed.pathname === "/api/login") {
      const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
      const password = typeof payload.password === "string" ? payload.password : "";
      if (tooManyLogins(email)) return { status: 429, body: { error: "محاولات كثيرة. جرّب بعد قليل." } };
      const employee = employees.find((person) => person.email.toLowerCase() === email);
      const verdict = passwordOk(password);
      if (verdict === "missing") return { status: 503, body: { error: "كلمة مرور الشركة ما انضبطت بعد." } };
      if (!employee || verdict !== "ok") {
        noteLogin(email || "unknown", false);
        return { status: 401, body: { error: "الإيميل أو كلمة المرور غير صحيحة." } };
      }
      noteLogin(email, true);
      return {
        status: 200,
        body: {
          name: employee.name,
          email: employee.email,
          title: employee.title,
          hr: Boolean(employee.hr),
          employee: true,
        },
        sessionEmployeeId: employee.id,
      };
    }

    if (method === "POST" && parsed.pathname === "/api/logout") {
      return { status: 200, body: { ok: true }, clearSession: true };
    }

    if (!actor?.sub || !actor.email) return { status: 401, body: { error: "سجل الدخول." } };
    const who = profile(actor);
    const now = new Date().toISOString();
    const staff = who.employee;
    const companyOnly = { status: 403, body: { error: "الدخول لموظفي الفارس فقط." } };

    if (method === "GET" && parsed.pathname === "/api/me") {
      return {
        status: 200,
        body: {
          name: staff ? who.name : actor.name || actor.email,
          email: actor.email,
          title: staff?.title ?? "",
          hr: Boolean(staff?.hr),
          employee: Boolean(staff),
        },
      };
    }

    if (method === "GET" && parsed.pathname === "/api/directory") {
      if (!staff) return companyOnly;
      return {
        status: 200,
        body: employees
          .filter((person) => person.id !== staff.id)
          .map((person) => ({ id: person.id, name: person.name, department: person.department })),
      };
    }

    if (method === "GET" && parsed.pathname === "/api/ollama") {
      return { status: 200, body: await ollamaStatus() };
    }

    if (method === "GET" && parsed.pathname === "/api/mail") {
      if (!staff) return companyOnly;
      return { status: 200, body: await locked((store) => mailFor(actor, store)) };
    }

    if (method === "POST" && parsed.pathname === "/api/chat") {
      if (!staff) return companyOnly;
      const draft = payload.draft as Draft;
      const text = typeof payload.text === "string" ? payload.text.slice(0, 2000) : "";
      const result = turn(draft, text);
      const phrased = await phraseReply(`قل للموظف هذا الرد بالمعنى نفسه، باختصار:\n${result.say}`);
      return { status: 200, body: { ...result, say: phrased ?? result.say, engine: phrased ? "ollama" : "rules" } };
    }

    if (method === "POST" && parsed.pathname === "/api/requests") {
      if (!staff) return companyOnly;
      const checked = checkLeave(
        {
          recipientId: typeof payload.recipientId === "string" ? payload.recipientId : null,
          start: typeof payload.start === "string" ? payload.start : null,
          end: typeof payload.end === "string" ? payload.end : null,
          tasks: typeof payload.tasks === "string" ? payload.tasks : null,
          leftover: typeof payload.leftover === "string" ? payload.leftover : null,
        },
        { id: who.id, email: who.email },
      );
      if ("error" in checked) return { status: 400, body: { error: checked.error } };
      const request: LeaveRequest = {
        id: id(),
        token: id(),
        ownerSub: actor.sub,
        requesterId: staff.id,
        requesterName: who.name,
        requesterEmail: who.email,
        assigneeId: checked.assignee.id,
        start: payload.start as string,
        end: payload.end as string,
        tasks: payload.tasks as string,
        leftover: payload.leftover as string,
        status: "awaiting_assignee",
        rejectReason: null,
        hrNote: null,
        decidedAt: null,
        issuedAt: null,
        createdAt: now,
      };
      const href = `/approve/${request.token}`;
      const letter = assigneeLetter(request, checked.assignee, requesterOf(request));
      const written = await phraseReply(`اكتب إيميلًا قصيرًا بهذا المحتوى، واذكر الرابط ${href}:\n${letter}`);
      const requester = requesterOf(request);
      await locked((store, mark) => {
        mark();
        store.requests.unshift(request);
        store.mails.unshift(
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
        );
      });
      return { status: 201, body: view(request) };
    }

    if (method === "GET" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      if (!staff) return companyOnly;
      const request = await locked((store) => store.requests.find((item) => item.token === parts[2]));
      if (!request || !canDecide(actor, request)) return { status: 404, body: { error: "الرابط غير موجود." } };
      return { status: 200, body: view(request) };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      if (!staff) return companyOnly;
      const outcome = await locked((store, mark) => {
      const request = store.requests.find((item) => item.token === parts[2]);
      if (!request || !canDecide(actor, request)) return { status: 404, body: { error: "الرابط غير موجود." } };
      if (request.status !== "awaiting_assignee") return { status: 409, body: { error: "الطلب اتحدد من قبل." } };
      const decision = payload.decision === "reject" ? "reject" : payload.decision === "approve" ? "approve" : null;
      if (!decision) return { status: 400, body: { error: "اختر الموافقة أو الرفض." } };
      const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
      if (decision === "reject" && reason.length < 2) return { status: 400, body: { error: "اكتب سبب الرفض." } };
      mark();
      request.status = decision === "approve" ? "awaiting_hr" : "rejected";
      request.rejectReason = decision === "reject" ? reason : null;
      request.decidedAt = now;
      store.mails.unshift(...decisionMails(request, now, id));
      return { status: 200, body: view(request) };
      });
      return outcome;
    }

    if (method === "GET" && parsed.pathname === "/api/hr") {
      if (!who.hr) return { status: 403, body: { error: "هذه الصفحة للموارد البشرية." } };
      return { status: 200, body: await locked((store) => store.requests.map(view)) };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "hr" && parts[2]) {
      if (!who.hr) return { status: 403, body: { error: "هذا الإجراء للموارد البشرية." } };
      const outcome = await locked((store, mark) => {
      const request = store.requests.find((item) => item.id === parts[2]);
      if (!request) return { status: 404, body: { error: "الطلب غير موجود." } };
      if (request.status !== "awaiting_hr") return { status: 409, body: { error: "الطلب مو عند الموارد البشرية الآن." } };
      const action = payload.action === "return" ? "return" : payload.action === "issue" ? "issue" : null;
      if (!action) return { status: 400, body: { error: "حدد الإجراء." } };
      if (action === "return") {
        const note = typeof payload.note === "string" ? payload.note.trim() : "";
        if (note.length < 2) return { status: 400, body: { error: "اكتب سبب الإرجاع." } };
        mark();
        request.status = "returned";
        request.hrNote = note;
        const requester = requesterOf(request);
        store.mails.unshift({
          id: id(),
          requestId: request.id,
          to: requester.email,
          toName: requester.name,
          subject: "الموارد البشرية رجّعت الطلب",
          body: `الطلب رجع لأن: ${note}`,
          href: null,
          createdAt: now,
        });
      } else {
        mark();
        request.status = "issued";
        request.issuedAt = now;
        store.mails.unshift(...issueMails(request, now, id));
      }
      return { status: 200, body: view(request) };
      });
      return outcome;
    }

    if (method === "GET" && parts[0] === "api" && parts[1] === "form" && parts[2]) {
      if (!staff) return companyOnly;
      const request = await locked((store) => store.requests.find((item) => item.id === parts[2]));
      if (!request || !canSeeForm(actor, request)) return { status: 404, body: { error: "النموذج غير موجود." } };
      if (request.status !== "issued") return { status: 409, body: { error: "النموذج ما صدر بعد." } };
      return { status: 200, body: view(request) };
    }

    return { status: 404, body: { error: "غير موجود." } };
  }

  return { dispatch };
}
