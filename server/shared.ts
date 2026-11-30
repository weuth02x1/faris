import type { LeaveRequest } from "../src/handover";

export type SharedPerson = {
  id: string;
  email: string;
  name: string;
  nameEn: string;
  employeeNumber: string;
  title: string;
  titleEn: string;
  department: string;
  departmentEn: string;
  section: string;
  sectionEn: string;
  branchId: string;
  managerId: string | null;
  hr: boolean;
  role: string;
  approved: boolean;
};

export type SharedRequest = {
  id: string;
  source: "faris" | "handover";
  status: string;
  requesterEmail: string;
  document: Record<string, unknown>;
};

export type SharedLink = {
  ready(): boolean;
  pullPeople(): Promise<SharedPerson[] | null>;
  pushPerson(person: SharedPerson): Promise<void>;
  pullRequests(): Promise<SharedRequest[] | null>;
  pushRequest(request: SharedRequest): Promise<void>;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const farisStatuses = new Set(["awaiting_assignee", "rejected", "awaiting_hr", "returned", "issued"]);
const handoverStatuses = new Set(["draft", "pending_acceptance", "pending_manager", "pending_hr", "returned", "approved"]);

export function createShared(env: NodeJS.ProcessEnv = process.env, fetcher: FetchLike = fetch): SharedLink {
  function credentials() {
    const url = env.SUPABASE_URL?.trim() ?? "";
    const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
    if (!url || !key) return null;
    try {
      if (new URL(url).protocol !== "https:") return null;
    } catch {
      return null;
    }
    return { url: url.replace(/\/$/, ""), key };
  }

  function ready() {
    return credentials() !== null;
  }

  async function call(path: string, init?: RequestInit): Promise<unknown | null> {
    const creds = credentials();
    if (!creds) return null;
    const response = await fetcher(`${creds.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: creds.key,
        authorization: `Bearer ${creds.key}`,
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`shared ${response.status}`);
    const raw = await response.text();
    if (!raw) return [];
    return JSON.parse(raw) as unknown;
  }

  async function pullPeople() {
    const rows = await call("shared_employees?select=*&order=name.asc&limit=200");
    if (!Array.isArray(rows)) return null;
    return rows.map(personFrom).filter((person): person is SharedPerson => person !== null);
  }

  async function pushPerson(person: SharedPerson) {
    if (!ready() || !safeId(person.id)) return;
    await call("shared_employees?on_conflict=id", {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ ...rowFromPerson(person), updated_at: new Date().toISOString() }),
    });
  }

  async function pullRequests() {
    const rows = await call("shared_requests?select=*&order=updated_at.desc&limit=200");
    if (!Array.isArray(rows)) return null;
    return rows.map(requestFrom).filter((request): request is SharedRequest => request !== null);
  }

  async function pushRequest(request: SharedRequest) {
    if (!ready() || !safeId(request.id)) return;
    const body = JSON.stringify({ ...request.document, source: request.source });
    if (body.length > 100_000) return;
    await call("shared_requests?on_conflict=id", {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: request.id,
        source: request.source,
        status: request.status.slice(0, 40),
        requester_email: request.requesterEmail.slice(0, 160),
        document: request.document,
        updated_at: new Date().toISOString(),
      }),
    });
  }

  return { ready, pullPeople, pushPerson, pullRequests, pushRequest };
}

export const companyShared = createShared();

export function farisDocument(request: LeaveRequest): Record<string, unknown> {
  return {
    source: "faris",
    id: request.id,
    requesterId: request.requesterId,
    requesterName: request.requesterName,
    requesterEmail: request.requesterEmail,
    assigneeId: request.assigneeId,
    start: request.start,
    end: request.end,
    tasks: request.tasks,
    leftover: request.leftover,
    status: request.status,
    rejectReason: request.rejectReason,
    hrNote: request.hrNote,
    decidedAt: request.decidedAt,
    issuedAt: request.issuedAt,
    createdAt: request.createdAt,
  };
}

export function leaveFromShared(document: Record<string, unknown>): LeaveRequest | null {
  if (document.source === "faris") return leaveFromFaris(document);
  if (document.source === "handover") return leaveFromHandover(document);
  return null;
}

function leaveFromFaris(document: Record<string, unknown>): LeaveRequest | null {
  const status = text(document.status);
  if (!farisStatuses.has(status) || !safeId(text(document.id))) return null;
  return {
    id: text(document.id),
    token: "",
    ownerSub: "",
    requesterId: text(document.requesterId),
    requesterName: text(document.requesterName).slice(0, 80),
    requesterEmail: text(document.requesterEmail).slice(0, 160),
    assigneeId: text(document.assigneeId),
    start: text(document.start).slice(0, 80),
    end: text(document.end).slice(0, 80),
    tasks: text(document.tasks).slice(0, 2000),
    leftover: text(document.leftover).slice(0, 2000),
    status: status as LeaveRequest["status"],
    rejectReason: text(document.rejectReason) || null,
    hrNote: text(document.hrNote) || null,
    decidedAt: text(document.decidedAt) || null,
    issuedAt: text(document.issuedAt) || null,
    createdAt: text(document.createdAt),
  };
}

function leaveFromHandover(document: Record<string, unknown>): LeaveRequest | null {
  const status = text(document.status);
  const employee = record(document.employee);
  if (!employee || !handoverStatuses.has(status) || !safeId(text(document.id))) return null;
  const tasks = Array.isArray(document.tasks) ? document.tasks : [];
  const first = record(tasks[0]);
  const names = tasks
    .map((task) => text(record(task)?.title))
    .filter(Boolean)
    .join("\n")
    .slice(0, 2000);
  return {
    id: text(document.id),
    token: "",
    ownerSub: "",
    requesterId: text(employee.id),
    requesterName: text(employee.nameAr).slice(0, 80),
    requesterEmail: text(employee.email).slice(0, 160),
    assigneeId: text(first?.assigneeId),
    start: text(document.lastWorkingDay).slice(0, 80),
    end: text(document.returnDate).slice(0, 80),
    tasks: names,
    leftover: text(document.generalNotes).slice(0, 2000),
    status: handoverToFaris(status),
    rejectReason: null,
    hrNote: null,
    decidedAt: null,
    issuedAt: status === "approved" ? text(document.finalizedAt) || null : null,
    createdAt: text(document.createdAt),
  };
}

function handoverToFaris(status: string): LeaveRequest["status"] {
  if (status === "pending_manager" || status === "pending_hr") return "awaiting_hr";
  if (status === "returned") return "returned";
  if (status === "approved") return "issued";
  return "awaiting_assignee";
}

function personFrom(row: unknown): SharedPerson | null {
  const record = row && typeof row === "object" ? (row as Record<string, unknown>) : null;
  if (!record || !safeId(text(record.id)) || !text(record.email).includes("@")) return null;
  return {
    id: text(record.id),
    email: text(record.email).toLowerCase(),
    name: text(record.name).slice(0, 80),
    nameEn: text(record.name_en).slice(0, 80),
    employeeNumber: text(record.employee_number).slice(0, 20),
    title: text(record.title).slice(0, 80),
    titleEn: text(record.title_en).slice(0, 80),
    department: text(record.department).slice(0, 80),
    departmentEn: text(record.department_en).slice(0, 80),
    section: text(record.section).slice(0, 80),
    sectionEn: text(record.section_en).slice(0, 80),
    branchId: text(record.branch_id).slice(0, 40),
    managerId: text(record.manager_id) && safeId(text(record.manager_id)) ? text(record.manager_id) : null,
    hr: record.hr === true || record.role === "hr",
    role: text(record.role).slice(0, 20),
    approved: record.approved !== false,
  };
}

function rowFromPerson(person: SharedPerson) {
  return {
    id: person.id,
    email: person.email.toLowerCase(),
    name: person.name,
    name_en: person.nameEn,
    employee_number: person.employeeNumber,
    title: person.title,
    title_en: person.titleEn,
    department: person.department,
    department_en: person.departmentEn,
    section: person.section,
    section_en: person.sectionEn,
    branch_id: person.branchId,
    manager_id: person.managerId,
    hr: person.hr,
    role: person.role,
    approved: person.approved,
  };
}

function requestFrom(row: unknown): SharedRequest | null {
  const record = row && typeof row === "object" ? (row as Record<string, unknown>) : null;
  const document = record?.document;
  if (!record || !safeId(text(record.id)) || !document || typeof document !== "object" || Array.isArray(document)) return null;
  const source = record.source === "handover" ? "handover" : record.source === "faris" ? "faris" : null;
  if (!source) return null;
  return {
    id: text(record.id),
    source,
    status: text(record.status).slice(0, 40),
    requesterEmail: text(record.requester_email).slice(0, 160),
    document: document as Record<string, unknown>,
  };
}

function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function safeId(value: string) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(value);
}
