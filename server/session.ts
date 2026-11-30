import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE = "faris_session";
const DAY = 60 * 60 * 12;
const localSecret = randomBytes(32).toString("hex");

function secret() {
  const fromEnv = process.env.FARIS_SESSION_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const password = process.env.FARIS_STAFF_PASSWORD;
  if (typeof password === "string" && password.length >= 8) return password;
  if (!process.env.CURSOR_APP_ID && !process.env.VERCEL) return localSecret;
  return "";
}

function mac(value: string, key: string) {
  return createHmac("sha256", key).update(value).digest();
}

export function safeEqual(left: string, right: string) {
  const a = mac(left, "faris-compare");
  const b = mac(right, "faris-compare");
  return timingSafeEqual(a, b);
}

export function passwordOk(password: string): "ok" | "missing" | "bad" {
  const configured = process.env.FARIS_STAFF_PASSWORD;
  if (typeof configured === "string" && configured.length >= 8) {
    return safeEqual(password, configured) ? "ok" : "bad";
  }
  if (!process.env.CURSOR_APP_ID && !process.env.VERCEL) {
    return password.length >= 8 ? "ok" : "bad";
  }
  return "missing";
}

export function issueSession(employeeId: string) {
  const key = secret();
  if (!key || !/^[a-z]+$/.test(employeeId)) return "";
  const exp = Math.floor(Date.now() / 1000) + DAY;
  const body = `${employeeId}.${exp}`;
  return `${body}.${mac(body, key).toString("base64url")}`;
}

export function readSession(token: string) {
  const key = secret();
  const parts = token.split(".");
  if (!key || parts.length !== 3) return "";
  const [employeeId, exp, sig] = parts;
  if (!/^[a-z]+$/.test(employeeId) || !/^\d+$/.test(exp)) return "";
  const body = `${employeeId}.${exp}`;
  const expected = mac(body, key).toString("base64url");
  if (expected.length !== sig.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return "";
  if (Number(exp) < Math.floor(Date.now() / 1000)) return "";
  return employeeId;
}

export function sessionCookie(token: string, secure: boolean) {
  return `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DAY}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(secure: boolean) {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function cookieValue(header: string, name = COOKIE) {
  const part = header
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`));
  if (!part) return "";
  try {
    return decodeURIComponent(part.slice(name.length + 1));
  } catch {
    return "";
  }
}
