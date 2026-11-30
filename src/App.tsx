import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  emptyDraft,
  intentLabel,
  personLabel,
  turn,
  type Draft,
  type Intent,
  type Person,
} from "./dialogue";
import { LightField } from "./LightField";
import { Mark } from "./mark";
import { ApprovePage, FormPage, HrPage, MailPage } from "./pages";

type Bubble = { from: "user" | "assist"; text: string; files?: string[] };

type StoredChat = {
  id: string;
  title: string;
  messages: Bubble[];
  draft: Draft;
  ready: boolean;
  choiceIds: string[];
};

type PendingFile = { id: number; name: string };

type Recog = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const STORAGE_KEY = "faris-chats";

type Me = {
  name: string;
  email: string;
  title: string;
  hr: boolean;
  employee: boolean;
  role?: string;
  approved?: boolean;
  registered?: boolean;
  hasPassword?: boolean;
};

const intents: Intent[] = [
  "vacation",
  "resignation",
  "transfer",
  "clearance",
  "contract_end",
  "identity",
  "other",
];

function rows(draft: Draft, people: Person[]) {
  const who = people.find((person) => person.id === draft.recipientId);
  const items: [string, string][] = [];
  if (draft.intent) items.push(["الطلب", intentLabel(draft.intent)]);
  if (draft.start) items.push(["التاريخ", draft.start]);
  if (draft.end) items.push([draft.intent === "transfer" ? "الوجهة" : "الرجوع", draft.end]);
  if (draft.identityFor) items.push(["الهوية لـ", draft.identityFor]);
  if (draft.identityReason) items.push(["السبب", draft.identityReason]);
  if (draft.tasks) items.push(["المهام", draft.tasks]);
  if (draft.leftover) items.push(["الباقي", draft.leftover]);
  if (who) items.push(["يوصل إلى", personLabel(who)]);
  return items;
}

function asDraft(value: unknown): Draft | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Partial<Draft>;
  const text = (field: keyof Draft) => (typeof source[field] === "string" ? (source[field] as string) : null);
  return {
    intent: source.intent && intents.includes(source.intent) ? source.intent : null,
    start: text("start"),
    end: text("end"),
    tasks: text("tasks"),
    leftover: text("leftover"),
    recipientId: text("recipientId"),
    identityFor: text("identityFor"),
    identityReason: text("identityReason"),
  };
}

function asBubble(value: unknown): Bubble | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Partial<Bubble>;
  if (source.from !== "user" && source.from !== "assist") return null;
  if (typeof source.text !== "string") return null;
  const files = Array.isArray(source.files) ? source.files.filter((name) => typeof name === "string") : undefined;
  return { from: source.from, text: source.text, files };
}

function asChat(value: unknown): StoredChat | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Partial<StoredChat>;
  const draft = asDraft(source.draft);
  if (!draft || typeof source.id !== "string" || typeof source.title !== "string" || !Array.isArray(source.messages)) {
    return null;
  }
  const messages = source.messages.map(asBubble).filter((item): item is Bubble => item !== null);
  const choiceIds = Array.isArray(source.choiceIds) ? source.choiceIds.filter((id) => typeof id === "string") : [];
  return { id: source.id, title: source.title, messages, draft, ready: Boolean(source.ready), choiceIds };
}

function loadChats(): StoredChat[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.map(asChat).filter((chat): chat is StoredChat => chat !== null).slice(0, 30);
  } catch {
    return [];
  }
}

