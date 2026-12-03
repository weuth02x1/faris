"use client";

import { FormEvent, useEffect, useState } from "react";

type Employee = {
  id: string;
  name: string;
  email: string;
  title: string;
  department: string;
  role: string;
};

type RequestRow = {
  id: string;
  kindLabel: string;
  status: string;
  statusLabel: string;
  details: Record<string, string>;
  requesterId: string;
  assigneeId: string | null;
};

type Bubble = { role: "user" | "assistant"; text: string };

const ROLE: Record<string, string> = {
  employee: "موظف",
  manager: "مدير",
  hr: "موارد بشرية",
  owner: "المالك",
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(`/api/backend${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || "تعذر تنفيذ الطلب");
  return body;
}

export default function Home() {
  const [me, setMe] = useState<Employee | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("shahad.alqahtani@alfarisgrp.com");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [bubbles, setBubbles] = useState<Bubble[]>([
    { role: "assistant", text: "أنا فارس. قولي الطلب بصياغتك: إجازة، إخلاء طرف، تعريف راتب، أو متابعة طلب." },
  ]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [events, setEvents] = useState<{ action: string; actor: string | null; createdAt: string }[]>([]);

  useEffect(() => {
    api("/me")
      .then((body) => {
        setMe(body.employee);
        if (body.employee.role === "hr" || body.employee.role === "owner") {
          api("/audit").then((audit) => setEvents(audit.events)).catch(() => setEvents([]));
        }
        return api("/requests");
      })
      .then((body) => setRequests(body.requests))
      .catch(() => setMe(null))
      .finally(() => setReady(true));
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setMe(body.employee);
      const list = await api("/requests");
      setRequests(list.requests);
      if (body.employee.role === "hr" || body.employee.role === "owner") {
        const audit = await api("/audit");
        setEvents(audit.events);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الدخول");
    } finally {
      setBusy(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || busy) return;
    setText("");
    setBubbles((current) => [...current, { role: "user", text: clean }]);
    setBusy(true);
    setError("");
    try {
      const body = await api("/chat", { method: "POST", body: JSON.stringify({ text: clean }) });
      setBubbles((current) => [...current, { role: "assistant", text: body.say }]);
      setRequests(body.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الإرسال");
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, decision: "approved" | "rejected") {
    setBusy(true);
    setError("");
    try {
      await api(`/requests/${id}/decide`, { method: "POST", body: JSON.stringify({ decision }) });
      const list = await api("/requests");
      setRequests(list.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ القرار");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api("/auth/logout", { method: "POST", body: "{}" });
    setMe(null);
    setRequests([]);
  }

  if (!ready) return <main className="login-wrap"><p>جار التحميل…</p></main>;

  if (!me) {
    return (
      <main className="login-wrap">
        <form className="login" onSubmit={login}>
          <h1>فارس</h1>
          <p className="muted">دخول موظفي مجموعة الفارس. المساعد يعمل على سيرفر الشركة.</p>
          <label>
            الإيميل
            <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" />
          </label>
          <label>
            كلمة المرور
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button disabled={busy}>{busy ? "جار الدخول…" : "دخول"}</button>
        </form>
      </main>
    );
  }

  return (
    <main className="app">
      <header className="top">
        <div>
          <strong>فارس</strong>
          <p className="who">{me.name} · {ROLE[me.role] || me.role} · {me.department}</p>
        </div>
        <button className="ghost" onClick={logout}>خروج</button>
      </header>
      <section className="stage">
        <div className="chat">
          <div className="thread">
            {bubbles.map((bubble, index) => (
              <div key={index} className={`bubble ${bubble.role}`}>{bubble.text}</div>
            ))}
            {busy ? <div className="bubble assistant">…</div> : null}
          </div>
          <form className="composer" onSubmit={send}>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="مثال: أبي إجازة بكرة وأرجع بعد أسبوع"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button disabled={busy || !text.trim()}>إرسال</button>
          </form>
        </div>
        <aside className="side">
          {error ? <p className="error">{error}</p> : null}
          {requests.length === 0 ? <p className="muted">ما فيه طلبات بعد.</p> : null}
          {events.length > 0 ? (
            <article className="card">
              <h3>سجل العمليات</h3>
              {events.slice(0, 8).map((event, index) => (
                <p key={index} className="muted">{event.actor || "النظام"} · {event.action}</p>
              ))}
            </article>
          ) : null}
          {requests.map((row) => {
            const canDecide =
              (row.status === "pending_manager" && (me.role === "manager" || me.role === "hr" || me.role === "owner") && (row.assigneeId === me.id || me.role !== "manager")) ||
              (row.status === "pending_hr" && (me.role === "hr" || me.role === "owner"));
            return (
              <article className="card" key={row.id}>
                <h3>{row.kindLabel}</h3>
                <p className="muted">{row.statusLabel}</p>
                {Object.entries(row.details).filter(([, value]) => value).map(([key, value]) => (
                  <p key={key} className="muted">{label(key)}: {value}</p>
                ))}
                {canDecide ? (
                  <div className="actions">
                    <button disabled={busy} onClick={() => decide(row.id, "approved")}>اعتماد</button>
                    <button className="ghost" disabled={busy} onClick={() => decide(row.id, "rejected")}>رفض</button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </aside>
      </section>
    </main>
  );
}

function label(key: string) {
  return { start: "من", end: "إلى", tasks: "المهام", leftover: "الباقي", addressed_to: "موجه إلى", purpose: "الغرض" }[key] || key;
}
