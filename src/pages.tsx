import { useEffect, useState, type ReactNode } from "react";
import { Mark } from "./mark";

type Person = {
  name: string;
  email: string;
  title: string;
  department: string;
  employeeNumber: string;
} | null;

type View = {
  request: {
    id: string;
    start: string;
    end: string;
    tasks: string;
    leftover: string;
    status: string;
    rejectReason: string | null;
    hrNote: string | null;
    decidedAt: string | null;
    issuedAt: string | null;
  };
  assignee: Person;
  requester: Person;
  manager: Person;
};

type Letter = {
  id: string;
  to: string;
  toName: string;
  subject: string;
  body: string;
  href: string | null;
  createdAt: string;
  delivery?: string;
};

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="shell flow">
      <div className="glow" aria-hidden="true" />
      <header>
        <a className="title" href="/">
          <Mark className="mark" />
          فارس
        </a>
        <div className="spacer" />
        <a className="navlink" href="/mail">البريد</a>
        <a className="navlink" href="/hr">الموارد</a>
      </header>
      <main>{children}</main>
    </div>
  );
}

function statusLabel(status: string) {
  switch (status) {
    case "awaiting_assignee":
      return "بانتظار موافقة الموظف";
    case "rejected":
      return "مرفوض";
    case "awaiting_hr":
      return "عند الموارد البشرية";
    case "returned":
      return "رجع من الموارد البشرية";
    case "issued":
      return "النموذج صدر";
    default:
      return status;
  }
}

export function MailPage() {
  const [letters, setLetters] = useState<Letter[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/mail")
      .then(async (response) => {
        const body = await response.json();
        if (response.status === 401) throw new Error("لازم تسجيل الدخول من كيرسر.");
        if (!response.ok || !Array.isArray(body)) throw new Error(body.error || "تعذر فتح البريد.");
        setLetters(body);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "تعذر فتح البريد."));
  }, []);

  return (
    <Shell>
      <section className="sheet">
        <h1>بريد فارس</h1>
        <p className="lead">يصلك هنا بس الرسائل المرسلة لإيميلك. افتح الرابط عشان توافق أو تشوف النموذج.</p>
        {error && <p className="warn">{error}</p>}
        {letters.length === 0 && !error && <p className="lead">ما فيه رسائل للحين.</p>}
        <div className="stack">
          {letters.map((letter) => (
            <article key={letter.id} className="mail">
              <strong>{letter.subject}</strong>
              <span>إلى {letter.toName} · {letter.to}</span>
              <p>{letter.body}</p>
              {letter.delivery === "sent" && <span>انرسلت للإيميل.</span>}
              {letter.delivery === "failed" && <span>الإيميل ما وصل، والرسالة محفوظة هنا.</span>}
              {letter.href && <a href={letter.href}>فتح الرابط</a>}
            </article>
          ))}
        </div>
      </section>
    </Shell>
  );
}