function speechCtor(): (new () => Recog) | null {
  const host = window as unknown as {
    SpeechRecognition?: new () => Recog;
    webkitSpeechRecognition?: new () => Recog;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [accountEmail, setAccountEmail] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [ready, setReady] = useState(false);
  const path = usePath();

  useEffect(() => {
    fetch("/api/me")
      .then(async (response) => {
        if (!response.ok) {
          setMe(null);
          return;
        }
        const body = (await response.json()) as Me;
        setAccountEmail(body.email ?? "");
        setHasPassword(Boolean(body.hasPassword));
        setRegistered(Boolean(body.registered));
        setMe(body.employee ? body : null);
      })
      .catch(() => setMe(null))
      .finally(() => setReady(true));
  }, []);

  if (!ready) return <LoginScreen mode="loading" email="" />;
  if (!me) return <LoginScreen mode="form" email={accountEmail} registered={registered} hasPassword={hasPassword} onSuccess={setMe} />;
  if (me.approved === false) return <WaitingScreen onLogout={() => setMe(null)} />;
  if (path.startsWith("/approve/")) return <ApprovePage token={decodeURIComponent(path.split("/")[2] ?? "")} />;
  if (path === "/hr") return <HrPage />;
  if (path === "/mail") return <MailPage />;
  if (path.startsWith("/form/")) return <FormPage id={decodeURIComponent(path.split("/")[2] ?? "")} />;
  return <ChatApp me={me} onLogout={() => setMe(null)} />;
}

async function readBody(response: Response) {
  const text = await response.text();
  try {
    return text ? (JSON.parse(text) as { error?: string }) : {};
  } catch {
    throw new Error("الخادم ما رد بشكل صحيح. حاولي مرة ثانية.");
  }
}

function LoginScreen({
  mode,
  email,
  hasPassword,
  onSuccess,
}: {
  mode: "loading" | "form";
  email: string;
  registered?: boolean;
  hasPassword?: boolean;
  onSuccess?: (me: Me) => void;
}) {
  const domain = "alfarisgrp.com";
  const [screen, setScreen] = useState<"login" | "signup">("login");
  const [name, setName] = useState(() => (email.toLowerCase().endsWith(`@${domain}`) ? email.slice(0, -(domain.length + 1)) : ""));
  const [signupEmail, setSignupEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const companyEmail = `${name.trim().toLowerCase()}@${domain}`;
  const signupAddress = signupEmail.trim().toLowerCase();

  function alfarisEmail(value: string) {
    return /^[a-z0-9._-]+@alfarisgrp\.com$/.test(value);
  }

  useEffect(() => {
    document.title = screen === "signup" ? "إنشاء حساب | الفارس" : "تسجيل الدخول | الفارس";
  }, [screen]);

  useEffect(() => {
    if (email.toLowerCase().endsWith(`@${domain}`)) setName(email.slice(0, -(domain.length + 1)));
  }, [email]);

  function openSignup() {
    setScreen("signup");
    setError("");
    setCode("");
    setCodeSent(false);
    setPassword("");
  }

  async function sendCode() {
    if (!alfarisEmail(signupAddress)) {
      setError("لا، الإيميل لازم يكون من الفارس.");
      setCodeSent(false);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: signupAddress, purpose: "signup" }),
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "تعذر إرسال الرمز.");
      setCodeSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال الرمز.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (screen === "signup" && !alfarisEmail(signupAddress)) {
        setError("لا، الإيميل لازم يكون من الفارس.");
        return;
      }
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: screen === "signup" ? signupAddress : companyEmail,
          password,
          ...(screen === "signup" ? { purpose: "signup", ...(code.length === 6 ? { code } : {}) } : {}),
        }),
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "تعذر الدخول.");
      onSuccess?.(body as Me);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر الدخول.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell login-shell">
      <div className="glow" aria-hidden="true" />
      <main className="login-main">
        <form className="login-card" onSubmit={submit}>
          <Mark className="mark" />
          <h1>الفارس</h1>
          <p className="login-brand">{screen === "signup" ? "إنشاء حساب" : "تسجيل الدخول"}</p>
          {mode === "loading" ? (
            <p className="example">نتحقق من الجلسة.</p>
          ) : screen === "signup" ? (
            <>
              <p className="example">اكتبي إيميل الفارس. إذا الإيميل شخصي نقول لا، وإذا الحساب موجود نقولك. الحساب الجديد ينتظر موافقة المالك.</p>
              <label>
                الإيميل
                <input
                  type="email"
                  value={signupEmail}
                  autoComplete="email"
                  placeholder="name@alfarisgrp.com"
                  required
                  onChange={(event) => {
                    setSignupEmail(event.target.value);
                    setCode("");
                    setCodeSent(false);
                  }}
                />
              </label>
              <label>
                كلمة المرور
                <input
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  minLength={10}
                  required
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {codeSent && (
                <label>
                  رمز التحقق
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    maxLength={6}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </label>
              )}
              {error && <p className="warn">{error}</p>}
              <button className="ghost" type="button" disabled={busy || !signupEmail.trim()} onClick={() => void sendCode()}>
                {busy ? "نرسل..." : "إرسال رمز التحقق"}
              </button>
              <button className="solid" type="submit" disabled={busy || !signupEmail.trim() || code.length !== 6}>
                {busy ? "ننشئ..." : "إنشاء الحساب"}
              </button>
              <button
                className="text-btn"
                type="button"
                onClick={() => {
                  setScreen("login");
                  setError("");
                  setCode("");
                  setCodeSent(false);
                  setPassword("");
                }}
              >
                عندي حساب
              </button>
            </>
          ) : (
            <>
              <p className="example">ادخلي بإيميل الفارس وكلمة المرور. إذا ما عندك حساب، أنشئي حساب جديد.</p>
              <label>
                الإيميل
                <span className="email-row">
                  <input
                    type="text"
                    value={name}
                    autoComplete="username"
                    placeholder="الاسم"
                    required
                    onChange={(event) => setName(event.target.value.replace(/[@\s]/g, ""))}
                  />
                  <span>@{domain}</span>
                </span>
              </label>
              <label>
                كلمة المرور
                <input
                  type="password"
                  value={password}
                  autoComplete={hasPassword ? "current-password" : "new-password"}
                  minLength={10}
                  required
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {error && <p className="warn">{error}</p>}
              <button className="solid" type="submit" disabled={busy || !name.trim()}>
                {busy ? "ندخل..." : "دخول"}
              </button>
              <button className="text-btn" type="button" onClick={openSignup}>
                إنشاء حساب
              </button>
            </>
          )}
        </form>
      </main>
    </div>
  );
}

