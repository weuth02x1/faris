import { describe, expect, it } from "vitest";
import type { LeaveRequest } from "../src/handover";
import { createShared, farisDocument, leaveFromShared } from "./shared";

const request: LeaveRequest = {
  id: "req1",
  token: "secret-token",
  ownerSub: "staff:1",
  requesterId: "emp1",
  requesterName: "سارة",
  requesterEmail: "sara@alfarisgrp.com",
  assigneeId: "emp2",
  start: "1 يونيو",
  end: "15 يونيو",
  tasks: "الرواتب",
  leftover: "التقرير",
  status: "awaiting_assignee",
  rejectReason: null,
  hrNote: null,
  decidedAt: null,
  issuedAt: null,
  createdAt: "2026-11-30T00:00:00.000Z",
};

describe("shared supabase directory", () => {
  it("stays quiet until the handover database is configured", async () => {
    const link = createShared({});
    expect(link.ready()).toBe(false);
    expect(await link.pullPeople()).toBeNull();
  });

  it("rejects a non-https project url", () => {
    expect(createShared({ SUPABASE_URL: "http://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "key" }).ready()).toBe(false);
    expect(createShared({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-key" }).ready()).toBe(false);
  });

  it("publishes an employee and a request without the approval token", async () => {
    const seen: { path: string; body?: string }[] = [];
    const link = createShared({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "server-key" }, async (path, init) => {
      seen.push({ path, body: init?.body?.toString() });
      return new Response("[]", { status: 201 });
    });
    await link.pushPerson({
      id: "emp1",
      email: "Sara@alfarisgrp.com",
      name: "سارة",
      nameEn: "Sara",
      employeeNumber: "10518",
      title: "مطورة",
      titleEn: "Developer",
      department: "تقنية المعلومات",
      departmentEn: "IT",
      section: "",
      sectionEn: "",
      branchId: "",
      managerId: null,
      hr: false,
      role: "employee",
      approved: true,
    });
    await link.pushRequest({
      id: request.id,
      source: "faris",
      status: request.status,
      requesterEmail: request.requesterEmail,
      document: farisDocument(request),
    });
    expect(seen[0].path).toContain("/rest/v1/shared_employees");
    expect(seen[0].body).toContain("sara@alfarisgrp.com");
    expect(seen[1].body).not.toContain("secret-token");
    expect(seen[1].body).not.toContain("staff:1");
    expect(JSON.parse(seen[1].body ?? "{}").document.tasks).toBe("الرواتب");
  });

  it("reads both faris and handover requests", async () => {
    const link = createShared({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "server-key" }, async () => {
      return new Response(
        JSON.stringify([
          {
            id: "req1",
            source: "faris",
            status: "awaiting_assignee",
            requester_email: "sara@alfarisgrp.com",
            document: farisDocument(request),
          },
          {
            id: "ho1",
            source: "handover",
            status: "pending_hr",
            requester_email: "sara@alfarisgrp.com",
            document: {
              source: "handover",
              id: "ho1",
              status: "pending_hr",
              lastWorkingDay: "1 ديسمبر",
              returnDate: "20 ديسمبر",
              generalNotes: "ملاحظات",
              createdAt: "2026-11-01T00:00:00.000Z",
              employee: { id: "emp1", nameAr: "سارة" },
              tasks: [{ title: "إقفال الشهر", assigneeId: "emp2" }],
            },
          },
        ]),
        { status: 200 },
      );
    });
    const rows = await link.pullRequests();
    expect(rows).toHaveLength(2);
    expect(leaveFromShared(rows?.[0].document ?? {})?.tasks).toBe("الرواتب");
    expect(leaveFromShared(rows?.[1].document ?? {})).toMatchObject({ id: "ho1", status: "awaiting_hr", tasks: "إقفال الشهر" });
  });

  it("ignores a missing table", async () => {
    const link = createShared({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "server-key" }, async () => new Response("", { status: 404 }));
    expect(await link.pullPeople()).toBeNull();
  });
});
