import { calendarHint, readJson, type Draft } from "../src/dialogue";
import { knownEmails } from "../src/handover";

const model = () => process.env.OLLAMA_MODEL || "qwen3.5:4b";

function loopback(hostname: string) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
}

export function ollamaBase() {
  const raw = process.env.OLLAMA_HOST?.trim() || "http://127.0.0.1:11434";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === "http:" && loopback(url.hostname)) return url.origin;
  const token = process.env.OLLAMA_TOKEN?.trim() ?? "";
  const namedHost = url.hostname.includes(".") && !/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname);
  if (url.protocol === "https:" && token && namedHost && !loopback(url.hostname)) return url.origin;
  return null;
}

function ollamaHeaders(base: string, json = false) {
  const headers: Record<string, string> = {};
  if (json) headers["content-type"] = "application/json";
  if (base.startsWith("https:")) {
    const token = process.env.OLLAMA_TOKEN?.trim();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  return headers;
}

function allowedEmails(extra = "") {
  const allowed = new Set(knownEmails());
  for (const email of extra.match(/[\w.+-]+@[\w.-]+/g) ?? []) allowed.add(email.toLowerCase());
  return allowed;
}

export function singleReply(text: string) {
  const clean = text.replace(/\r/g, "").trim();
  if (!clean) return "";
  const chunks = clean.split(/\n+(?=\s*(?:[\d١٢٣٤٥٦٧٨٩]+)[.\)\-:\u061B]\s*)/);
  let picked = chunks[0].replace(/^\s*(?:الجواب|الإجابة|الاجابه|معنى الجملة|المعنى)\s*[:：]?\s*/i, "").trim();
  picked = picked.replace(/^\s*(?:[\d١٢٣٤٥٦٧٨٩]+)[.\)\-:\u061B]\s*/, "").trim();
  const paragraph = picked.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)[0] ?? picked;
  const lines = paragraph.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length >= 3) return lines[0];
  return lines.join("\n");
}

export function isEcho(reply: string, message: string) {
  const bare = (value: string) =>
    value
      .trim()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  const said = bare(reply);
  const heard = bare(message);
  if (!said || !heard) return true;
  if (said === heard) return true;
  if (said.includes(heard) && said.length <= heard.length + 6) return true;
  if (heard.includes(said) && heard.length <= said.length + 6) return true;
  return false;
}

export function shrugs(text: string) {
  const folded = text.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
  return /لا اجد|لا اعرف|لا توجد|ما عندي معلوم|ليس لدي|لا املك|ما لقيت|لا تتوفر|لا يوجد لدي|ما لدي معلوم|مزيد من تفصيل/.test(folded);
}

export function acceptPhrase(text: string, allowedText = "", limit = 500) {
  const clean = text.trim();
  if (!clean || clean.length > limit) return null;
  const found = clean.match(/[\w.+-]+@[\w.-]+/g) ?? [];
  const allowed = allowedEmails(allowedText);
  if (found.some((email) => !allowed.has(email.toLowerCase()))) return null;
  return clean;
}

export function groundedPhrase(text: string, excerpt: string) {
  const clean = text.trim();
  if (!clean || clean.length > 800) return null;
  const found = clean.match(/[\w.+-]+@[\w.-]+/g) ?? [];
  const allowed = allowedEmails(excerpt);
  if (found.some((email) => !allowed.has(email.toLowerCase()))) return null;
  const have = new Set(
    excerpt
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 3),
  );
  const shared = clean
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => have.has(word));
  if (shared.length < 2) return null;
  return clean;
}

export async function ollamaStatus() {
  const base = ollamaBase();
  if (!base) return { connected: false, model: model() };
  try {
    const response = await fetch(`${base}/api/tags`, {
      redirect: "error",
      signal: AbortSignal.timeout(base.startsWith("https:") ? 5000 : 800),
      headers: ollamaHeaders(base),
    });
    if (!response.ok) return { connected: false, model: model() };
    return { connected: true, model: model() };
  } catch {
    return { connected: false, model: model() };
  }
}