export function ApprovePage({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/approve/${token}`)
      .then(async (response) => {
        const body = await response.json();
        if (response.status === 401) throw new Error("لازم تسجيل الدخول من كيرسر.");
        if (!response.ok) throw new Error(body.error);
        setView(body);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "تعذر فتح الطلب."));
  }, [token]);

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/approve/${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    });
    const body = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(body.error ?? "تعذر الحفظ.");
      return;
    }
    setView(body);
  }

  return (
    <Shell>
      <section className="sheet">
        <h1>موافقة على المهام</h1>
        {error && <p className="warn">{error}</p>}
        {view && (
          <>
            <p className="lead">{statusLabel(view.request.status)}</p>
            <LeaveFacts view={view} />
            {view.request.status === "awaiting_assignee" && (
              <div className="actions">
                <button type="button" className="solid" disabled={busy} onClick={() => decide("approve")}>
                  أقبل المهام
                </button>
                <textarea
                  rows={2}
                  value={reason}
                  placeholder="سبب الرفض، إذا ما بتستلم الشغل"
                  aria-label="سبب الرفض"
                  onChange={(event) => setReason(event.target.value)}
                />
                <button type="button" className="ghost" disabled={busy} onClick={() => decide("reject")}>
                  أرفض
                </button>
              </div>
            )}
            {view.request.rejectReason && <p className="lead">السبب: {view.request.rejectReason}</p>}
          </>
        )}
      </section>
    </Shell>
  );
}

export function HrPage() {
  const [rows, setRows] = useState<View[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  function load() {
    fetch("/api/hr")
      .then(async (response) => {
        const body = await response.json();
        if (response.status === 401) throw new Error("لازم تسجيل الدخول من كيرسر.");
        if (!response.ok || !Array.isArray(body)) throw new Error(body.error || "تعذر فتح طلبات الموارد.");
        setRows(body);
        setError("");
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "تعذر فتح طلبات الموارد."));
  }

  useEffect(load, []);

  async function act(id: string, action: "issue" | "return") {
    setError("");
    const response = await fetch(`/api/hr/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, note: notes[id] ?? "" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error ?? "تعذر الحفظ.");
      return;
    }
    load();
  }

  const waiting = rows.filter((row) => row.request.status === "awaiting_hr" || row.request.status === "issued" || row.request.status === "returned");

  return (
    <Shell>
      <section className="sheet">
        <h1>الموارد البشرية</h1>
        <p className="lead">بعد موافقة الموظف المستلم، مسؤولة الموارد تصدر النموذج من هنا أو ترجع الطلب لصاحبه.</p>
        {error && <p className="warn">{error}</p>}
        {waiting.length === 0 && <p className="lead">ما فيه طلبات وصلت للموارد.</p>}
        <div className="stack">
          {waiting.map((view) => (
            <article key={view.request.id} className="mail">
              <strong>{view.requester?.name} · {statusLabel(view.request.status)}</strong>
              <LeaveFacts view={view} />
              {view.request.status === "awaiting_hr" && (
                <div className="actions">
                  <button type="button" className="solid" onClick={() => act(view.request.id, "issue")}>
                    أصدر النموذج
                  </button>
                  <textarea
                    rows={2}
                    value={notes[view.request.id] ?? ""}
                    placeholder="سبب الإرجاع"
                    aria-label="سبب الإرجاع"
                    onChange={(event) => setNotes((current) => ({ ...current, [view.request.id]: event.target.value }))}
                  />
                  <button type="button" className="ghost" onClick={() => act(view.request.id, "return")}>
                    رجّع الطلب
                  </button>
                </div>
              )}
              {view.request.status === "issued" && <a href={`/form/${view.request.id}`}>النموذج النهائي</a>}
            </article>
          ))}
        </div>
      </section>
    </Shell>
  );
}

export function FormPage({ id }: { id: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/form/${id}`)
      .then(async (response) => {
        const body = await response.json();
        if (response.status === 401) throw new Error("لازم تسجيل الدخول من كيرسر.");
        if (!response.ok) throw new Error(body.error);
        setView(body);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "تعذر فتح النموذج."));
  }, [id]);

  return (
    <Shell>
      <section className="paper">
        <p className="paper-brand">مجموعة الفارس</p>
        <h1>نموذج تسليم مهام أثناء الإجازة</h1>
        {error && <p className="warn">{error}</p>}
        {view && (
          <dl className="paper-grid">
            <div><dt>الموظف</dt><dd>{view.requester?.name}</dd></div>
            <div><dt>الرقم الوظيفي</dt><dd>{view.requester?.employeeNumber}</dd></div>
            <div><dt>المسمى</dt><dd>{view.requester?.title}</dd></div>
            <div><dt>القسم</dt><dd>{view.requester?.department}</dd></div>
            <div><dt>المدير المباشر</dt><dd>{view.manager?.name}</dd></div>
            <div><dt>الإيميل</dt><dd>{view.requester?.email}</dd></div>
            <div><dt>من</dt><dd>{view.request.start}</dd></div>
            <div><dt>إلى</dt><dd>{view.request.end}</dd></div>
            <div><dt>المهام</dt><dd>{view.request.tasks}</dd></div>
            <div><dt>الباقي</dt><dd>{view.request.leftover}</dd></div>
            <div><dt>استلمها</dt><dd>{view.assignee?.name} · {view.assignee?.email}</dd></div>
            <div><dt>وقت الموافقة</dt><dd>{view.request.decidedAt ? new Date(view.request.decidedAt).toLocaleString("ar-SA", { timeZone: "Asia/Riyadh" }) : ""}</dd></div>
            <div><dt>صدر النموذج</dt><dd>{view.request.issuedAt ? new Date(view.request.issuedAt).toLocaleString("ar-SA", { timeZone: "Asia/Riyadh" }) : ""}</dd></div>
          </dl>
        )}
      </section>
    </Shell>
  );
}

function LeaveFacts({ view }: { view: View }) {
  return (
    <p className="lead">
      {view.requester?.name} من {view.request.start} إلى {view.request.end}. المهام: {view.request.tasks}. الباقي: {view.request.leftover}. إلى {view.assignee?.name} على {view.assignee?.email}.
    </p>
  );
}
