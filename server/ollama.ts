import { knownEmails } from "../src/handover";

const host = () => process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
const model = () => process.env.OLLAMA_MODEL || "qwen3:8b";

export function acceptPhrase(text: string) {
  const clean = text.trim();
  if (!clean || clean.length > 500) return null;
  const found = clean.match(/[\w.+-]+@[\w.-]+/g) ?? [];
  const allowed = new Set(knownEmails());
  if (found.some((email) => !allowed.has(email.toLowerCase()))) return null;
  return clean;
}

export async function ollamaStatus() {
  try {
    const response = await fetch(`${host()}/api/tags`, { signal: AbortSignal.timeout(800) });
    if (!response.ok) return { connected: false, model: model() };
    const data = (await response.json()) as { models?: { name: string }[] };
    const names = (data.models ?? []).map((item) => item.name);
    return { connected: true, model: model(), models: names };
  } catch {
    return { connected: false, model: model() };
  }
}

export async function phraseReply(instruction: string) {
  if (process.env.VITEST) return null;
  try {
    const response = await fetch(`${host()}/api/chat`, {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: model(),
        stream: false,
        think: false,
        messages: [
          {
            role: "system",
            content:
              "أنت فارس، مساعد شركة الفارس. اكتب ردًا قصيرًا بالعربي. استخدم البيانات المعطاة فقط. لا تخترع اسمًا ولا إيميلًا.",
          },
          { role: "user", content: instruction },
        ],
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { message?: { content?: string } };
    return acceptPhrase(data.message?.content ?? "");
  } catch {
    return null;
  }
}
