import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { turn, type Draft } from "../src/dialogue";
import { employeeById } from "../src/directory";
import {
  assigneeLetter,
  checkLeave,
  decisionMails,
  issueMails,
  type LeaveRequest,
  type Mail,
} from "../src/handover";
import { ollamaStatus, phraseReply } from "./ollama";

type Store = { requests: LeaveRequest[]; mails: Mail[] };

function emptyStore(): Store {
  return { requests: [], mails: [] };
}

export function createApi(file = path.join(process.cwd(), "data", "handover.json")) {
  function load(): Store {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as Store;
    } catch {
      return emptyStore();
    }
  }

  function save(store: Store) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(store, null, 2));
  }

  function id() {
    return randomBytes(8).toString("hex");
  }

  function view(request: LeaveRequest) {
    const assignee = employeeById(request.assigneeId);
    const requester = employeeById(request.requesterId);
    const manager = employeeById(requester?.managerId);
    return { request, assignee, requester, manager };
  }

  async function dispatch(method: string, url: string, body?: unknown) {
    const parsed = new URL(url, "http://faris.local");
    const parts = parsed.pathname.split("/").filter(Boolean);
    const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const store = load();
    const now = new Date().toISOString();

    if (method === "GET" && parsed.pathname === "/api/directory") {
      const { employees } = await import("../src/directory");
      return { status: 200, body: employees };
    }

    if (method === "GET" && parsed.pathname === "/api/ollama") {
      return { status: 200, body: await ollamaStatus() };
    }

    if (method === "GET" && parsed.pathname === "/api/mail") {
      return { status: 200, body: store.mails };
    }

    if (method === "POST" && parsed.pathname === "/api/chat") {
      const draft = payload.draft as Draft;
      const text = typeof payload.text === "string" ? payload.text : "";
      const result = turn(draft, text);
      const phrased = await phraseReply(
        `قل للموظف هذا الرد بالمعنى نفسه، باختصار:\n${result.say}`,
      );
      return { status: 200, body: { ...result, say: phrased ?? result.say, engine: phrased ? "ollama" : "rules" } };
    }

    if (method === "POST" && parsed.pathname === "/api/requests") {
      const checked = checkLeave({
        recipientId: typeof payload.recipientId === "string" ? payload.recipientId : null,
        start: typeof payload.start === "string" ? payload.start : null,
        end: typeof payload.end === "string" ? payload.end : null,
        tasks: typeof payload.tasks === "string" ? payload.tasks : null,
        leftover: typeof payload.leftover === "string" ? payload.leftover : null,
      });
      if ("error" in checked) return { status: 400, body: { error: checked.error } };
      const requester = employeeById("shahad");
      if (!requester) return { status: 500, body: { error: "بيانات مقدمة الطلب ناقصة." } };
      const request: LeaveRequest = {
        id: id(),
        token: id(),
        requesterId: requester.id,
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
      const letter = assigneeLetter(request, checked.assignee, requester);
      const written = await phraseReply(`اكتب إيميلًا قصيرًا بهذا المحتوى، واذكر الرابط ${href}:\n${letter}`);
      store.requests.unshift(request);
      store.mails.unshift({
        id: id(),
        requestId: request.id,
        to: checked.assignee.email,
        toName: checked.assignee.name,
        subject: `تسليم مهام أثناء إجازة ${requester.name}`,
        body: written ?? `${letter}\n\nالرابط: ${href}`,
        href,
        createdAt: now,
      });
      save(store);
      return { status: 201, body: view(request) };
    }

    if (method === "GET" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      const request = store.requests.find((item) => item.token === parts[2]);
      if (!request) return { status: 404, body: { error: "الرابط غير موجود." } };
      return { status: 200, body: view(request) };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      const request = store.requests.find((item) => item.token === parts[2]);
      if (!request) return { status: 404, body: { error: "الرابط غير موجود." } };
      if (request.status !== "awaiting_assignee") return { status: 409, body: { error: "الطلب اتحدد من قبل." } };
      const decision = payload.decision === "reject" ? "reject" : payload.decision === "approve" ? "approve" : null;
      if (!decision) return { status: 400, body: { error: "اختر الموافقة أو الرفض." } };
      const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
      if (decision === "reject" && reason.length < 2) return { status: 400, body: { error: "اكتب سبب الرفض." } };
      request.status = decision === "approve" ? "awaiting_hr" : "rejected";
      request.rejectReason = decision === "reject" ? reason : null;
      request.decidedAt = now;
      store.mails.unshift(...decisionMails(request, now, id));
      save(store);
      return { status: 200, body: view(request) };
    }

    if (method === "GET" && parsed.pathname === "/api/hr") {
      return { status: 200, body: store.requests.map(view) };
    }

    if (method === "POST" && parts[0] === "api" && parts[1] === "hr" && parts[2]) {
      const request = store.requests.find((item) => item.id === parts[2]);
      if (!request) return { status: 404, body: { error: "الطلب غير موجود." } };
      if (request.status !== "awaiting_hr") return { status: 409, body: { error: "الطلب مو عند الموارد البشرية الآن." } };
      const action = payload.action === "return" ? "return" : payload.action === "issue" ? "issue" : null;
      if (!action) return { status: 400, body: { error: "حدد الإجراء." } };
      if (action === "return") {
        const note = typeof payload.note === "string" ? payload.note.trim() : "";
        if (note.length < 2) return { status: 400, body: { error: "اكتب سبب الإرجاع." } };
        request.status = "returned";
        request.hrNote = note;
        const requester = employeeById(request.requesterId);
        if (requester) {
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
        }
      } else {
        request.status = "issued";
        request.issuedAt = now;
        store.mails.unshift(...issueMails(request, now, id));
      }
      save(store);
      return { status: 200, body: view(request) };
    }

    if (method === "GET" && parts[0] === "api" && parts[1] === "form" && parts[2]) {
      const request = store.requests.find((item) => item.id === parts[2]);
      if (!request) return { status: 404, body: { error: "النموذج غير موجود." } };
      if (request.status !== "issued") return { status: 409, body: { error: "النموذج ما صدر بعد." } };
      return { status: 200, body: view(request) };
    }

    return { status: 404, body: { error: "غير موجود." } };
  }

  return { dispatch };
}
