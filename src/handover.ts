import { companyDomain, employees, type Employee } from "./directory";

export type RequestStatus = "awaiting_assignee" | "rejected" | "awaiting_hr" | "returned" | "issued";

export type LeaveRequest = {
  id: string;
  token: string;
  ownerSub: string;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  assigneeId: string;
  start: string;
  end: string;
  tasks: string;
  leftover: string;
  status: RequestStatus;
  rejectReason: string | null;
  hrNote: string | null;
  decidedAt: string | null;
  issuedAt: string | null;
  createdAt: string;
};

export type Mail = {
  id: string;
  requestId: string;
  to: string;
  toName: string;
  subject: string;
  body: string;
  href: string | null;
  createdAt: string;
};

export type LeaveInput = {
  recipientId: string | null;
  start: string | null;
  end: string | null;
  tasks: string | null;
  leftover: string | null;
};

export function companyEmail(email: string) {
  return email.toLowerCase().endsWith(`@${companyDomain}`);
}

export function checkLeave(
  input: LeaveInput,
  requester: { id: string; email: string },
  people: Employee[] = employees,
): { assignee: Employee } | { error: string } {
  const assignee = people.find((person) => person.id === input.recipientId) ?? null;
  if (!assignee) return { error: "الموظف مو موجود في دليل الشركة." };
  if (assignee.id === requester.id || sameEmail(assignee.email, requester.email)) {
    return { error: "المهام تنسند لموظف ثاني." };
  }
  if (!companyEmail(assignee.email)) return { error: "الإيميل خارج نطاق الفارس." };
  if (!input.start || !input.end || !input.tasks || !input.leftover) {
    return { error: "بيانات الإجازة ناقصة." };
  }
  return { assignee };
}

export function sameEmail(left: string, right: string) {
  return left.toLowerCase() === right.toLowerCase();
}

export function requesterOf(request: LeaveRequest, people: Employee[] = employees): Employee {
  return (
    people.find((person) => person.id === request.requesterId) ?? {
      id: request.requesterId,
      name: request.requesterName,
      email: request.requesterEmail,
      employeeNumber: "—",
      title: "موظف",
      department: "—",
      managerId: null,
    }
  );
}

export function describeLeave(request: LeaveRequest, assignee: Employee, requester: Employee) {
  return [
    `${requester.name} بتطلع إجازة من ${request.start} إلى ${request.end}.`,
    `المهام: ${request.tasks}`,
    `الباقي: ${request.leftover}`,
    `تنسند إلى ${assignee.name} على ${assignee.email}.`,
  ].join("\n");
}

export function assigneeLetter(request: LeaveRequest, assignee: Employee, requester: Employee) {
  return [
    `${requester.name} أسند لك مهام أثناء الإجازة.`,
    `المهام: ${request.tasks}`,
    `الباقي: ${request.leftover}`,
    `من ${request.start} إلى ${request.end}.`,
    "",
    "هل توافقين؟ افتحي الرابط ووافقي. وإذا ما يناسبك، ارفضي واكتبي السبب.",
  ].join("\n");
}

export function decisionMails(request: LeaveRequest, now: string, mailId: () => string, people: Employee[] = employees): Mail[] {
  const assignee = people.find((person) => person.id === request.assigneeId) ?? null;
  const requester = requesterOf(request, people);
  if (!assignee) return [];
  if (request.status === "rejected") {
    return [
      {
        id: mailId(),
        requestId: request.id,
        to: requester.email,
        toName: requester.name,
        subject: `${assignee.name} رفضت استلام المهام`,
        body: `${assignee.name} رفضت استلام المهام.\nالسبب: ${request.rejectReason}`,
        href: null,
        createdAt: now,
      },
    ];
  }
  if (request.status === "awaiting_hr") {
    const note = [
      `${assignee.name} وافقت على استلام مهام ${requester.name}.`,
      describeLeave(request, assignee, requester),
      "",
      "الطلب عند الموارد البشرية لإصدار النموذج النهائي.",
    ].join("\n");
    return [
      {
        id: mailId(),
        requestId: request.id,
        to: requester.email,
        toName: requester.name,
        subject: `${assignee.name} وافقت على المهام`,
        body: note,
        href: null,
        createdAt: now,
      },
      ...people.filter((person) => person.hr).map((person) => ({
        id: mailId(),
        requestId: request.id,
        to: person.email,
        toName: person.name,
        subject: `طلب إجازة ${requester.name} بانتظار النموذج`,
        body: note,
        href: "/hr",
        createdAt: now,
      })),
    ];
  }
  return [];
}

export function issueMails(request: LeaveRequest, now: string, mailId: () => string, people: Employee[] = employees): Mail[] {
  const assignee = people.find((person) => person.id === request.assigneeId) ?? null;
  const requester = requesterOf(request, people);
  if (!assignee) return [];
  const manager = people.find((person) => person.id === requester.managerId) ?? null;
  const recipients = [requester, assignee, manager].filter((person): person is Employee => Boolean(person));
  const unique = [...new Map(recipients.map((person) => [person.email, person])).values()];
  const body = [
    `صدر نموذج إجازة ${requester.name}.`,
    `من ${request.start} إلى ${request.end}.`,
    `${assignee.name} موافقة على المهام: ${request.tasks}`,
    "نسخة للموظف، وللشخص اللي استلم الشغل، وللمدير المباشر.",
  ].join("\n");
  return unique.map((person) => ({
    id: mailId(),
    requestId: request.id,
    to: person.email,
    toName: person.name,
    subject: `النموذج النهائي لإجازة ${requester.name}`,
    body,
    href: `/form/${request.id}`,
    createdAt: now,
  }));
}

export function knownEmails() {
  return employees.map((person) => person.email.toLowerCase());
}