function WaitingScreen({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="shell login-shell">
      <div className="glow" aria-hidden="true" />
      <main className="login-main">
        <section className="login-card">
          <Mark className="mark" />
          <h1>الفارس</h1>
          <p className="login-brand">تم إنشاء الحساب</p>
          <p className="example">الحساب ينتظر موافقة المالك. بعدها تقدرين تدخلين على دليل الموظفين والطلبات.</p>
          <button
            className="ghost"
            type="button"
            onClick={() => {
              void fetch("/api/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).finally(onLogout);
            }}
          >
            تسجيل الخروج
          </button>
        </section>
      </main>
    </div>
  );
}

function usePath() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const sync = () => setPath(window.location.pathname);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return path;
}

function ChatApp({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [chats, setChats] = useState<StoredChat[]>(loadChats);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [text, setText] = useState("");
  const [choices, setChoices] = useState<Person[]>([]);
  const [ready, setReady] = useState(false);
  const [focused, setFocused] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [account, setAccount] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [burst, setBurst] = useState(0);
  const [hearing, setHearing] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [ollama, setOllama] = useState("");
  const [directory, setDirectory] = useState<Person[]>([]);
  const [waitingPeople, setWaitingPeople] = useState<{ id: string; name: string }[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [handedOff, setHandedOff] = useState(false);
  const threadRef = useRef<HTMLElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recogRef = useRef<Recog | null>(null);
  const installRef = useRef<{ prompt: () => Promise<void> } | null>(null);
  const fileId = useRef(0);

  const filled = rows(draft, directory).map(([label, value]) => {
    if (label !== "يوصل إلى" || !draft.recipientId) return [label, value] as [string, string];
    const person = directory.find((item) => item.id === draft.recipientId);
    return [label, person ? personLabel(person) : value] as [string, string];
  });
  const chatting = bubbles.length > 0;
  const canSend = text.trim().length > 0 || pending.length > 0;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats.slice(0, 30)));
  }, [chats]);

  useEffect(() => {
    const node = threadRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [bubbles, filled.length, choices.length]);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    setMicReady(speechCtor() !== null);
    if (me.role === "owner") {
      fetch("/api/people")
        .then((response) => (response.ok ? response.json() : []))
        .then((body) => {
          if (!Array.isArray(body)) return;
          setWaitingPeople(
            body.filter(
              (person: { approved?: boolean; id?: unknown; name?: unknown }) =>
                person?.approved === false && typeof person.id === "string" && typeof person.name === "string",
            ),
          );
        })
        .catch(() => setWaitingPeople([]));
    }
    fetch("/api/directory")
      .then((response) => (response.ok ? response.json() : []))
      .then((body) => {
        if (!Array.isArray(body)) return;
        setDirectory(
          body.filter(
            (person): person is Person =>
              Boolean(person) && typeof person.id === "string" && typeof person.name === "string" && typeof person.department === "string",
          ),
        );
      })
      .catch(() => setDirectory([]));
    fetch("/api/ollama")
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!body) return;
        setOllama(body.connected ? "أولاما متصل على السيرفر." : "أولاما غير شغال حاليًا. جمع البيانات والإرسال من دليل الموظفين شغال.");
      })
      .catch(() => setOllama(""));
  }, []);

  useEffect(() => {
    function close() {
      setAccount(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawer(false);
    }
    function onInstall(event: Event) {
      event.preventDefault();
      installRef.current = event as Event & { prompt: () => Promise<void> };
      setCanInstall(true);
    }
    document.addEventListener("click", close);
    addEventListener("keydown", onKey);
    addEventListener("beforeinstallprompt", onInstall);
    return () => {
      document.removeEventListener("click", close);
      removeEventListener("keydown", onKey);
      removeEventListener("beforeinstallprompt", onInstall);
    };
  }, []);

  function remember(next: { bubbles: Bubble[]; draft: Draft; ready: boolean; choices: Person[]; titleSeed: string }) {
    const title = next.titleSeed.slice(0, 40) || "محادثة";
    const id = currentId ?? Date.now().toString(36);
    if (!currentId) setCurrentId(id);
    const chat: StoredChat = {
      id,
      title: chats.find((item) => item.id === id)?.title || title,
      messages: next.bubbles,
      draft: next.draft,
      ready: next.ready,
      choiceIds: next.choices.map((person) => person.id),
    };
    setChats((list) => [chat, ...list.filter((item) => item.id !== id)].slice(0, 30));
  }

  async function say(value: string) {
    const clean = value.trim();
    const names = pending.map((file) => file.name);
    if (!clean && names.length === 0) return;
    if (recogRef.current) {
      recogRef.current.stop();
      recogRef.current = null;
      setHearing(false);
    }

    let result: { draft: Draft; say: string; ready: boolean; choices: Person[] } | null = null;
    if (clean) {
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ draft, text: clean }),
        });
        if (response.status === 401 || response.status === 403) {
          onLogout();
          return;
        }
        if (!response.ok) throw new Error("chat");
        result = await response.json();
      } catch {
        result = turn(draft, clean, directory);
      }
    }
    const nextDraft = result?.draft ?? draft;
    const nextChoices = result?.choices ?? [];
    const nextReady = result?.ready ?? ready;
    const assist = result
      ? result.say
      : "وصلت المرفقات. اكتب الطلب نفسه عشان أكمّل المسودة.";
    const nextBubbles: Bubble[] = [
      ...bubbles,
      { from: "user", text: clean, files: names },
      { from: "assist", text: assist },
    ];

    setDraft(nextDraft);
    setChoices(nextChoices);
    setReady(nextReady);
    setBubbles(nextBubbles);
    setText("");
    setPending([]);
    setHandedOff(false);
    setBurst((count) => count + 1);
    setFocused(true);
    remember({
      bubbles: nextBubbles,
      draft: nextDraft,
      ready: nextReady,
      choices: nextChoices,
      titleSeed: clean || names[0] || "محادثة",
    });
    fieldRef.current?.focus();
  }

  async function submitLeave() {
    setSending(true);
    setSendError("");
    try {
      const response = await fetch("/api/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recipientId: draft.recipientId,
          start: draft.start,
          end: draft.end,
          tasks: draft.tasks,
          leftover: draft.leftover,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "تعذر الإرسال");
      const note = `انرسل الطلب إلى ${body.assignee.name} على ${body.assignee.email}. إذا وافقت، يرجع لك ثم يروح للموارد البشرية ويطلع النموذج. الرابط في البريد.`;
      setHandedOff(true);
      setBubbles((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.from === "assist") next[next.length - 1] = { ...last, text: note };
        else next.push({ from: "assist", text: note });
        return next;
      });
    } catch (reason) {
      setSendError(reason instanceof Error ? reason.message : "تعذر الإرسال");
    } finally {
      setSending(false);
    }
  }

  function reset() {
    if (recogRef.current) {
      recogRef.current.stop();
      recogRef.current = null;
    }
    setCurrentId(null);
    setDraft(emptyDraft());
    setBubbles([]);
    setChoices([]);
    setReady(false);
    setText("");
    setPending([]);
    setHearing(false);
    setHandedOff(false);
    setDrawer(false);
    fieldRef.current?.focus();
  }

  function openChat(id: string) {
    const chat = chats.find((item) => item.id === id);
    if (!chat) return;
    setCurrentId(chat.id);
    setBubbles(chat.messages);
    setDraft(chat.draft);
    setReady(chat.ready);
    setChoices(directory.filter((person) => chat.choiceIds.includes(person.id)));
    setText("");
    setPending([]);
    setDrawer(false);
  }

  function listen() {
    const Ctor = speechCtor();
    if (!Ctor) return;
    if (recogRef.current) {
      recogRef.current.stop();
      return;
    }
    const recog = new Ctor();
    recog.lang = "ar-SA";
    recog.interimResults = true;
    const base = text ? `${text} ` : "";
    recog.onresult = (event) => {
      const spoken = Array.from(event.results)
        .map((item) => item[0]?.transcript ?? "")
        .join("");
      setText(base + spoken);
    };
    recog.onend = () => {
      recogRef.current = null;
      setHearing(false);
    };
    recog.onerror = () => {
      recogRef.current = null;
      setHearing(false);
    };
    recogRef.current = recog;
    setHearing(true);
    setFocused(true);
    recog.start();
  }

  return (
    <div className={chatting ? (focused ? "shell chatting focused" : "shell chatting") : focused ? "shell focused" : "shell"}>
      <div className="glow" aria-hidden="true" />
      <LightField on={focused} burst={burst} />

      <div className={drawer ? "scrim open" : "scrim"} onClick={() => setDrawer(false)} />
      <nav className={drawer ? "drawer open" : "drawer"} aria-label="المحادثات">
        <h3>فارس</h3>
        <button className="item new" type="button" onClick={reset}>
          <PlusIcon small />
          محادثة جديدة
        </button>
        <a className="item" href="/mail">البريد</a>
        <a className="item" href="/hr">الموارد البشرية</a>
        <div className="label">المحادثات الأخيرة</div>
        <div className="list">
          {chats.length === 0 && <div className="empty">ما فيه محادثات للحين.</div>}
          {chats.map((chat) => (
            <button
              key={chat.id}
              type="button"
              className={chat.id === currentId ? "item on" : "item"}
              onClick={() => openChat(chat.id)}
            >
              {chat.title}
            </button>
          ))}
        </div>
      </nav>

      <header>
        <button className="circle" type="button" aria-label="القائمة" onClick={() => setDrawer(true)}>
          <MenuIcon />
        </button>
        <div className="title">
          <Mark className="mark" />
          فارس
        </div>
        <div className="spacer" />
        <a className="navlink" href="/mail">البريد</a>
        <a className="navlink" href="/hr">الموارد</a>
        {canInstall && (
          <button
            className="pill show"
            type="button"
            onClick={() => {
              void installRef.current?.prompt();
              installRef.current = null;
              setCanInstall(false);
            }}
          >
            ثبّت التطبيق
          </button>
        )}
        <button className="circle" type="button" aria-label="محادثة جديدة" onClick={reset}>
          <PencilIcon />
        </button>
        <button
          className="avatar-btn"
          type="button"
          aria-label="الحساب"
          onClick={(event) => {
            event.stopPropagation();
            setAccount((open) => !open);
          }}
        >
          <span>{(me?.name || "ف").trim().charAt(0)}</span>
          <div className={account ? "acct open" : "acct"} onClick={(event) => event.stopPropagation()}>
            <b>{me?.name || "فارس"}</b>
            <span>{me.title}</span>
            {waitingPeople.map((person) => (
              <button
                key={person.id}
                className="logout"
                type="button"
                onClick={() => {
                  void fetch(`/api/people/${person.id}`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ approved: true }),
                  }).then((response) => {
                    if (response.ok) setWaitingPeople((list) => list.filter((item) => item.id !== person.id));
                  });
                }}
              >
                اعتماد {person.name}
              </button>
            ))}
            <span
              className="logout"
              role="button"
              tabIndex={0}
              onClick={() => {
                void fetch("/api/logout", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: "{}",
                }).finally(onLogout);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void fetch("/api/logout", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: "{}",
                  }).finally(onLogout);
                }
              }}
            >
              تسجيل الخروج
            </span>
          </div>
        </button>
      </header>

      <main>
        {!chatting && (
          <section className="hero">
            <Mark className="mark" />
            <h1>{me ? `مرحبا ${me.name}، وش نجهّز لك اليوم؟` : "مرحبا، وش نجهّز لك اليوم؟"}</h1>
            {ollama && <p className="example">{ollama}</p>}
          </section>
        )}

        {chatting && (
          <section className="thread" ref={threadRef} aria-live="polite">
            {bubbles.map((bubble, index) => (
              <div key={index} className={bubble.from === "user" ? "msg user" : "msg bot"}>
                {bubble.from === "assist" && (
                  <div className="ic">
                    <Mark />
                  </div>
                )}
                <div className="bubble">
                  {bubble.text}
                  {bubble.files && bubble.files.length > 0 && (
                    <div className="files">
                      {bubble.files.map((name) => (
                        <span key={name} className="file">
                          {name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        <div className="composer">
          {filled.length > 0 && (
            <section className="draft" aria-label="المسودة">
              <div className="draft-head">
                <strong>المسودة</strong>
                <span className={ready ? "ready" : "wait"}>{ready ? "جاهزة للمراجعة هنا" : "تتعبّى كلما جاوبت"}</span>
              </div>
              <dl>
                {filled.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {ready && !handedOff && draft.intent === "vacation" && draft.recipientId && (
                <div className="actions">
                  <button type="button" className="solid" disabled={sending} onClick={() => submitLeave()}>
                    أرسلها إلى {directory.find((person) => person.id === draft.recipientId)?.name}
                  </button>
                  {sendError && <p className="warn">{sendError}</p>}
                </div>
              )}
            </section>
          )}

          {choices.length > 0 && (
            <div className="chips">
              {choices.map((person) => (
                <button key={person.id} type="button" onClick={() => say(person.name)}>
                  {personLabel(person)}
                </button>
              ))}
            </div>
          )}

          {pending.length > 0 && (
            <div className="attach-row">
              {pending.map((file) => (
                <span key={file.id} className="file">
                  <span>{file.name}</span>
                  <button
                    type="button"
                    aria-label="حذف المرفق"
                    onClick={() => setPending((list) => list.filter((item) => item.id !== file.id))}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="box">
            <button className="ibtn" type="button" aria-label="إرفاق ملف" onClick={() => fileRef.current?.click()}>
              <PlusIcon />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                setPending((list) => [
                  ...list,
                  ...files.map((file) => ({ id: ++fileId.current, name: file.name })),
                ]);
                event.target.value = "";
              }}
            />
            <textarea
              ref={fieldRef}
              rows={1}
              value={text}
              placeholder="اسأل فارس"
              aria-label="نص الطلب"
              onChange={(event) => setText(event.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                if (!text) setFocused(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  say(text);
                }
              }}
            />
            {micReady && (
              <button className={hearing ? "ibtn rec" : "ibtn"} type="button" aria-label="تكلّم" onClick={listen}>
                <MicIcon />
              </button>
            )}
            <button className={canSend ? "send ready" : "send"} type="button" aria-label="إرسال" onClick={() => say(text)}>
              <SendIcon />
            </button>
          </div>
          {choices.length > 0 && (
            <p className="hint">الأسماء من دليل الموظفين.</p>
          )}
        </div>
      </main>
    </div>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function PlusIcon({ small = false }: { small?: boolean }) {
  return (
    <svg width={small ? 20 : undefined} height={small ? 20 : undefined} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}