async function chat(system: string, user: string, timeout: number, full = false, json = false) {
  const base = ollamaBase();
  if (!base || process.env.VITEST) return null;
  try {
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
      headers: ollamaHeaders(base, true),
      body: JSON.stringify({
        model: model(),
        stream: false,
        think: false,
        keep_alive: "30m",
        ...(json ? { format: "json" } : {}),
        options: { num_predict: json ? 220 : full ? 200 : 80, temperature: json ? 0.3 : 0.6, repeat_penalty: 1.2 },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { message?: { content?: string } };
    const content = data.message?.content ?? "";
    return full || json ? content.trim() : singleReply(content);
  } catch {
    return null;
  }
}

export async function phraseReply(instruction: string) {
  const content = await chat(
    "أنت فارس، مساعد شركة الفارس. اكتب جوابًا واحدًا قصيرًا بالعربي. لا تكرر الجواب ولا تعطِ بدائل. استخدم البيانات المعطاة فقط. لا تخترع اسمًا ولا إيميلًا.",
    instruction,
    45000,
  );
  return content == null ? null : acceptPhrase(content);
}

export async function converse(message: string, roster: string) {
  const content = await chat(
    "أنت فارس، مساعد موظفي شركة الفارس. جاوب الموظف بجواب واحد من عندك، جملة أو جملتين بالعربي. ممنوع تعيد كلامه أو تكتبه مرة ثانية. لا ترقّم البدائل. إذا سلّم أو سأل عنك، رد بذوق. إذا يبي طلبًا، قل له يكتب نوعه: إجازة أو استقالة أو نقل أو إخلاء طرف أو انتهاء عقد أو هوية. لا تخترع موظفًا ولا إيميلًا. إذا ذكر اسمًا مو في الدليل، قل ما لقيته.",
    `الدليل:\n${roster}\n\nالكلام:\n${message}`,
    45000,
  );
  if (content == null) return null;
  const phrase = acceptPhrase(content, roster);
  if (!phrase || isEcho(phrase, message)) return null;
  return phrase;
}

const answerSystem =
  "أنت فارس، مساعد موظفي مجموعة الفارس. ارد بكلامك أنت على الجملة كاملة، لهجة خليجية، جملة أو جملتين. لا تستخدم جملة محفوظة ولا تكرر حرفًا. إذا سلّم أو سأل عنك جاوب من عندك. إذا فيه ملاحظة وتناسب السؤال استخدمها بصياغتك. ممنوع تقول لا أجد أو لا أعرف.";

export function stutters(text: string) {
  const compact = text.replace(/[\s.،,!؟?-]/g, "");
  if (/(.)\1{3,}/u.test(compact)) return true;
  const words = text.split(/[\s،,]+/).map((word) => word.trim()).filter(Boolean);
  if (words.length < 4) return false;
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  const top = Math.max(...counts.values());
  return top >= 3 && top >= words.length * 0.4;
}

function taken(content: string | null, question: string) {
  if (content == null) return null;
  const phrase = acceptPhrase(content, "", 1500);
  if (!phrase || isEcho(phrase, question) || shrugs(phrase) || stutters(phrase)) return null;
  return phrase;
}

export type TurnMessage = { role: "user" | "assistant"; content: string };

export async function talk(history: TurnMessage[], message: string, note = "") {
  const base = ollamaBase();
  if (!base || process.env.VITEST) return null;
  const prior = history
    .filter((item) => item.content.trim() && item.content.trim() !== "…")
    .slice(-12)
    .map((item) => ({ role: item.role, content: item.content.trim().slice(0, 800) }));
  const last = prior[prior.length - 1];
  const thread = last?.role === "user" && last.content === message ? prior : [...prior, { role: "user" as const, content: message }];
  const messages = [
    ...(note.trim() ? [{ role: "system", content: `معلومة صحيحة إن سُئلت عنها:\n${note.trim().slice(0, 400)}` }] : []),
    ...thread,
  ];
  return complete(base, messages);
}

function plainAnswer(content: string) {
  const withoutThought = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return (withoutThought || content).trim();
}

async function complete(base: string, messages: { role: string; content: string }[]) {
  try {
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
      headers: ollamaHeaders(base, true),
      body: JSON.stringify({
        model: model(),
        stream: false,
        think: false,
        keep_alive: "30m",
        options: { num_predict: 180, temperature: 0.6 },
        messages,
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { message?: { content?: string } };
    const content = plainAnswer(data.message?.content ?? "");
    const heard = [...messages].reverse().find((item) => item.role === "user")?.content ?? "";
    if (!content || stutters(content) || isEcho(content, heard) || /[A-Za-z]{4,}/.test(content)) return null;
    return content.slice(0, 1200);
  } catch {
    return null;
  }
}

export async function answer(question: string, notes: string) {
  const asked = notes ? `السؤال:\n${question}\n\nالملاحظة:\n${notes}` : `السؤال:\n${question}`;
  const first = taken(await chat(answerSystem, asked, 25000, true), question);
  if (first) return first;
  return taken(await chat(answerSystem, asked, 20000, true), question);
}

export async function speak(question: string, notes: string) {
  const content = await chat(
    "أنت فارس، مساعد ذكي ترد كأنك تكلم الموظف. اكتب جوابًا طبيعيًا واحدًا، جملة أو جملتين بالعربي، من الملاحظات فقط. لا تعِد السؤال ولا تذكر إنك تبحث. لا تتكلم عن مجموعة الفارس إلا إذا السؤال عنها. إذا الملاحظات ما تجاوب قل: ما لقيت جواب واضح.",
    `السؤال:\n${question}\n\nالملاحظات:\n${notes}`,
    45000,
  );
  if (content == null) return null;
  const phrase = acceptPhrase(content);
  if (!phrase || isEcho(phrase, question) || phrase.includes("ما لقيت")) return null;
  return phrase;
}

export async function readRequest(message: string, draft: Draft, people: { name: string; department: string }[]) {
  const hint = calendarHint();
  const snapshot = { intent: draft.intent, start: draft.start, end: draft.end, tasks: draft.tasks, leftover: draft.leftover };
  const roster = people.slice(0, 30).map((person) => `${person.name} · ${person.department}`).join("\n");
  const content = await chat(
    `أنت محلل طلبات موظفين في مجموعة الفارس. افهم الجملة كاملة بأي لهجة: خليجي، نجدي، حجازي، مصري، شامي، أو فصحى. أرجع JSON فقط.
اليوم ${hint.today}. بكرة ${hint.tomorrow}. بكرة وبعدها أسبوعين تنتهي ${hint.fortnight}.
أسبوع = 7 أيام، أسبوعين أو جمعتين = 14، شهر = 30. احسب الرجوع من تاريخ البداية في المسودة، وإذا ما فيه بداية فمن بكرة.
أطلع أو إجازة أو بدي أطلع = vacation. الاستقالة فقط إذا قال استقالة أو أستقيل.
إذا عدّل المدة أو الرجوع، حدّث end واجعل tasks و leftover بقيمة null.
إذا سلّم مهمة اكتب معنى المهمة فقط. إذا قال ما بقي شيء اكتب leftover: ولا شي.
recipient هو اسم الشخص كما قيل كاملًا. email فقط إذا فيه @alfarisgrp.com وإلا null.
say ردك أنت للموظف بجملة أو جملتين من فهمك، مو جملة جاهزة، ومن غير تكرار حرف.
إذا الكلام سلام أو سؤال أو نكتة وليس طلبًا، اكتب say وخلي باقي الحقول null.
المفاتيح: say, intent, start, end, tasks, leftover, recipient, email, identityFor, identityReason.
intent: vacation أو resignation أو transfer أو clearance أو contract_end أو identity أو other أو null.
التاريخ هكذا: ${hint.fortnight}.`,
    `المسودة:\n${JSON.stringify(snapshot)}\n\nالزملاء:\n${roster || "لا يوجد"}\n\nالكلام:\n${message}`,
    50000,
    true,
    true,
  );
  return content ? readJson(content) : null;
}

export async function companyReply(question: string, excerpt: string) {
  const content = await chat(
    "أجب بالعربي من النص المعطى فقط. إذا الجواب مو في النص قل: ما لقيت هذا في ملفات الشركة. لا تضف إيميلًا ولا اسمًا من عندك.",
    `النص:\n${excerpt}\n\nالسؤال:\n${question}`,
    45000,
  );
  return content == null ? null : groundedPhrase(content, excerpt);
}
