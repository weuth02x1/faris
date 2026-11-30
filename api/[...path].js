"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// cursor/identity.dev.ts
var DEV_VIEWER;
var init_identity_dev = __esm({
  "cursor/identity.dev.ts"() {
    "use strict";
    DEV_VIEWER = {
      sub: "user:dev",
      email: "viewer@example.com",
      name: "\u0645\u0639\u0627\u064A\u0646\u0629",
      teamId: 1,
      teamRole: "admin"
    };
  }
});

// cursor/identity.ts
async function getIdentity(request) {
  const token = identityHeader(request, IDENTITY_HEADER);
  if (token !== void 0 && token !== "") {
    return verifyToken(token, "v2");
  }
  const personToken = identityHeader(request, PERSON_HEADER);
  if (personToken === void 0 || personToken === "") {
    return devViewer();
  }
  return verifyToken(personToken, "person");
}
async function verifyToken(token, source) {
  const appId = trimmed(typeof process === "undefined" ? void 0 : process.env.CURSOR_APP_ID);
  if (appId === "") {
    return { verified: false, reason: "app_id_unset" };
  }
  if (typeof token !== "string" || token === "") {
    return { verified: false, reason: "malformed_token" };
  }
  const issuer = (trimmed(typeof process === "undefined" ? void 0 : process.env.CURSOR_APP_IDENTITY_ISSUER) || DEFAULT_ISSUER).replace(/\/$/, "");
  const parsed = parseToken(token);
  if (parsed === void 0) {
    return { verified: false, reason: "malformed_token" };
  }
  let key;
  try {
    key = await keyFor(issuer, parsed.kid);
  } catch {
    return { verified: false, reason: "issuer_unreachable" };
  }
  if (key === void 0) {
    return { verified: false, reason: "unknown_key" };
  }
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, parsed.signature, parsed.signed);
  if (!valid) {
    return { verified: false, reason: "bad_signature" };
  }
  const { iss, aud, exp, nbf } = parsed.claims;
  if (iss !== issuer) {
    return { verified: false, reason: "wrong_issuer" };
  }
  if (!(aud === appId || Array.isArray(aud) && aud.includes(appId))) {
    return { verified: false, reason: "wrong_audience" };
  }
  const now = Date.now() / 1e3;
  if (typeof exp !== "number" || nbf !== void 0 && typeof nbf !== "number") {
    return { verified: false, reason: "invalid_claims" };
  }
  if (exp + CLOCK_TOLERANCE_SECONDS < now) {
    return { verified: false, reason: "expired" };
  }
  if (typeof nbf === "number" && nbf - CLOCK_TOLERANCE_SECONDS > now) {
    return { verified: false, reason: "invalid_claims" };
  }
  return identityFromClaims(token, parsed.claims, source);
}
function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}
function devViewer() {
  if (typeof process === "undefined") {
    return { verified: false, reason: "missing_header" };
  }
  if (trimmed(process.env.CURSOR_APP_ID) !== "" || trimmed(process.env.VERCEL) !== "") {
    return { verified: false, reason: "missing_header" };
  }
  const value = DEV_VIEWER;
  if (value === null || value === void 0) {
    return { verified: false, reason: "missing_header" };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { verified: false, reason: "dev_viewer_invalid" };
  }
  const { sub, email, name, teamId, teamRole } = value;
  if (typeof sub !== "string" || sub === "" || typeof email !== "string" || name !== void 0 && typeof name !== "string") {
    return { verified: false, reason: "dev_viewer_invalid" };
  }
  const now = Date.now();
  const idpSub = sub.startsWith("user:") ? sub.slice("user:".length) : sub;
  const claims = {
    iss: DEV_ISSUER,
    sub,
    iat: Math.floor(now / 1e3),
    exp: Math.floor((now + DEV_VIEWER_TTL_MS) / 1e3),
    email,
    email_verified: email !== "",
    name: name ?? "",
    idp: { provider: "cursor", sub: idpSub },
    kind: "person",
    ver: IDENTITY_VERSION
  };
  const base = {
    verified: true,
    simulated: true,
    token: "",
    sub,
    kind: "person",
    userId: Number(/^user:(\d+)$/.exec(sub)?.[1] ?? 0),
    email,
    emailVerified: email !== "",
    name: name ?? "",
    idp: { provider: "cursor", sub: idpSub },
    stage: "production",
    expiresAt: new Date(now + DEV_VIEWER_TTL_MS),
    claims
  };
  if (teamId === void 0 && teamRole === void 0) {
    claims.app_visibility = "private";
    return { ...base, appVisibility: "private" };
  }
  if (typeof teamId === "number" && (teamRole === "admin" || teamRole === "member")) {
    claims.app_visibility = "team";
    claims.team_id = teamId;
    claims.team_role = teamRole;
    return { ...base, appVisibility: "team", teamId, teamRole };
  }
  return { verified: false, reason: "dev_viewer_invalid" };
}
function identityHeader(request, header2) {
  if (typeof request !== "object" || request === null) {
    return void 0;
  }
  const headers = headersOf(request);
  if (hasGet(headers)) {
    const value2 = headers.get(header2);
    return typeof value2 === "string" ? value2 : void 0;
  }
  let value = headers[header2];
  if (value === void 0) {
    const key = Object.keys(headers).find((name) => name.toLowerCase() === header2);
    value = key === void 0 ? void 0 : headers[key];
  }
  if (Array.isArray(value)) {
    value = value.join(", ");
  }
  return typeof value === "string" ? value : void 0;
}
function headersOf(request) {
  const nested = request.headers;
  if (typeof nested === "object" && nested !== null && !Array.isArray(nested)) {
    return nested;
  }
  return request;
}
function hasGet(headers) {
  return typeof headers.get === "function";
}
function parseToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return void 0;
  }
  const [headerPart, payloadPart, signaturePart] = parts;
  const header2 = decodeJson(headerPart);
  const claims = decodeJson(payloadPart);
  const signature = decodeBase64Url(signaturePart);
  if (header2 === void 0 || claims === void 0 || signature === void 0) {
    return void 0;
  }
  if (header2.alg !== "RS256" || header2.kid !== void 0 && typeof header2.kid !== "string") {
    return void 0;
  }
  return {
    kid: header2.kid,
    claims,
    signed: new TextEncoder().encode(headerPart + "." + payloadPart),
    signature
  };
}
function decodeJson(part) {
  const bytes = decodeBase64Url(part);
  if (bytes === void 0) {
    return void 0;
  }
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
  } catch {
    return void 0;
  }
}
function decodeBase64Url(part) {
  if (part === "" || !/^[A-Za-z0-9_-]+$/.test(part)) {
    return void 0;
  }
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - part.length % 4) % 4);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return void 0;
  }
}
async function keyFor(issuer, kid) {
  const cached = loadKeySet(issuer);
  let keySet = await cached;
  let key = pickKey(keySet, kid);
  if (key === void 0 && Date.now() - keySet.fetchedAt > JWKS_REFETCH_COOLDOWN_MS) {
    if (keySets.get(issuer) === cached) {
      keySets.delete(issuer);
    }
    keySet = await loadKeySet(issuer);
    key = pickKey(keySet, kid);
  }
  return key;
}
function pickKey(keySet, kid) {
  if (kid !== void 0) {
    return keySet.keys.get(kid);
  }
  return keySet.keys.size === 1 ? keySet.keys.values().next().value : void 0;
}
function loadKeySet(issuer) {
  let pending = keySets.get(issuer);
  if (pending === void 0) {
    const lastFailure = failedAt.get(issuer);
    if (lastFailure !== void 0 && Date.now() - lastFailure < JWKS_REFETCH_COOLDOWN_MS) {
      return Promise.reject(new Error("identity issuer fetch failed recently; not retrying yet"));
    }
    pending = fetchKeySet(issuer).catch((error) => {
      keySets.delete(issuer);
      failedAt.set(issuer, Date.now());
      throw error;
    });
    keySets.set(issuer, pending);
  }
  return pending;
}
async function fetchKeySet(issuer) {
  const jwks = await fetchJson(issuer + "/keys");
  if (!Array.isArray(jwks.keys)) {
    throw new Error("identity issuer JWKS has no keys");
  }
  const keys = /* @__PURE__ */ new Map();
  for (const candidate of jwks.keys) {
    const jwk = candidate;
    if (jwk.kty !== "RSA" || typeof jwk.kid !== "string" || typeof jwk.n !== "string" || typeof jwk.e !== "string" || jwk.alg !== void 0 && jwk.alg !== "RS256" || jwk.use !== void 0 && jwk.use !== "sig") {
      continue;
    }
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      )
    );
  }
  return { keys, fetchedAt: Date.now() };
}
async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error("identity issuer returned " + response.status + " for " + url);
    }
    const value = await response.json();
    if (typeof value !== "object" || value === null) {
      throw new Error("identity issuer returned a non-object document");
    }
    return value;
  } finally {
    clearTimeout(timer);
  }
}
function identityFromClaims(token, claims, source) {
  const {
    sub,
    exp,
    email,
    email_verified: emailVerified,
    name,
    idp,
    app_visibility: appVisibility
  } = claims;
  const stage = claims.stage === "preview" ? "preview" : "production";
  if (typeof sub !== "string" || typeof exp !== "number" || typeof email !== "string" || typeof emailVerified !== "boolean" || typeof name !== "string" || typeof idp !== "object" || idp === null || !("provider" in idp) || idp.provider !== "cursor" || !("sub" in idp) || typeof idp.sub !== "string") {
    return { verified: false, reason: "invalid_claims" };
  }
  const base = {
    verified: true,
    simulated: false,
    token,
    sub,
    email,
    emailVerified,
    name,
    idp: { provider: "cursor", sub: idp.sub },
    stage,
    expiresAt: new Date(exp * 1e3),
    claims
  };
  const personFormat = source === "person" || source === "forwarded" && claims.ver === void 0 && claims.kind === void 0;
  if (personFormat) {
    if (claims.kind !== void 0 && claims.kind !== "person") {
      return { verified: false, reason: "invalid_claims" };
    }
  } else if (claims.ver !== IDENTITY_VERSION) {
    return { verified: false, reason: "invalid_claims" };
  } else if (claims.kind === "key") {
    return keyIdentityFromClaims(base, claims);
  } else if (claims.kind !== "person") {
    return { verified: false, reason: "invalid_claims" };
  }
  const userId = /^user:(\d+)$/.exec(sub);
  if (userId === null) {
    return { verified: false, reason: "invalid_claims" };
  }
  const person = { ...base, kind: "person", userId: Number(userId[1]) };
  if (appVisibility === "private") {
    return { ...person, appVisibility };
  }
  const { team_id: teamId, team_role: teamRole } = claims;
  if (appVisibility === "team" && typeof teamId === "number" && (teamRole === "admin" || teamRole === "member")) {
    return { ...person, appVisibility, teamId, teamRole };
  }
  return { verified: false, reason: "invalid_claims" };
}
function keyIdentityFromClaims(base, claims) {
  const {
    owner_user_id: ownerUserId,
    owner_team_id: ownerTeamId,
    app_visibility: appVisibility,
    team_id: teamId,
    team_role: teamRole
  } = claims;
  const owner = typeof ownerUserId === "number" && ownerTeamId === void 0 ? { ownerUserId } : typeof ownerTeamId === "number" && ownerUserId === void 0 ? { ownerTeamId } : void 0;
  if (base.email !== "" || base.emailVerified !== false || owner === void 0) {
    return { verified: false, reason: "invalid_claims" };
  }
  const key = { ...base, email: "", emailVerified: false, kind: "key", ...owner };
  if (appVisibility === "team" && typeof teamId === "number" && teamRole === "service") {
    return { ...key, appVisibility, teamId, teamRole };
  }
  if ((appVisibility === "private" || appVisibility === "public") && teamId === void 0 && teamRole === void 0) {
    return { ...key, appVisibility };
  }
  return { verified: false, reason: "invalid_claims" };
}
var IDENTITY_HEADER, DEFAULT_ISSUER, DEV_ISSUER, PERSON_HEADER, IDENTITY_VERSION, CLOCK_TOLERANCE_SECONDS, FETCH_TIMEOUT_MS, JWKS_REFETCH_COOLDOWN_MS, DEV_VIEWER_TTL_MS, keySets, failedAt;
var init_identity = __esm({
  "cursor/identity.ts"() {
    "use strict";
    init_identity_dev();
    IDENTITY_HEADER = "x-cursor-identity-v2";
    DEFAULT_ISSUER = "https://api.cursor.com/apps/identity";
    DEV_ISSUER = "cursor:dev";
    PERSON_HEADER = "x-cursor-identity";
    IDENTITY_VERSION = 2;
    CLOCK_TOLERANCE_SECONDS = 60;
    FETCH_TIMEOUT_MS = 5e3;
    JWKS_REFETCH_COOLDOWN_MS = 6e4;
    DEV_VIEWER_TTL_MS = 3e5;
    keySets = /* @__PURE__ */ new Map();
    failedAt = /* @__PURE__ */ new Map();
  }
});

// src/dialogue.ts
function personLabel(person) {
  return `${person.name} \xB7 ${person.department}`;
}
function intentLabel(intent) {
  switch (intent) {
    case "vacation":
      return "\u0625\u062C\u0627\u0632\u0629";
    case "resignation":
      return "\u0627\u0633\u062A\u0642\u0627\u0644\u0629";
    case "transfer":
      return "\u0646\u0642\u0644";
    case "clearance":
      return "\u0625\u062E\u0644\u0627\u0621 \u0637\u0631\u0641";
    case "contract_end":
      return "\u0627\u0646\u062A\u0647\u0627\u0621 \u0627\u0644\u0639\u0642\u062F";
    case "identity":
      return "\u0647\u0648\u064A\u0629";
    case "other":
      return "\u0637\u0644\u0628 \u0622\u062E\u0631";
  }
}
function fold(value) {
  const eastern = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669";
  let out = "";
  for (const ch of value) {
    const at = eastern.indexOf(ch);
    out += at >= 0 ? String(at) : ch;
  }
  return out.trim().replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/\s+/g, " ");
}
function clean(value) {
  return value.replace(/^[\s،,:\-]+|[\s،,\.]+$/g, "").trim();
}
function findIntent(text3) {
  const folded = fold(text3);
  for (const [intent, words] of intentWords) {
    if (words.some((word) => folded.includes(word))) return intent;
  }
  return null;
}
function findPerson(text3, people) {
  const folded = fold(text3);
  for (const person of people) {
    if (person.name && folded.includes(fold(person.name))) return person.id;
  }
  return null;
}
function grabRange(text3) {
  const match = text3.match(/من\s+(.+?)\s+(?:إلى|الى)\s+([^،,\n]+)/);
  if (!match) return {};
  return { start: clean(match[1]), end: clean(match[2]) };
}
function grabTasks(text3, people) {
  const match = text3.match(/(?:أسلم|اسلم|اسلّم|المهمة|المهام)\s+(.+)/);
  if (!match) return null;
  let piece = match[1].split(/و?\s*باقي|الباقي/)[0];
  for (const person of people) {
    const name = person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    piece = piece.replace(new RegExp(`\\s+\u0644${name}[\\s\u060C,.]*`, "g"), " ");
  }
  const value = clean(piece);
  return value.length >= 2 ? value : null;
}
function grabLeftover(text3) {
  const match = text3.match(/(?:الباقي|باقي|المتبقي|المتبقى)\s+(.+)/);
  if (!match) return null;
  const value = clean(match[1]);
  return value.length >= 2 ? value : null;
}
function needed(intent) {
  switch (intent) {
    case "vacation":
      return ["start", "end", "tasks", "leftover", "recipientId"];
    case "transfer":
      return ["start", "end", "tasks", "leftover", "recipientId"];
    case "resignation":
    case "clearance":
    case "contract_end":
      return ["start", "tasks", "leftover", "recipientId"];
    case "identity":
      return ["identityFor", "identityReason", "recipientId"];
    case "other":
      return ["tasks", "recipientId"];
  }
}
function missing(draft) {
  if (!draft.intent) return "intent";
  for (const field of needed(draft.intent)) {
    if (!draft[field]) return field;
  }
  return null;
}
function question(draft, field) {
  const intent = draft.intent;
  switch (field) {
    case "intent":
      return "\u0648\u0634 \u062A\u0628\u064A\u061F \u0625\u062C\u0627\u0632\u0629\u060C \u0627\u0633\u062A\u0642\u0627\u0644\u0629\u060C \u0646\u0642\u0644\u060C \u0625\u062E\u0644\u0627\u0621 \u0637\u0631\u0641\u060C \u0627\u0646\u062A\u0647\u0627\u0621 \u0639\u0642\u062F\u060C \u0623\u0648 \u0647\u0648\u064A\u0629.";
    case "start":
      return intent === "vacation" ? "\u0645\u0646 \u0645\u062A\u0649 \u0627\u0644\u0625\u062C\u0627\u0632\u0629\u060C \u0648\u0645\u062A\u0649 \u0627\u0644\u0631\u062C\u0648\u0639\u061F" : "\u0645\u062A\u0649 \u0622\u062E\u0631 \u064A\u0648\u0645 \u0639\u0645\u0644\u061F";
    case "end":
      return intent === "transfer" ? "\u0627\u0644\u0646\u0642\u0644 \u0625\u0644\u0649 \u0623\u064A \u0642\u0633\u0645 \u0623\u0648 \u0641\u0631\u0639\u061F" : "\u0648\u0645\u062A\u0649 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0631\u062C\u0648\u0639\u061F";
    case "tasks":
      return intent === "other" ? "\u0627\u0634\u0631\u062D \u0627\u0644\u0637\u0644\u0628 \u0628\u062C\u0645\u0644\u0629." : "\u0648\u0634 \u0627\u0644\u0645\u0647\u0627\u0645 \u0627\u0644\u0644\u064A \u0628\u062A\u0633\u0644\u0645\u0647\u0627\u061F";
    case "leftover":
      return "\u0648\u0634 \u0627\u0644\u0628\u0627\u0642\u064A \u0639\u0644\u0649 \u0647\u0627\u0644\u0645\u0647\u0645\u0629\u061F";
    case "recipientId":
      return "\u0644\u0645\u064A\u0646 \u064A\u0631\u0648\u062D \u0627\u0644\u0637\u0644\u0628\u061F \u0627\u0644\u0627\u0633\u0645 \u0648\u0645\u0639\u0647 \u0627\u0644\u0642\u0633\u0645.";
    case "identityFor":
      return "\u0627\u0644\u0647\u0648\u064A\u0629 \u0644\u0645\u064A\u0646\u061F";
    case "identityReason":
      return "\u0648\u0634 \u0633\u0628\u0628 \u0637\u0644\u0628 \u0627\u0644\u0647\u0648\u064A\u0629\u061F";
  }
}
function summary(draft, people) {
  const who = people.find((person) => person.id === draft.recipientId);
  const receiver = who ? personLabel(who) : "";
  return `\u0645\u0633\u0648\u062F\u0629 ${intentLabel(draft.intent)} \u062C\u0627\u0647\u0632\u0629${receiver ? `\u060C \u0648\u062A\u0648\u0635\u0644 \u0625\u0644\u0649 ${receiver}` : ""}. \u0631\u0627\u062C\u0639\u0647\u0627 \u062A\u062D\u062A. \u0645\u0627 \u0627\u0646\u0631\u0633\u0644 \u0634\u064A\u0621\u060C \u0648\u0627\u0644\u0631\u0628\u0637 \u0628\u0646\u0638\u0627\u0645 \u0627\u0644\u062A\u0633\u0644\u064A\u0645 \u064A\u0643\u0648\u0646 \u0644\u0627\u062D\u0642\u0627\u064B.`;
}
function turn(draft, text3, people = []) {
  const saying = text3.trim();
  const next = { ...draft };
  if (!saying) {
    const field2 = missing(next);
    return {
      draft: next,
      say: field2 ? question(next, field2) : summary(next, people),
      ready: field2 === null,
      choices: field2 === "recipientId" ? people : []
    };
  }
  const asked = missing(next);
  const intent = findIntent(saying);
  if (intent && (next.intent === null || asked === "intent")) next.intent = intent;
  const range = grabRange(saying);
  if (range.start && !next.start) next.start = range.start;
  if (range.end && !next.end) next.end = range.end;
  const tasks = grabTasks(saying, people);
  if (tasks && !next.tasks) next.tasks = tasks;
  const leftover = grabLeftover(saying);
  if (leftover && !next.leftover) next.leftover = leftover;
  const because = saying.match(/(?:لأن|لان|بسبب)\s+(.+)/);
  if (because && !next.identityReason) next.identityReason = clean(because[1]);
  const person = findPerson(saying, people);
  if (person && next.intent === "identity" && !next.identityFor) {
    next.identityFor = people.find((item) => item.id === person).name;
  } else if (person && !next.recipientId) {
    next.recipientId = person;
  }
  if (!next.intent && saying.length > 8) {
    next.intent = "other";
    next.tasks = clean(saying);
  }
  const still = missing(next);
  const onlyIntent = intent !== null && fold(saying).replace(/ابي|ابغى|طلب|ال|من فضلك/g, "").trim().length <= (intent === "contract_end" ? 14 : 8);
  if (still && still === asked && asked !== "intent" && asked !== "recipientId" && !onlyIntent && saying.length >= 2) {
    if (asked === "start" && range.start) {
    } else {
      next[asked] = clean(saying);
    }
  }
  const field = missing(next);
  return {
    draft: next,
    say: field ? question(next, field) : summary(next, people),
    ready: field === null,
    choices: field === "recipientId" ? people : []
  };
}
var intentWords;
var init_dialogue = __esm({
  "src/dialogue.ts"() {
    "use strict";
    intentWords = [
      ["vacation", ["\u0627\u062C\u0627\u0632\u0647", "vacation"]],
      ["resignation", ["\u0627\u0633\u062A\u0642\u0627\u0644\u0647"]],
      ["transfer", ["\u0646\u0642\u0644"]],
      ["clearance", ["\u0627\u062E\u0644\u0627\u0621"]],
      ["contract_end", ["\u0627\u0646\u062A\u0647\u0627\u0621 \u0627\u0644\u0639\u0642\u062F", "\u0646\u0647\u0627\u064A\u0647 \u0627\u0644\u0639\u0642\u062F"]],
      ["identity", ["\u0647\u0648\u064A\u0647"]]
    ];
  }
});

// src/directory.ts
var employees, companyDomain;
var init_directory = __esm({
  "src/directory.ts"() {
    "use strict";
    employees = [];
    companyDomain = "alfarisgrp.com";
  }
});

// src/handover.ts
function companyEmail(email) {
  return email.toLowerCase().endsWith(`@${companyDomain}`);
}
function checkLeave(input, requester, people = employees) {
  const assignee = people.find((person) => person.id === input.recipientId) ?? null;
  if (!assignee) return { error: "\u0627\u0644\u0645\u0648\u0638\u0641 \u0645\u0648 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u062F\u0644\u064A\u0644 \u0627\u0644\u0634\u0631\u0643\u0629." };
  if (assignee.id === requester.id || sameEmail(assignee.email, requester.email)) {
    return { error: "\u0627\u0644\u0645\u0647\u0627\u0645 \u062A\u0646\u0633\u0646\u062F \u0644\u0645\u0648\u0638\u0641 \u062B\u0627\u0646\u064A." };
  }
  if (!companyEmail(assignee.email)) return { error: "\u0627\u0644\u0625\u064A\u0645\u064A\u0644 \u062E\u0627\u0631\u062C \u0646\u0637\u0627\u0642 \u0627\u0644\u0641\u0627\u0631\u0633." };
  if (!input.start || !input.end || !input.tasks || !input.leftover) {
    return { error: "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0625\u062C\u0627\u0632\u0629 \u0646\u0627\u0642\u0635\u0629." };
  }
  return { assignee };
}
function sameEmail(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}
function requesterOf(request, people = employees) {
  return people.find((person) => person.id === request.requesterId) ?? {
    id: request.requesterId,
    name: request.requesterName,
    email: request.requesterEmail,
    employeeNumber: "\u2014",
    title: "\u0645\u0648\u0638\u0641",
    department: "\u2014",
    managerId: null
  };
}
function describeLeave(request, assignee, requester) {
  return [
    `${requester.name} \u0628\u062A\u0637\u0644\u0639 \u0625\u062C\u0627\u0632\u0629 \u0645\u0646 ${request.start} \u0625\u0644\u0649 ${request.end}.`,
    `\u0627\u0644\u0645\u0647\u0627\u0645: ${request.tasks}`,
    `\u0627\u0644\u0628\u0627\u0642\u064A: ${request.leftover}`,
    `\u062A\u0646\u0633\u0646\u062F \u0625\u0644\u0649 ${assignee.name} \u0639\u0644\u0649 ${assignee.email}.`
  ].join("\n");
}
function assigneeLetter(request, assignee, requester) {
  return [
    describeLeave(request, assignee, requester),
    "",
    "\u0625\u0630\u0627 \u064A\u0646\u0627\u0633\u0628\u0643 \u062A\u0633\u062A\u0644\u0645 \u0627\u0644\u0634\u063A\u0644\u060C \u0627\u0641\u062A\u062D \u0627\u0644\u0631\u0627\u0628\u0637 \u0648\u0648\u0627\u0641\u0642. \u0648\u0625\u0630\u0627 \u0645\u0627 \u064A\u0646\u0627\u0633\u0628\u0643\u060C \u0627\u0631\u0641\u0636 \u0648\u0627\u0643\u062A\u0628 \u0627\u0644\u0633\u0628\u0628."
  ].join("\n");
}
function decisionMails(request, now, mailId, people = employees) {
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
        subject: `${assignee.name} \u0631\u0641\u0636\u062A \u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u0645\u0647\u0627\u0645`,
        body: `${assignee.name} \u0631\u0641\u0636\u062A \u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u0645\u0647\u0627\u0645.
\u0627\u0644\u0633\u0628\u0628: ${request.rejectReason}`,
        href: null,
        createdAt: now
      }
    ];
  }
  if (request.status === "awaiting_hr") {
    const note = [
      `${assignee.name} \u0648\u0627\u0641\u0642\u062A \u0639\u0644\u0649 \u0627\u0633\u062A\u0644\u0627\u0645 \u0645\u0647\u0627\u0645 ${requester.name}.`,
      describeLeave(request, assignee, requester),
      "",
      "\u0627\u0644\u0637\u0644\u0628 \u0639\u0646\u062F \u0627\u0644\u0645\u0648\u0627\u0631\u062F \u0627\u0644\u0628\u0634\u0631\u064A\u0629 \u0644\u0625\u0635\u062F\u0627\u0631 \u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0646\u0647\u0627\u0626\u064A."
    ].join("\n");
    return [
      {
        id: mailId(),
        requestId: request.id,
        to: requester.email,
        toName: requester.name,
        subject: `${assignee.name} \u0648\u0627\u0641\u0642\u062A \u0639\u0644\u0649 \u0627\u0644\u0645\u0647\u0627\u0645`,
        body: note,
        href: null,
        createdAt: now
      },
      ...people.filter((person) => person.hr).map((person) => ({
        id: mailId(),
        requestId: request.id,
        to: person.email,
        toName: person.name,
        subject: `\u0637\u0644\u0628 \u0625\u062C\u0627\u0632\u0629 ${requester.name} \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0646\u0645\u0648\u0630\u062C`,
        body: note,
        href: "/hr",
        createdAt: now
      }))
    ];
  }
  return [];
}
function issueMails(request, now, mailId, people = employees) {
  const assignee = people.find((person) => person.id === request.assigneeId) ?? null;
  const requester = requesterOf(request, people);
  if (!assignee) return [];
  const manager = people.find((person) => person.id === requester.managerId) ?? null;
  const recipients = [requester, assignee, manager].filter((person) => Boolean(person));
  const unique = [...new Map(recipients.map((person) => [person.email, person])).values()];
  const body = [
    `\u0635\u062F\u0631 \u0646\u0645\u0648\u0630\u062C \u0625\u062C\u0627\u0632\u0629 ${requester.name}.`,
    `\u0645\u0646 ${request.start} \u0625\u0644\u0649 ${request.end}.`,
    `${assignee.name} \u0645\u0648\u0627\u0641\u0642\u0629 \u0639\u0644\u0649 \u0627\u0644\u0645\u0647\u0627\u0645: ${request.tasks}`,
    "\u0646\u0633\u062E\u0629 \u0644\u0644\u0645\u0648\u0638\u0641\u060C \u0648\u0644\u0644\u0634\u062E\u0635 \u0627\u0644\u0644\u064A \u0627\u0633\u062A\u0644\u0645 \u0627\u0644\u0634\u063A\u0644\u060C \u0648\u0644\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u0628\u0627\u0634\u0631."
  ].join("\n");
  return unique.map((person) => ({
    id: mailId(),
    requestId: request.id,
    to: person.email,
    toName: person.name,
    subject: `\u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0625\u062C\u0627\u0632\u0629 ${requester.name}`,
    body,
    href: `/form/${request.id}`,
    createdAt: now
  }));
}
function knownEmails() {
  return employees.map((person) => person.email.toLowerCase());
}
var init_handover = __esm({
  "src/handover.ts"() {
    "use strict";
    init_directory();
  }
});

// server/access.ts
function roleOf(value) {
  return value === "owner" || value === "admin" ? value : "employee";
}
function companyEmail2(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return emailPattern.test(email) ? email : null;
}
function canManagePeople(role) {
  return role === "owner";
}
function canManageFiles(role) {
  return role === "owner" || role === "admin";
}
var domain, emailPattern;
var init_access = __esm({
  "server/access.ts"() {
    "use strict";
    init_directory();
    domain = companyDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    emailPattern = new RegExp(`^[a-z0-9._-]+@${domain}$`);
  }
});

// server/db.ts
function guardRuntime() {
  const nav = globalThis.navigator;
  if (nav && typeof nav.userAgent === "string") return;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Node" } });
}
function loadPg() {
  guardRuntime();
  pgClient ??= import("pg").then((mod) => mod.default);
  return pgClient;
}
function poolOptions(connectionString) {
  const options = { connectionString, max: 5 };
  try {
    const host = new URL(connectionString).hostname;
    if (host.endsWith(".supabase.co") || host.endsWith(".supabase.com")) options.ssl = { rejectUnauthorized: true };
  } catch {
    return options;
  }
  return options;
}
async function postgresPool() {
  if (!pool) {
    const pg = await loadPg();
    pool = new pg.Pool(poolOptions(databaseUrl));
    pool.on("error", () => void 0);
  }
  return pool;
}
function shared() {
  return {
    query: queryShared,
    transaction: transactionShared
  };
}
async function queryShared(text3, params = []) {
  if (databaseUrl !== "") {
    return (await (await postgresPool()).query(text3, params)).rows;
  }
  const db = await localDatabase();
  return (await db.query(text3, params)).rows;
}
async function transactionShared(fn) {
  if (databaseUrl !== "") {
    const client = await (await postgresPool()).connect();
    const query2 = async (text3, params = []) => (await client.query(text3, params)).rows;
    try {
      await client.query("begin");
      const result = await fn(query2);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
  const db = await localDatabase();
  const query = async (text3, params = []) => (await db.query(text3, params)).rows;
  await db.exec("begin");
  try {
    const result = await fn(query);
    await db.exec("commit");
    return result;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}
async function localDatabase() {
  local ??= startLocal().catch((error) => {
    local = void 0;
    throw error;
  });
  return local;
}
async function openLocal() {
  const { createRequire } = await import("node:module");
  const { join } = await import("node:path");
  const require2 = createRequire(join(process.cwd(), "package.json"));
  const loaded = require2(["@electric-sql", "pglite"].join("/"));
  return new loaded.PGlite();
}
async function migrationsDir() {
  const { join } = await import("node:path");
  return join(process.cwd(), "migrations");
}
async function startLocal() {
  const db = await openLocal();
  await applyMigrations(async (script) => {
    await db.exec(script);
  });
  return db;
}
async function applyMigrations(run) {
  const { readdir, readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const dir = await migrationsDir();
  const files = (await readdir(dir).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    await run(await readFile(join(dir, file), "utf8"));
  }
}
var databaseUrl, pool, local, pgClient;
var init_db = __esm({
  "server/db.ts"() {
    "use strict";
    databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
  }
});

// server/knowledge.ts
function fold2(value) {
  return value.replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function tokens(value) {
  return fold2(value).split(" ").map((word) => word.replace(/^(ال|و)/, "")).filter((word) => word.length >= 3 && !stops.has(word));
}
function policyQuestion(text3) {
  const folded = fold2(text3);
  if (/[?؟]/.test(text3)) return true;
  if (/(سياسه|صلاح|دوام|ساعات العمل|ملفات الشركه|من يدخل|من يقدر)/.test(folded)) return true;
  return /^(وش|ايش|ما هي|ماهي|كم |هل |كيف |وين |متى |ليش )/.test(folded);
}
function answerFromFiles(question2, files) {
  const wanted = tokens(question2);
  if (wanted.length === 0) return null;
  let best = null;
  for (const file of files) {
    const have = new Set(tokens(`${file.name} ${file.body}`));
    const score = wanted.filter((word) => have.has(word)).length;
    if (!best || score > best.score) best = { name: file.name, body: file.body.slice(0, 500), score };
  }
  if (!best || best.score < 2) return null;
  return { name: best.name, body: best.body };
}
var stops;
var init_knowledge = __esm({
  "server/knowledge.ts"() {
    "use strict";
    stops = /* @__PURE__ */ new Set([
      "\u0641\u064A",
      "\u0645\u0646",
      "\u0639\u0644\u0649",
      "\u0627\u0644\u0649",
      "\u0625\u0644\u0649",
      "\u0647\u0630\u0627",
      "\u0647\u0630\u0647",
      "\u0648\u0634",
      "\u0627\u064A\u0634",
      "\u0645\u0627",
      "\u0647\u064A",
      "\u0645\u0627\u0647\u064A",
      "\u0643\u0645",
      "\u0647\u0644",
      "\u0643\u064A\u0641",
      "\u0648\u064A\u0646",
      "\u0645\u062A\u0649",
      "\u0644\u064A\u0634",
      "\u0639\u0646",
      "\u0627\u0648",
      "\u0623\u0648",
      "\u062B\u0645",
      "\u0628\u0639\u062F",
      "\u0642\u0628\u0644",
      "\u0645\u0639",
      "\u0627\u0644\u0644\u064A",
      "\u0627\u0644\u062A\u064A",
      "\u0627\u0644\u0630\u064A"
    ]);
  }
});

// server/mailer.ts
async function sendVerification(to, code) {
  return deliverMail({
    id: "verify",
    requestId: "verify",
    to,
    toName: to,
    subject: "\u0631\u0645\u0632 \u0627\u0644\u062A\u062D\u0642\u0642 \u0644\u0641\u0627\u0631\u0633",
    body: `\u0631\u0645\u0632 \u0627\u0644\u062A\u062D\u0642\u0642: ${code}
\u064A\u0646\u062A\u0647\u064A \u062E\u0644\u0627\u0644 \u0661\u0660 \u062F\u0642\u0627\u0626\u0642. \u0625\u0630\u0627 \u0645\u0627 \u0637\u0644\u0628\u062A\u064A \u0627\u0644\u0631\u0645\u0632\u060C \u062A\u062C\u0627\u0647\u0644\u064A \u0627\u0644\u0631\u0633\u0627\u0644\u0629.`,
    href: null,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function deliverMail(mail) {
  const key = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = process.env.RESEND_FROM?.trim() ?? "";
  if (!key || !from || !companyEmail(mail.to)) return "stored";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8e3),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [mail.to],
        subject: mail.subject.slice(0, 180),
        text: mail.body.slice(0, 4e3)
      })
    });
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
var init_mailer = __esm({
  "server/mailer.ts"() {
    "use strict";
    init_handover();
  }
});

// server/ollama.ts
function ollamaBase() {
  const raw = process.env.OLLAMA_HOST?.trim() || "http://127.0.0.1:11434";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" || url.username || url.password) return null;
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost" && url.hostname !== "::1") return null;
  return url.origin;
}
function allowedEmails(extra = "") {
  const allowed = new Set(knownEmails());
  for (const email of extra.match(/[\w.+-]+@[\w.-]+/g) ?? []) allowed.add(email.toLowerCase());
  return allowed;
}
function acceptPhrase(text3, allowedText = "") {
  const clean2 = text3.trim();
  if (!clean2 || clean2.length > 500) return null;
  const found = clean2.match(/[\w.+-]+@[\w.-]+/g) ?? [];
  const allowed = allowedEmails(allowedText);
  if (found.some((email) => !allowed.has(email.toLowerCase()))) return null;
  return clean2;
}
function groundedPhrase(text3, excerpt) {
  const clean2 = text3.trim();
  if (!clean2 || clean2.length > 800) return null;
  const found = clean2.match(/[\w.+-]+@[\w.-]+/g) ?? [];
  const allowed = allowedEmails(excerpt);
  if (found.some((email) => !allowed.has(email.toLowerCase()))) return null;
  const have = new Set(
    excerpt.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((word) => word.length >= 3)
  );
  const shared2 = clean2.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((word) => have.has(word));
  if (shared2.length < 2) return null;
  return clean2;
}
async function ollamaStatus() {
  const base = ollamaBase();
  if (!base) return { connected: false, model: model() };
  try {
    const response = await fetch(`${base}/api/tags`, { redirect: "error", signal: AbortSignal.timeout(800) });
    if (!response.ok) return { connected: false, model: model() };
    return { connected: true, model: model() };
  } catch {
    return { connected: false, model: model() };
  }
}
async function chat(system, user, timeout) {
  const base = ollamaBase();
  if (!base || process.env.VITEST) return null;
  try {
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: model(),
        stream: false,
        think: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ]
      })
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.message?.content ?? "";
  } catch {
    return null;
  }
}
async function phraseReply(instruction) {
  const content = await chat(
    "\u0623\u0646\u062A \u0641\u0627\u0631\u0633\u060C \u0645\u0633\u0627\u0639\u062F \u0634\u0631\u0643\u0629 \u0627\u0644\u0641\u0627\u0631\u0633. \u0627\u0643\u062A\u0628 \u0631\u062F\u064B\u0627 \u0642\u0635\u064A\u0631\u064B\u0627 \u0628\u0627\u0644\u0639\u0631\u0628\u064A. \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0639\u0637\u0627\u0629 \u0641\u0642\u0637. \u0644\u0627 \u062A\u062E\u062A\u0631\u0639 \u0627\u0633\u0645\u064B\u0627 \u0648\u0644\u0627 \u0625\u064A\u0645\u064A\u0644\u064B\u0627.",
    instruction,
    2e4
  );
  return content == null ? null : acceptPhrase(content);
}
async function companyReply(question2, excerpt) {
  const content = await chat(
    "\u0623\u062C\u0628 \u0628\u0627\u0644\u0639\u0631\u0628\u064A \u0645\u0646 \u0627\u0644\u0646\u0635 \u0627\u0644\u0645\u0639\u0637\u0649 \u0641\u0642\u0637. \u0625\u0630\u0627 \u0627\u0644\u062C\u0648\u0627\u0628 \u0645\u0648 \u0641\u064A \u0627\u0644\u0646\u0635 \u0642\u0644: \u0645\u0627 \u0644\u0642\u064A\u062A \u0647\u0630\u0627 \u0641\u064A \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629. \u0644\u0627 \u062A\u0636\u0641 \u0625\u064A\u0645\u064A\u0644\u064B\u0627 \u0648\u0644\u0627 \u0627\u0633\u0645\u064B\u0627 \u0645\u0646 \u0639\u0646\u062F\u0643.",
    `\u0627\u0644\u0646\u0635:
${excerpt}

\u0627\u0644\u0633\u0624\u0627\u0644:
${question2}`,
    2e4
  );
  return content == null ? null : groundedPhrase(content, excerpt);
}
var model;
var init_ollama = __esm({
  "server/ollama.ts"() {
    "use strict";
    init_handover();
    model = () => process.env.OLLAMA_MODEL || "qwen3:8b";
  }
});

// server/passwords.ts
function derive(password, salt) {
  return new Promise((resolve, reject) => {
    (0, import_node_crypto.scrypt)(password, salt, keyLength, { N: 16384, r: 8, p: 1 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
async function hashPassword(password) {
  const salt = (0, import_node_crypto.randomBytes)(16).toString("base64url");
  const key = await derive(password, salt);
  return `scrypt$${salt}$${key.toString("base64url")}`;
}
async function verifyPassword(password, stored) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await derive(password, salt);
  return expected.length === key.length && (0, import_node_crypto.timingSafeEqual)(expected, key);
}
var import_node_crypto, keyLength;
var init_passwords = __esm({
  "server/passwords.ts"() {
    "use strict";
    import_node_crypto = require("node:crypto");
    keyLength = 32;
  }
});

// server/shared.ts
function createShared(env = process.env, fetcher = fetch) {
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
  async function call(path, init) {
    const creds = credentials();
    if (!creds) return null;
    const response = await fetcher(`${creds.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: creds.key,
        authorization: `Bearer ${creds.key}`,
        accept: "application/json",
        ...init?.body ? { "content-type": "application/json" } : {},
        ...init?.headers ?? {}
      }
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`shared ${response.status}`);
    const raw = await response.text();
    if (!raw) return [];
    return JSON.parse(raw);
  }
  async function pullPeople() {
    const rows = await call("shared_employees?select=*&order=name.asc&limit=200");
    if (!Array.isArray(rows)) return null;
    return rows.map(personFrom).filter((person) => person !== null);
  }
  async function pushPerson(person) {
    if (!ready() || !safeId(person.id)) return;
    await call("shared_employees?on_conflict=id", {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ ...rowFromPerson(person), updated_at: (/* @__PURE__ */ new Date()).toISOString() })
    });
  }
  async function pullRequests() {
    const rows = await call("shared_requests?select=*&order=updated_at.desc&limit=200");
    if (!Array.isArray(rows)) return null;
    return rows.map(requestFrom).filter((request) => request !== null);
  }
  async function pushRequest(request) {
    if (!ready() || !safeId(request.id)) return;
    const body = JSON.stringify({ ...request.document, source: request.source });
    if (body.length > 1e5) return;
    await call("shared_requests?on_conflict=id", {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: request.id,
        source: request.source,
        status: request.status.slice(0, 40),
        requester_email: request.requesterEmail.slice(0, 160),
        document: request.document,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      })
    });
  }
  return { ready, pullPeople, pushPerson, pullRequests, pushRequest };
}
function farisDocument(request) {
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
    createdAt: request.createdAt
  };
}
function leaveFromShared(document) {
  if (document.source === "faris") return leaveFromFaris(document);
  if (document.source === "handover") return leaveFromHandover(document);
  return null;
}
function leaveFromFaris(document) {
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
    tasks: text(document.tasks).slice(0, 2e3),
    leftover: text(document.leftover).slice(0, 2e3),
    status,
    rejectReason: text(document.rejectReason) || null,
    hrNote: text(document.hrNote) || null,
    decidedAt: text(document.decidedAt) || null,
    issuedAt: text(document.issuedAt) || null,
    createdAt: text(document.createdAt)
  };
}
function leaveFromHandover(document) {
  const status = text(document.status);
  const employee = record(document.employee);
  if (!employee || !handoverStatuses.has(status) || !safeId(text(document.id))) return null;
  const tasks = Array.isArray(document.tasks) ? document.tasks : [];
  const first = record(tasks[0]);
  const names = tasks.map((task) => text(record(task)?.title)).filter(Boolean).join("\n").slice(0, 2e3);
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
    leftover: text(document.generalNotes).slice(0, 2e3),
    status: handoverToFaris(status),
    rejectReason: null,
    hrNote: null,
    decidedAt: null,
    issuedAt: status === "approved" ? text(document.finalizedAt) || null : null,
    createdAt: text(document.createdAt)
  };
}
function handoverToFaris(status) {
  if (status === "pending_manager" || status === "pending_hr") return "awaiting_hr";
  if (status === "returned") return "returned";
  if (status === "approved") return "issued";
  return "awaiting_assignee";
}
function personFrom(row) {
  const record2 = row && typeof row === "object" ? row : null;
  if (!record2 || !safeId(text(record2.id)) || !text(record2.email).includes("@")) return null;
  return {
    id: text(record2.id),
    email: text(record2.email).toLowerCase(),
    name: text(record2.name).slice(0, 80),
    nameEn: text(record2.name_en).slice(0, 80),
    employeeNumber: text(record2.employee_number).slice(0, 20),
    title: text(record2.title).slice(0, 80),
    titleEn: text(record2.title_en).slice(0, 80),
    department: text(record2.department).slice(0, 80),
    departmentEn: text(record2.department_en).slice(0, 80),
    section: text(record2.section).slice(0, 80),
    sectionEn: text(record2.section_en).slice(0, 80),
    branchId: text(record2.branch_id).slice(0, 40),
    managerId: text(record2.manager_id) && safeId(text(record2.manager_id)) ? text(record2.manager_id) : null,
    hr: record2.hr === true || record2.role === "hr",
    role: text(record2.role).slice(0, 20),
    approved: record2.approved !== false
  };
}
function rowFromPerson(person) {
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
    approved: person.approved
  };
}
function requestFrom(row) {
  const record2 = row && typeof row === "object" ? row : null;
  const document = record2?.document;
  if (!record2 || !safeId(text(record2.id)) || !document || typeof document !== "object" || Array.isArray(document)) return null;
  const source = record2.source === "handover" ? "handover" : record2.source === "faris" ? "faris" : null;
  if (!source) return null;
  return {
    id: text(record2.id),
    source,
    status: text(record2.status).slice(0, 40),
    requesterEmail: text(record2.requester_email).slice(0, 160),
    document
  };
}
function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
function safeId(value) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(value);
}
var farisStatuses, handoverStatuses, companyShared;
var init_shared = __esm({
  "server/shared.ts"() {
    "use strict";
    farisStatuses = /* @__PURE__ */ new Set(["awaiting_assignee", "rejected", "awaiting_hr", "returned", "issued"]);
    handoverStatuses = /* @__PURE__ */ new Set(["draft", "pending_acceptance", "pending_manager", "pending_hr", "returned", "approved"]);
    companyShared = createShared();
  }
});

// server/api.ts
function id() {
  return (0, import_node_crypto2.randomBytes)(8).toString("hex");
}
function text2(value) {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : value == null ? null : String(value);
}
function employeeFrom(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    employeeNumber: String(row.employee_number),
    title: String(row.title),
    department: String(row.department),
    managerId: row.manager_id ? String(row.manager_id) : null,
    hr: row.hr === true,
    role: roleOf(row.role),
    approved: row.approved !== false
  };
}
function requestFrom2(row) {
  return {
    id: String(row.id),
    token: String(row.token),
    ownerSub: String(row.owner_sub),
    requesterId: String(row.requester_id),
    requesterName: String(row.requester_name),
    requesterEmail: String(row.requester_email),
    assigneeId: String(row.assignee_id),
    start: String(row.start_on),
    end: String(row.end_on),
    tasks: String(row.tasks),
    leftover: String(row.leftover),
    status: row.status,
    rejectReason: text2(row.reject_reason),
    hrNote: text2(row.hr_note),
    decidedAt: text2(row.decided_at),
    issuedAt: text2(row.issued_at),
    createdAt: text2(row.created_at) ?? ""
  };
}
function mailFrom(row) {
  return {
    id: String(row.id),
    requestId: String(row.request_id),
    to: String(row.to_email),
    toName: String(row.to_name),
    subject: String(row.subject),
    body: String(row.body),
    href: row.href ? String(row.href) : null,
    createdAt: text2(row.created_at) ?? "",
    delivery: String(row.delivery ?? "stored")
  };
}
function clip(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function createApi(database = shared(), options = {}) {
  const nextCode = options.nextCode ?? (() => String((0, import_node_crypto2.randomInt)(0, 1e6)).padStart(6, "0"));
  const deliver = options.deliver ?? sendVerification;
  const link = options.shared ?? companyShared;
  let syncedUntil = 0;
  let sharedHandovers = [];
  async function people() {
    await syncShared();
    const rows = await database.query("select * from employees order by name");
    return rows.map(employeeFrom);
  }
  async function syncShared() {
    if (!link.ready() || Date.now() < syncedUntil) return;
    syncedUntil = Date.now() + 15e3;
    try {
      const remotePeople = await link.pullPeople();
      if (remotePeople) await mergePeople(remotePeople);
      const remoteRequests = await link.pullRequests();
      sharedHandovers = [];
      if (remoteRequests) {
        sharedHandovers = remoteRequests.flatMap((item) => {
          if (item.source !== "handover") return [];
          const request = leaveFromShared(item.document);
          return request ? [request] : [];
        });
      }
    } catch {
      syncedUntil = 0;
    }
  }
  async function mergePeople(remote) {
    const usable = remote.filter((person) => companyEmail2(person.email));
    const remoteEmails = new Set(usable.map((person) => person.email));
    for (const person of usable) {
      const rows = await database.query("select id from employees where lower(email) = lower($1) or id = $2", [person.email, person.id]);
      if (rows[0]) continue;
      const taken = await database.query("select id from employees where id = $1", [person.id]);
      if (taken[0]) continue;
      await database.query(
        `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved)
         values ($1,$2,$3,$4,$5,$6,null,false,'employee',false)`,
        [person.id, person.name || person.email, person.email, person.employeeNumber || person.id, person.title || "\u0645\u0648\u0638\u0641", person.department || "\u0627\u0644\u0641\u0627\u0631\u0633"]
      );
    }
    const local2 = await database.query("select * from employees");
    for (const row of local2) {
      if (remoteEmails.has(String(row.email).toLowerCase())) continue;
      await link.pushPerson(sharedFrom(employeeFrom(row)));
    }
  }
  function sharedFrom(person) {
    return {
      id: person.id,
      email: person.email,
      name: person.name,
      nameEn: person.name,
      employeeNumber: person.employeeNumber,
      title: person.title,
      titleEn: person.title,
      department: person.department,
      departmentEn: person.department,
      section: "",
      sectionEn: "",
      branchId: "",
      managerId: person.managerId,
      hr: Boolean(person.hr),
      role: roleOf(person.role),
      approved: person.approved !== false
    };
  }
  async function publishPerson(person) {
    if (!link.ready()) return;
    try {
      await link.pushPerson(sharedFrom(person));
      syncedUntil = 0;
    } catch {
      syncedUntil = 0;
    }
  }
  async function publishRequestId(requestId) {
    if (!link.ready()) return;
    try {
      const rows = await database.query("select * from leave_requests where id = $1", [requestId]);
      if (!rows[0]) return;
      const request = requestFrom2(rows[0]);
      await link.pushRequest({
        id: request.id,
        source: "faris",
        status: request.status,
        requesterEmail: request.requesterEmail,
        document: farisDocument(request)
      });
      syncedUntil = 0;
    } catch {
      syncedUntil = 0;
    }
  }
  function byId(list, employeeId) {
    return list.find((person) => person.id === employeeId) ?? null;
  }
  function verifiedEmployee(actor, list) {
    if (actor.emailVerified !== true) return null;
    return list.find((person) => sameEmail(person.email, actor.email)) ?? null;
  }
  function view(request, list) {
    const assignee = byId(list, request.assigneeId);
    const requester = requesterOf(request, list);
    const manager = byId(list, requester.managerId);
    const { token: _token, ownerSub: _owner, ...safe } = request;
    return { request: safe, assignee, requester, manager };
  }
  function owns(actor, request) {
    return actor.sub === request.ownerSub;
  }
  async function saveMails(letters) {
    for (const letter of letters) {
      const delivery = await deliverMail(letter);
      await database.query(
        `insert into mails (id, request_id, to_email, to_name, subject, body, href, delivery, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [letter.id, letter.requestId, letter.to, letter.toName, letter.subject, letter.body.slice(0, 4e3), letter.href, delivery, letter.createdAt]
      );
    }
  }
  const denied = { status: 403, body: { error: "\u0627\u0644\u0625\u064A\u0645\u064A\u0644 \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0623\u0648 \u0627\u0644\u0631\u0645\u0632 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D." } };
  async function claimAttempt(key, limit) {
    const rows = await database.query(
      `insert into login_attempts (viewer_sub, failures, locked_until)
       values ($1, 1, null)
       on conflict (viewer_sub) do update
       set failures = login_attempts.failures + 1,
           locked_until = case when login_attempts.failures + 1 >= $2 then now() + interval '15 minutes' else null end
       where login_attempts.locked_until is null or login_attempts.locked_until <= now()
       returning failures`,
      [key, limit]
    );
    return rows[0] ?? null;
  }
  async function claimSlow(key) {
    const rows = await database.query(
      `update login_attempts
       set next_check_at = now() + interval '30 seconds'
       where viewer_sub = $1 and locked_until > now() and (next_check_at is null or next_check_at <= now())
       returning viewer_sub`,
      [key]
    );
    return rows.length > 0;
  }
  async function account(actor) {
    const rows = actor.emailVerified && companyEmail2(actor.email) ? await database.query(
      "select email, (password_hash is not null) as has_password from employees where lower(email) = lower($1)",
      [actor.email]
    ) : [];
    return {
      name: actor.name || actor.email,
      email: rows[0] ? String(rows[0].email) : actor.email,
      title: "",
      hr: false,
      employee: false,
      registered: rows.length > 0,
      hasPassword: rows[0]?.has_password === true
    };
  }
  async function login(actor, body) {
    if (!actor?.emailVerified || !actor.sub || !actor.email) return { status: 401, body: { error: "\u0633\u062C\u0644 \u0627\u0644\u062F\u062E\u0648\u0644." } };
    const payload = body && typeof body === "object" ? body : {};
    const email = companyEmail2(payload.email) ?? "";
    const password = typeof payload.password === "string" ? payload.password : "";
    if (!companyEmail2(actor.email) || !email) return { status: 403, body: { error: "\u0627\u0644\u062F\u062E\u0648\u0644 \u064A\u0643\u0648\u0646 \u0628\u0625\u064A\u0645\u064A\u0644 \u062D\u0633\u0627\u0628\u0643 \u0625\u0630\u0627 \u0643\u0627\u0646 \u0636\u0645\u0646 \u0645\u0648\u0638\u0641\u064A \u0627\u0644\u0634\u0631\u0643\u0629." } };
    const rows = await database.query(
      "select id, name, email, title, hr, role, password_hash, approved from employees where lower(email) = lower($1)",
      [actor.email]
    );
    const employee = rows[0];
    if (!employee || !sameEmail(String(employee.email), email)) {
      return { status: 403, body: { error: "\u0627\u0644\u062F\u062E\u0648\u0644 \u064A\u0643\u0648\u0646 \u0628\u0625\u064A\u0645\u064A\u0644 \u062D\u0633\u0627\u0628\u0643 \u0625\u0630\u0627 \u0643\u0627\u0646 \u0636\u0645\u0646 \u0645\u0648\u0638\u0641\u064A \u0627\u0644\u0634\u0631\u0643\u0629." } };
    }
    if (password.length < 10 || password.length > 200) {
      return { status: 400, body: { error: "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0661\u0660 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644." } };
    }
    const stored = typeof employee.password_hash === "string" ? employee.password_hash : "";
    if (stored) {
      const slot = await claimAttempt(actor.sub, 8);
      if (!slot && !await claimSlow(actor.sub)) return { status: 429, body: { error: "\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0643\u062B\u064A\u0631\u0629. \u062C\u0631\u0651\u0628 \u0628\u0639\u062F \u0642\u0644\u064A\u0644." } };
      if (!await verifyPassword(password, stored)) return denied;
    } else {
      await database.query("update employees set password_hash = $2 where id = $1 and password_hash is null", [employee.id, await hashPassword(password)]);
    }
    await database.query("delete from login_attempts where viewer_sub = $1", [actor.sub]);
    const sessionId = (0, import_node_crypto2.randomBytes)(32).toString("base64url");
    await database.query(
      "insert into sessions (id, employee_id, viewer_sub, expires_at) values ($1,$2,$3, now() + interval '12 hours')",
      [sessionId, employee.id, actor.sub]
    );
    return {
      status: 200,
      body: {
        name: String(employee.name),
        email: String(employee.email),
        title: String(employee.title),
        hr: employee.hr === true,
        employee: true,
        role: roleOf(employee.role),
        approved: employee.approved !== false
      },
      sessionId
    };
  }
  function openAccount() {
    return {
      name: "",
      email: "",
      title: "",
      hr: false,
      employee: false,
      registered: true,
      hasPassword: true
    };
  }
  async function requestCode(body, source = "") {
    const payload = body && typeof body === "object" ? body : {};
    const email = companyEmail2(payload.email);
    const signup = payload.purpose === "signup";
    if (!email) return { status: 400, body: { error: "\u0644\u0627\u060C \u0627\u0644\u0625\u064A\u0645\u064A\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0645\u0646 \u0627\u0644\u0641\u0627\u0631\u0633." } };
    const codeKey = `code:${email}`;
    const locked = await database.query("select locked_until from login_attempts where viewer_sub = $1 and locked_until > now()", [codeKey]);
    if (locked[0]) return { status: 429, body: { error: "\u062D\u0627\u0648\u0644\u064A \u0628\u0639\u062F \u0642\u0644\u064A\u0644." } };
    const bucket = (0, import_node_crypto2.createHash)("sha256").update(source || "local").digest("hex").slice(0, 16);
    const reserved = await database.transaction(async (query) => {
      await query("select pg_advisory_xact_lock(hashtext($1))", ["faris-code-sends"]);
      const counts = await query(
        `select
           count(*) filter (where lower(email) = lower($1) and created_at > now() - interval '15 minutes')::int as recent,
           count(*) filter (where lower(email) = lower($1) and created_at > now() - interval '1 day')::int as day,
           count(*) filter (where created_at > now() - interval '1 hour')::int as hour,
           count(*) filter (where source = $2 and created_at > now() - interval '1 hour')::int as bucket
         from code_sends`,
        [email, bucket]
      );
      const row = counts[0] ?? {};
      if (Number(row.recent ?? 0) >= 3 || Number(row.day ?? 0) >= 6 || Number(row.hour ?? 0) >= 40 || Number(row.bucket ?? 0) >= 8) return false;
      await query("insert into code_sends (id, email, source) values ($1,$2,$3)", [id(), email, bucket]);
      await query("delete from code_sends where created_at < now() - interval '1 day'");
      return true;
    });
    if (!reserved) return { status: 429, body: { error: "\u062D\u0627\u0648\u0644\u064A \u0628\u0639\u062F \u0642\u0644\u064A\u0644." } };
    if (signup) {
      const existing = await database.query("select password_hash from employees where lower(email) = lower($1)", [email]);
      if (typeof existing[0]?.password_hash === "string" && existing[0].password_hash.length > 0) {
        return { status: 409, body: { error: "\u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0648\u062C\u0648\u062F \u0645\u0633\u0628\u0642\u0627\u064B." } };
      }
    }
    const code = nextCode();
    if (!/^\d{6}$/.test(code)) return { status: 500, body: { error: "\u062A\u0639\u0630\u0631 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0631\u0645\u0632." } };
    const codeId = id();
    await database.query("delete from email_codes where lower(email) = lower($1) or created_at < now() - interval '1 day'", [email]);
    await database.query(
      "insert into email_codes (id, email, code_hash, expires_at) values ($1,$2,$3, now() + interval '10 minutes')",
      [codeId, email, await hashPassword(code)]
    );
    const delivery = await deliver(email, code);
    if (delivery !== "sent") {
      await database.query("delete from email_codes where id = $1", [codeId]);
      return { status: 503, body: { error: "\u062A\u0639\u0630\u0631 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u0622\u0646." } };
    }
    return { status: 200, body: { ok: true } };
  }
  async function takeCode(email, code) {
    if (!/^\d{6}$/.test(code)) return "bad";
    const rows = await database.transaction(
      async (query) => query(
        `with target as (
           select id from email_codes
           where lower(email) = lower($1) and used_at is null and expires_at > now() and attempts < 5
           order by created_at desc
           limit 1
           for update
         )
         update email_codes set attempts = attempts + 1
         where id in (select id from target)
         returning id, code_hash, attempts`,
        [email]
      )
    );
    const row = rows[0];
    if (!row || typeof row.code_hash !== "string") return "bad";
    if (await verifyPassword(code, row.code_hash)) {
      const used = await database.query("update email_codes set used_at = now() where id = $1 and used_at is null returning id", [row.id]);
      return used.length > 0 ? "ok" : "bad";
    }
    if (Number(row.attempts) >= 5) await database.query("update email_codes set used_at = now() where id = $1", [row.id]);
    return "bad";
  }
  function sessionFor(employee) {
    const sessionId = (0, import_node_crypto2.randomBytes)(32).toString("base64url");
    return database.query("insert into sessions (id, employee_id, viewer_sub, expires_at) values ($1,$2,$3, now() + interval '12 hours')", [
      sessionId,
      employee.id,
      `public:${employee.id}`
    ]).then(() => ({
      status: 200,
      body: {
        name: String(employee.name),
        email: String(employee.email),
        title: String(employee.title),
        hr: employee.hr === true,
        employee: true,
        role: roleOf(employee.role),
        approved: employee.approved !== false
      },
      sessionId
    }));
  }
  async function loginOpen(body) {
    const payload = body && typeof body === "object" ? body : {};
    const signup = payload.purpose === "signup";
    const email = companyEmail2(payload.email) ?? "";
    const password = typeof payload.password === "string" ? payload.password : "";
    const code = typeof payload.code === "string" ? payload.code.trim() : "";
    if (signup && !email) return { status: 400, body: { error: "\u0644\u0627\u060C \u0627\u0644\u0625\u064A\u0645\u064A\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0645\u0646 \u0627\u0644\u0641\u0627\u0631\u0633." } };
    if (!email) return denied;
    if (password.length < 10 || password.length > 200) return { status: 400, body: { error: "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0661\u0660 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644." } };
    if (signup) {
      const existing = await database.query("select password_hash from employees where lower(email) = lower($1)", [email]);
      if (typeof existing[0]?.password_hash === "string" && existing[0].password_hash.length > 0) {
        return { status: 409, body: { error: "\u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0648\u062C\u0648\u062F \u0645\u0633\u0628\u0642\u0627\u064B." } };
      }
    }
    const attemptKey = `open:${email}`;
    const slot = await claimAttempt(attemptKey, 8);
    if (!slot && !await claimSlow(attemptKey)) return { status: 429, body: { error: "\u062D\u0627\u0648\u0644\u064A \u0628\u0639\u062F \u0642\u0644\u064A\u0644." } };
    const rows = await database.query(
      "select id, name, email, title, hr, role, password_hash, approved from employees where lower(email) = lower($1)",
      [email]
    );
    const employee = rows[0];
    const stored = typeof employee?.password_hash === "string" ? employee.password_hash : "";
    if (stored) {
      if (!await verifyPassword(password, stored)) return denied;
      await database.query("delete from login_attempts where viewer_sub = $1", [attemptKey]);
      return sessionFor(employee);
    }
    const codeKey = `code:${email}`;
    if (!/^\d{6}$/.test(code)) return denied;
    if (!await claimAttempt(codeKey, 5)) return { status: 429, body: { error: "\u062D\u0627\u0648\u0644\u064A \u0628\u0639\u062F \u0642\u0644\u064A\u0644." } };
    if (await takeCode(email, code) !== "ok") return denied;
    await database.query("delete from login_attempts where viewer_sub = $1", [codeKey]);
    const hash = await hashPassword(password);
    if (employee) {
      const updated = await database.query(
        "update employees set password_hash = $2 where id = $1 and password_hash is null returning id",
        [employee.id, hash]
      );
      if (!updated[0]) return denied;
      await database.query("delete from login_attempts where viewer_sub = $1", [attemptKey]);
      return sessionFor({ ...employee, password_hash: hash });
    }
    const count = await database.query("select count(*)::int as count from employees");
    if (Number(count[0]?.count ?? 0) >= 80) return { status: 429, body: { error: "\u0648\u0635\u0644 \u062D\u062F \u062D\u0633\u0627\u0628\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629." } };
    const name = email.split("@")[0].replace(/[._-]+/g, " ").trim();
    if (name.length < 2) return { status: 400, body: { error: "\u0627\u0643\u062A\u0628\u064A \u0627\u0633\u0645 \u0627\u0644\u0625\u064A\u0645\u064A\u0644." } };
    const employeeNumber = String(2e3 + (0, import_node_crypto2.randomInt)(0, 7e3));
    const personId = id();
    const created = {
      id: personId,
      name,
      email,
      title: "\u0645\u0648\u0638\u0641",
      hr: false,
      role: "employee",
      approved: false
    };
    await database.query(
      `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved, password_hash)
       values ($1,$2,$3,$4,$5,$6,null,false,'employee',false,$7)`,
      [personId, name, email, employeeNumber, "\u0645\u0648\u0638\u0641", "\u0627\u0644\u0641\u0627\u0631\u0633", hash]
    );
    await publishPerson({
      id: personId,
      name,
      email,
      employeeNumber,
      title: "\u0645\u0648\u0638\u0641",
      department: "\u0627\u0644\u0641\u0627\u0631\u0633",
      managerId: null,
      hr: false,
      role: "employee",
      approved: false
    });
    await database.query("delete from login_attempts where viewer_sub = $1", [attemptKey]);
    return sessionFor(created);
  }
  async function logout(actor, sessionId) {
    if (actor?.sub && sessionId) {
      await database.query("delete from sessions where id = $1 and viewer_sub = $2", [sessionId, actor.sub]);
    }
    return { status: 200, body: { ok: true } };
  }
  async function logoutOpen(sessionId) {
    if (sessionId) await database.query("delete from sessions where id = $1 and viewer_sub like 'public:%'", [sessionId]);
    return { status: 200, body: { ok: true } };
  }
  async function openSession(sessionId) {
    if (!sessionId) return null;
    const rows = await database.query(
      `select e.id, e.name, e.email from sessions s
       join employees e on e.id = s.employee_id
       where s.id = $1 and s.viewer_sub = ('public:' || e.id) and s.expires_at > now()`,
      [sessionId]
    );
    const row = rows[0];
    if (!row) return null;
    return { sub: `staff:${row.id}`, email: String(row.email), name: String(row.name), emailVerified: true };
  }
  async function sessionActor(actor, sessionId) {
    if (!actor?.emailVerified || !actor.sub || !sessionId) return null;
    const rows = await database.query(
      `select e.id, e.name, e.email from sessions s
       join employees e on e.id = s.employee_id
       where s.id = $1 and s.viewer_sub = $2 and s.expires_at > now()`,
      [sessionId, actor.sub]
    );
    const row = rows[0];
    if (!row || !companyEmail2(actor.email) || !sameEmail(String(row.email), actor.email)) return null;
    return { sub: `staff:${row.id}`, email: String(row.email), name: String(row.name), emailVerified: true };
  }
  async function dispatch(method, url, body, actor) {
    const parsed = new URL(url, "http://faris.local");
    const parts = parsed.pathname.split("/").filter(Boolean);
    const payload = body && typeof body === "object" ? body : {};
    if (!actor?.sub || !actor.email) return { status: 401, body: { error: "\u0633\u062C\u0644 \u0627\u0644\u062F\u062E\u0648\u0644." } };
    const list = await people();
    const active = list.filter((person) => person.approved !== false);
    const employee = verifiedEmployee(actor, list);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const companyOnly = { status: 403, body: { error: "\u0627\u0644\u062F\u062E\u0648\u0644 \u0644\u0645\u0648\u0638\u0641\u064A \u0627\u0644\u0641\u0627\u0631\u0633 \u0641\u0642\u0637." } };
    if (method === "GET" && parsed.pathname === "/api/me") {
      return {
        status: 200,
        body: {
          name: employee ? employee.name : actor.name || actor.email,
          email: actor.email,
          title: employee?.title ?? "",
          hr: Boolean(employee?.hr),
          employee: Boolean(employee),
          role: employee ? roleOf(employee.role) : "employee",
          approved: employee ? employee.approved !== false : false
        }
      };
    }
    if (employee && employee.approved === false) return { status: 403, body: { error: "\u0627\u0644\u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0645\u0648\u0627\u0641\u0642\u0629 \u0627\u0644\u0645\u0627\u0644\u0643." } };
    if (method === "GET" && parsed.pathname === "/api/directory") {
      if (!employee) return companyOnly;
      return {
        status: 200,
        body: active.filter((person) => person.id !== employee.id).map((person) => ({ id: person.id, name: person.name, department: person.department }))
      };
    }
    if (method === "GET" && parsed.pathname === "/api/ollama") {
      return { status: 200, body: await ollamaStatus() };
    }
    if (method === "GET" && parsed.pathname === "/api/mail") {
      if (!employee) return companyOnly;
      const rows = await database.query(
        "select * from mails where lower(to_email) = lower($1) order by created_at desc limit 100",
        [employee.email]
      );
      return { status: 200, body: rows.map(mailFrom) };
    }
    if (method === "GET" && parsed.pathname === "/api/people") {
      if (!employee || !canManagePeople(roleOf(employee.role))) return { status: 403, body: { error: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u064A\u0646 \u0644\u0644\u0645\u0627\u0644\u0643." } };
      return {
        status: 200,
        body: list.map((person) => ({
          id: person.id,
          name: person.name,
          email: person.email,
          title: person.title,
          department: person.department,
          role: roleOf(person.role),
          approved: person.approved !== false
        }))
      };
    }
    if (method === "POST" && parsed.pathname === "/api/people") {
      if (!employee || !canManagePeople(roleOf(employee.role))) return { status: 403, body: { error: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u064A\u0646 \u0644\u0644\u0645\u0627\u0644\u0643." } };
      const email = companyEmail2(payload.email);
      const name = clip(payload.name, 80);
      const title = clip(payload.title, 80);
      const department = clip(payload.department, 80);
      const employeeNumber = clip(payload.employeeNumber, 20);
      const role = payload.role === "admin" ? "admin" : payload.role === "employee" || payload.role == null ? "employee" : null;
      if (!email || name.length < 2 || title.length < 2 || department.length < 2 || employeeNumber.length < 2 || !role) {
        return { status: 400, body: { error: "\u0623\u0636\u0641 \u0634\u062E\u0635\u064B\u0627 \u0628\u0625\u064A\u0645\u064A\u0644 \u0639\u0644\u0649 \u0646\u0637\u0627\u0642 \u0627\u0644\u0634\u0631\u0643\u0629\u060C \u0648\u0627\u0633\u0645 \u0648\u0645\u0633\u0645\u0649 \u0648\u0642\u0633\u0645." } };
      }
      const managerId = typeof payload.managerId === "string" && list.some((person) => person.id === payload.managerId) ? payload.managerId : null;
      const existing = await database.query("select id from employees where lower(email) = lower($1)", [email]);
      if (existing.length > 0) return { status: 409, body: { error: "\u0647\u0630\u0627 \u0627\u0644\u0625\u064A\u0645\u064A\u0644 \u0645\u0636\u0627\u0641 \u0645\u0646 \u0642\u0628\u0644." } };
      const personId = id();
      await database.query(
        `insert into employees (id, name, email, employee_number, title, department, manager_id, hr, role, approved)
         values ($1,$2,$3,$4,$5,$6,$7,false,$8,true)`,
        [personId, name, email, employeeNumber, title, department, managerId, role]
      );
      await publishPerson({ id: personId, name, email, employeeNumber, title, department, managerId, hr: false, role, approved: true });
      return { status: 201, body: { id: personId, name, email, title, department, role } };
    }
    if (method === "POST" && parts[0] === "api" && parts[1] === "people" && parts[2] && parts.length === 3) {
      if (!employee || !canManagePeople(roleOf(employee.role))) return { status: 403, body: { error: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u064A\u0646 \u0644\u0644\u0645\u0627\u0644\u0643." } };
      if (!/^[a-z0-9_-]{1,80}$/.test(parts[2])) return { status: 404, body: { error: "\u0627\u0644\u0634\u062E\u0635 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      if (payload.approved === true && payload.role == null) {
        const target2 = list.find((person) => person.id === parts[2]);
        if (!target2) return { status: 404, body: { error: "\u0627\u0644\u0634\u062E\u0635 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
        await database.query("update employees set approved = true where id = $1", [target2.id]);
        await publishPerson({ ...target2, approved: true });
        return { status: 200, body: { id: target2.id, approved: true } };
      }
      const role = payload.role === "owner" || payload.role === "admin" || payload.role === "employee" ? payload.role : null;
      if (!role) return { status: 400, body: { error: "\u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629: \u0645\u0627\u0644\u0643 \u0623\u0648 \u0645\u0634\u0631\u0641 \u0623\u0648 \u0645\u0648\u0638\u0641." } };
      const target = list.find((person) => person.id === parts[2]);
      if (!target) return { status: 404, body: { error: "\u0627\u0644\u0634\u062E\u0635 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      if (roleOf(target.role) === "owner" && role !== "owner") {
        const owners = list.filter((person) => roleOf(person.role) === "owner");
        if (owners.length < 2) return { status: 409, body: { error: "\u0644\u0627\u0632\u0645 \u064A\u0628\u0642\u0649 \u0645\u0627\u0644\u0643 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644." } };
      }
      await database.query("update employees set role = $2 where id = $1", [target.id, role]);
      await publishPerson({ ...target, role });
      return { status: 200, body: { id: target.id, role } };
    }
    if (method === "GET" && parsed.pathname === "/api/files") {
      if (!employee) return companyOnly;
      const rows = await database.query("select id, name from company_files order by created_at limit 40");
      return { status: 200, body: rows.map((row) => ({ id: String(row.id), name: String(row.name) })) };
    }
    if (method === "POST" && parsed.pathname === "/api/files") {
      if (!employee || !canManageFiles(roleOf(employee.role))) return { status: 403, body: { error: "\u0625\u0636\u0627\u0641\u0629 \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629 \u0644\u0644\u0645\u0634\u0631\u0641 \u0623\u0648 \u0627\u0644\u0645\u0627\u0644\u0643." } };
      const name = clip(payload.name, 120);
      const bodyText = clip(payload.body, FILE_CHARS);
      if (name.length < 2 || bodyText.length < 12) return { status: 400, body: { error: "\u0627\u0643\u062A\u0628 \u0627\u0633\u0645 \u0627\u0644\u0645\u0644\u0641 \u0648\u0646\u0635\u0647." } };
      const count = await database.query("select count(*)::int as count from company_files");
      if (Number(count[0]?.count ?? 0) >= FILE_LIMIT) return { status: 429, body: { error: "\u0648\u0635\u0644 \u062D\u062F \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629." } };
      const fileId = id();
      await database.query("insert into company_files (id, name, body, uploaded_by) values ($1,$2,$3,$4)", [fileId, name, bodyText, employee.id]);
      return { status: 201, body: { id: fileId, name } };
    }
    if (method === "POST" && parts[0] === "api" && parts[1] === "files" && parts[2] && parts.length === 3) {
      if (!employee || !canManageFiles(roleOf(employee.role))) return { status: 403, body: { error: "\u062D\u0630\u0641 \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629 \u0644\u0644\u0645\u0634\u0631\u0641 \u0623\u0648 \u0627\u0644\u0645\u0627\u0644\u0643." } };
      if (!/^[a-z0-9_-]{1,40}$/.test(parts[2])) return { status: 404, body: { error: "\u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      const rows = await database.query("delete from company_files where id = $1 returning id", [parts[2]]);
      if (!rows[0]) return { status: 404, body: { error: "\u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      return { status: 200, body: { id: parts[2], deleted: true } };
    }
    if (method === "POST" && parsed.pathname === "/api/chat") {
      if (!employee) return companyOnly;
      const draft = payload.draft;
      const message = clip(payload.text, 2e3);
      const started = Boolean(
        draft?.intent || draft?.start || draft?.end || draft?.tasks || draft?.leftover || draft?.recipientId || draft?.identityFor || draft?.identityReason
      );
      if (!started && policyQuestion(message)) {
        const rows = await database.query("select name, body from company_files order by created_at limit 40");
        const files = rows.map((row) => ({ name: String(row.name), body: String(row.body) }));
        const found = answerFromFiles(message, files);
        if (!found) return { status: 200, body: { draft, say: "\u0645\u0627 \u0644\u0642\u064A\u062A \u0647\u0630\u0627 \u0641\u064A \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629.", ready: false, choices: [], engine: "files" } };
        const polished = await companyReply(message, found.body);
        const say = polished ?? `\u0645\u0646 \xAB${found.name}\xBB: ${found.body}`;
        return { status: 200, body: { draft, say, ready: false, choices: [], engine: polished ? "ollama" : "files" } };
      }
      const result = turn(
        draft,
        message,
        active.map((person) => ({ id: person.id, name: person.name, department: person.department }))
      );
      const phrased = await phraseReply(`\u0642\u0644 \u0644\u0644\u0645\u0648\u0638\u0641 \u0647\u0630\u0627 \u0627\u0644\u0631\u062F \u0628\u0627\u0644\u0645\u0639\u0646\u0649 \u0646\u0641\u0633\u0647\u060C \u0628\u0627\u062E\u062A\u0635\u0627\u0631:
${result.say}`);
      return { status: 200, body: { ...result, say: phrased ?? result.say, engine: phrased ? "ollama" : "rules" } };
    }
    if (method === "POST" && parsed.pathname === "/api/requests") {
      if (!employee) return companyOnly;
      const input = {
        recipientId: typeof payload.recipientId === "string" ? payload.recipientId : null,
        start: clip(payload.start, 80) || null,
        end: clip(payload.end, 80) || null,
        tasks: clip(payload.tasks, 2e3) || null,
        leftover: clip(payload.leftover, 2e3) || null
      };
      const checked = checkLeave(input, { id: employee.id, email: employee.email }, active);
      if ("error" in checked) return { status: 400, body: { error: checked.error } };
      const count = await database.query("select count(*)::int as count from leave_requests where requester_id = $1", [employee.id]);
      if (Number(count[0]?.count ?? 0) >= REQUEST_LIMIT) return { status: 429, body: { error: "\u0648\u0635\u0644 \u062D\u062F \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u062A\u0633\u0644\u064A\u0645." } };
      const request = {
        id: id(),
        token: id(),
        ownerSub: actor.sub,
        requesterId: employee.id,
        requesterName: employee.name,
        requesterEmail: employee.email,
        assigneeId: checked.assignee.id,
        start: input.start ?? "",
        end: input.end ?? "",
        tasks: input.tasks ?? "",
        leftover: input.leftover ?? "",
        status: "awaiting_assignee",
        rejectReason: null,
        hrNote: null,
        decidedAt: null,
        issuedAt: null,
        createdAt: now
      };
      await database.query(
        `insert into leave_requests
         (id, token, owner_sub, requester_id, requester_name, requester_email, assignee_id, start_on, end_on, tasks, leftover, status, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          request.id,
          request.token,
          request.ownerSub,
          request.requesterId,
          request.requesterName,
          request.requesterEmail,
          request.assigneeId,
          request.start,
          request.end,
          request.tasks,
          request.leftover,
          request.status,
          request.createdAt
        ]
      );
      const href = `/approve/${request.token}`;
      const letter = assigneeLetter(request, checked.assignee, requesterOf(request, list));
      const written = await phraseReply(`\u0627\u0643\u062A\u0628 \u0625\u064A\u0645\u064A\u0644\u064B\u0627 \u0642\u0635\u064A\u0631\u064B\u0627 \u0628\u0647\u0630\u0627 \u0627\u0644\u0645\u062D\u062A\u0648\u0649\u060C \u0648\u0627\u0630\u0643\u0631 \u0627\u0644\u0631\u0627\u0628\u0637 ${href}:
${letter}`);
      const requester = requesterOf(request, list);
      await saveMails([
        {
          id: id(),
          requestId: request.id,
          to: checked.assignee.email,
          toName: checked.assignee.name,
          subject: `\u062A\u0633\u0644\u064A\u0645 \u0645\u0647\u0627\u0645 \u0623\u062B\u0646\u0627\u0621 \u0625\u062C\u0627\u0632\u0629 ${requester.name}`,
          body: written ?? `${letter}

\u0627\u0644\u0631\u0627\u0628\u0637: ${href}`,
          href,
          createdAt: now
        },
        {
          id: id(),
          requestId: request.id,
          to: requester.email,
          toName: requester.name,
          subject: `\u0627\u0646\u0631\u0633\u0644 \u0637\u0644\u0628 \u0625\u062C\u0627\u0632\u062A\u0643 \u0625\u0644\u0649 ${checked.assignee.name}`,
          body: `\u0627\u0646\u0631\u0633\u0644 \u0627\u0644\u0637\u0644\u0628 \u0625\u0644\u0649 ${checked.assignee.name} \u0639\u0644\u0649 ${checked.assignee.email}. \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u062A\u0635\u064A\u0631 \u0645\u0646 \u0628\u0631\u064A\u062F\u0647\u0627\u060C \u0648\u0628\u0639\u062F\u0647\u0627 \u0627\u0644\u0645\u0648\u0627\u0631\u062F \u0627\u0644\u0628\u0634\u0631\u064A\u0629 \u062A\u0635\u062F\u0631 \u0627\u0644\u0646\u0645\u0648\u0630\u062C.`,
          href: null,
          createdAt: now
        }
      ]);
      await publishRequestId(request.id);
      return { status: 201, body: view(request, list) };
    }
    if (method === "GET" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      if (!employee) return companyOnly;
      const rows = await database.query("select * from leave_requests where token = $1", [parts[2]]);
      const request = rows[0] ? requestFrom2(rows[0]) : null;
      if (!request || byId(list, request.assigneeId)?.id !== employee.id) return { status: 404, body: { error: "\u0627\u0644\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      return { status: 200, body: view(request, list) };
    }
    if (method === "POST" && parts[0] === "api" && parts[1] === "approve" && parts[2]) {
      if (!employee) return companyOnly;
      const outcome = await database.transaction(async (query) => {
        const rows = await query("select * from leave_requests where token = $1 for update", [parts[2]]);
        const request = rows[0] ? requestFrom2(rows[0]) : null;
        if (!request || byId(list, request.assigneeId)?.id !== employee.id) return { status: 404, body: { error: "\u0627\u0644\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
        if (request.status !== "awaiting_assignee") return { status: 409, body: { error: "\u0627\u0644\u0637\u0644\u0628 \u0627\u062A\u062D\u062F\u062F \u0645\u0646 \u0642\u0628\u0644." } };
        const decision = payload.decision === "reject" ? "reject" : payload.decision === "approve" ? "approve" : null;
        if (!decision) return { status: 400, body: { error: "\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0623\u0648 \u0627\u0644\u0631\u0641\u0636." } };
        const reason = clip(payload.reason, 500);
        if (decision === "reject" && reason.length < 2) return { status: 400, body: { error: "\u0627\u0643\u062A\u0628 \u0633\u0628\u0628 \u0627\u0644\u0631\u0641\u0636." } };
        request.status = decision === "approve" ? "awaiting_hr" : "rejected";
        request.rejectReason = decision === "reject" ? reason : null;
        request.decidedAt = now;
        await query(
          "update leave_requests set status = $2, reject_reason = $3, decided_at = $4 where id = $1",
          [request.id, request.status, request.rejectReason, request.decidedAt]
        );
        return { status: 200, body: view(request, list), letters: decisionMails(request, now, id, list) };
      });
      if (outcome.letters) await saveMails(outcome.letters);
      if (outcome.status === 200) {
        const saved = await database.query("select id from leave_requests where token = $1", [parts[2]]);
        if (saved[0]) await publishRequestId(String(saved[0].id));
      }
      const { letters: _letters, ...result } = outcome;
      return result;
    }
    if (method === "GET" && parsed.pathname === "/api/hr") {
      if (!employee?.hr) return { status: 403, body: { error: "\u0647\u0630\u0647 \u0627\u0644\u0635\u0641\u062D\u0629 \u0644\u0644\u0645\u0648\u0627\u0631\u062F \u0627\u0644\u0628\u0634\u0631\u064A\u0629." } };
      const rows = await database.query("select * from leave_requests order by created_at desc limit 100");
      const local2 = rows.map((row) => view(requestFrom2(row), list));
      const seen = new Set(local2.map((item) => item.request.id));
      const extra = sharedHandovers.filter((request) => !seen.has(request.id)).map((request) => view(request, list));
      return { status: 200, body: [...local2, ...extra] };
    }
    if (method === "POST" && parts[0] === "api" && parts[1] === "hr" && parts[2]) {
      if (!employee?.hr) return { status: 403, body: { error: "\u0647\u0630\u0627 \u0627\u0644\u0625\u062C\u0631\u0627\u0621 \u0644\u0644\u0645\u0648\u0627\u0631\u062F \u0627\u0644\u0628\u0634\u0631\u064A\u0629." } };
      if (sharedHandovers.some((request) => request.id === parts[2])) {
        return { status: 409, body: { error: "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u064A\u062A\u0627\u0628\u0639 \u0645\u0646 \u0646\u0638\u0627\u0645 \u0627\u0644\u062A\u0633\u0644\u064A\u0645." } };
      }
      const outcome = await database.transaction(async (query) => {
        const rows = await query("select * from leave_requests where id = $1 for update", [parts[2]]);
        const request = rows[0] ? requestFrom2(rows[0]) : null;
        if (!request) return { status: 404, body: { error: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
        if (request.status !== "awaiting_hr") return { status: 409, body: { error: "\u0627\u0644\u0637\u0644\u0628 \u0645\u0648 \u0639\u0646\u062F \u0627\u0644\u0645\u0648\u0627\u0631\u062F \u0627\u0644\u0628\u0634\u0631\u064A\u0629 \u0627\u0644\u0622\u0646." } };
        const action = payload.action === "return" ? "return" : payload.action === "issue" ? "issue" : null;
        if (!action) return { status: 400, body: { error: "\u062D\u062F\u062F \u0627\u0644\u0625\u062C\u0631\u0627\u0621." } };
        if (action === "return") {
          const note = clip(payload.note, 500);
          if (note.length < 2) return { status: 400, body: { error: "\u0627\u0643\u062A\u0628 \u0633\u0628\u0628 \u0627\u0644\u0625\u0631\u062C\u0627\u0639." } };
          request.status = "returned";
          request.hrNote = note;
          await query("update leave_requests set status = $2, hr_note = $3 where id = $1", [request.id, request.status, note]);
          const requester = requesterOf(request, list);
          return {
            status: 200,
            body: view(request, list),
            letters: [
              {
                id: id(),
                requestId: request.id,
                to: requester.email,
                toName: requester.name,
                subject: "\u0627\u0644\u0645\u0648\u0627\u0631\u062F \u0627\u0644\u0628\u0634\u0631\u064A\u0629 \u0631\u062C\u0651\u0639\u062A \u0627\u0644\u0637\u0644\u0628",
                body: `\u0627\u0644\u0637\u0644\u0628 \u0631\u062C\u0639 \u0644\u0623\u0646: ${note}`,
                href: null,
                createdAt: now
              }
            ]
          };
        }
        request.status = "issued";
        request.issuedAt = now;
        await query("update leave_requests set status = $2, issued_at = $3 where id = $1", [request.id, request.status, now]);
        return { status: 200, body: view(request, list), letters: issueMails(request, now, id, list) };
      });
      if (outcome.letters) await saveMails(outcome.letters);
      if (outcome.status === 200) await publishRequestId(parts[2]);
      const { letters: _letters, ...result } = outcome;
      return result;
    }
    if (method === "GET" && parts[0] === "api" && parts[1] === "form" && parts[2]) {
      if (!employee) return companyOnly;
      const rows = await database.query("select * from leave_requests where id = $1", [parts[2]]);
      const request = rows[0] ? requestFrom2(rows[0]) : null;
      if (!request) return { status: 404, body: { error: "\u0627\u0644\u0646\u0645\u0648\u0630\u062C \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      const requester = requesterOf(request, list);
      const assignee = byId(list, request.assigneeId);
      const manager = byId(list, requester.managerId);
      const allowed = owns(actor, request) || employee.hr || [requester, assignee, manager].some((person) => person?.id === employee.id);
      if (!allowed) return { status: 404, body: { error: "\u0627\u0644\u0646\u0645\u0648\u0630\u062C \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
      if (request.status !== "issued") return { status: 409, body: { error: "\u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0645\u0627 \u0635\u062F\u0631 \u0628\u0639\u062F." } };
      return { status: 200, body: view(request, list) };
    }
    return { status: 404, body: { error: "\u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." } };
  }
  return { dispatch, login, loginOpen, requestCode, logout, logoutOpen, sessionActor, openSession, account, openAccount };
}
var import_node_crypto2, REQUEST_LIMIT, FILE_LIMIT, FILE_CHARS;
var init_api = __esm({
  "server/api.ts"() {
    "use strict";
    import_node_crypto2 = require("node:crypto");
    init_dialogue();
    init_handover();
    init_access();
    init_db();
    init_knowledge();
    init_mailer();
    init_ollama();
    init_passwords();
    init_shared();
    REQUEST_LIMIT = 40;
    FILE_LIMIT = 40;
    FILE_CHARS = 4e3;
  }
});

// server/guard.ts
function header(headers, name) {
  const value = headers[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}
function isLoopback(address) {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}
function isInternalHost(host) {
  const name = host.split(":")[0];
  return name === "localhost" || name === "127.0.0.1" || name === "::1";
}
function originAllowed(headers, remoteAddress = "") {
  const origin = header(headers, "origin");
  if (!origin) return false;
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = header(headers, "host");
  if (host && originHost === host) return true;
  const forwarded = header(headers, "x-forwarded-host").split(",")[0].trim();
  if (!forwarded || originHost !== forwarded) return false;
  return isLoopback(remoteAddress) || isInternalHost(host);
}
function fetchSiteAllowed(headers) {
  const site = header(headers, "sec-fetch-site");
  if (!site) return true;
  return site === "same-origin" || site === "none";
}
function jsonContentType(headers) {
  return header(headers, "content-type").split(";")[0].trim().toLowerCase() === "application/json";
}
function blockedPath(url) {
  const path = url.split("?")[0];
  return path === "/data/handover.json" || path.startsWith("/data/") || path.endsWith("/handover.json") || path === "/ollama" || path.startsWith("/ollama/") || path.startsWith("/api/ollama/") || path === "/api/tags";
}
function securityHeaders(secure) {
  const headers = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-frame-options": "DENY"
  };
  if (secure) headers["strict-transport-security"] = "max-age=31536000";
  return headers;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("too-large"));
        req.destroy();
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
var MAX_BODY;
var init_guard = __esm({
  "server/guard.ts"() {
    "use strict";
    MAX_BODY = 16384;
  }
});

// server/session.ts
function sessionCookie(token, secure) {
  return `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DAY}${secure ? "; Secure" : ""}`;
}
function clearSessionCookie(secure) {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
}
function cookieValue(header2, name = COOKIE) {
  const part = header2.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  if (!part) return "";
  try {
    return decodeURIComponent(part.slice(name.length + 1));
  } catch {
    return "";
  }
}
var COOKIE, DAY;
var init_session = __esm({
  "server/session.ts"() {
    "use strict";
    COOKIE = "faris_session";
    DAY = 60 * 60 * 12;
  }
});

// server/plugin.ts
var plugin_exports = {};
__export(plugin_exports, {
  handleWeb: () => handleWeb,
  handoverApi: () => handoverApi
});
function secureRequest(req) {
  const proto = header(req.headers, "x-forwarded-proto").split(",")[0].trim();
  const origin = header(req.headers, "origin");
  return proto === "https" || origin.startsWith("https://");
}
function send(res, status, body, secure, cookie) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "private, no-store");
  for (const [key, value] of Object.entries(securityHeaders(secure))) res.setHeader(key, value);
  if (cookie) res.setHeader("set-cookie", cookie);
  res.end(JSON.stringify(body));
}
function handoverApi() {
  const api = createApi();
  const attach = (middlewares) => {
    middlewares.use((req, res, next) => {
      void handle(req, res, next);
    });
  };
  async function handle(req, res, next) {
    const url = req.url ?? "";
    const secure = secureRequest(req);
    if (blockedPath(url)) {
      res.statusCode = 404;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      for (const [key, value] of Object.entries(securityHeaders(secure))) res.setHeader(key, value);
      res.end("\u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      return;
    }
    if (!url.startsWith("/api/")) return next();
    try {
      if (req.method === "OPTIONS" || !fetchSiteAllowed(req.headers)) {
        send(res, 403, { error: "\u0627\u0644\u0637\u0644\u0628 \u0645\u0646 \u0645\u0648\u0642\u0639 \u062B\u0627\u0646\u064A." }, secure);
        return;
      }
      const remote = req.socket.remoteAddress ?? "";
      let body;
      if (req.method === "POST") {
        if (!jsonContentType(req.headers) || !originAllowed(req.headers, remote)) {
          send(res, 403, { error: "\u0627\u0644\u0637\u0644\u0628 \u0645\u0646 \u0645\u0648\u0642\u0639 \u062B\u0627\u0646\u064A." }, secure);
          return;
        }
        const raw = await readBody(req);
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          send(res, 400, { error: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0641\u0647\u0648\u0645." }, secure);
          return;
        }
      } else if (req.method === "GET") {
        const origin = req.headers.origin;
        if (origin && !originAllowed(req.headers, remote)) {
          send(res, 403, { error: "\u0627\u0644\u0637\u0644\u0628 \u0645\u0646 \u0645\u0648\u0642\u0639 \u062B\u0627\u0646\u064A." }, secure);
          return;
        }
      } else {
        send(res, 405, { error: "\u0627\u0644\u0637\u0631\u064A\u0642\u0629 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645\u0629." }, secure);
        return;
      }
      const identity = await getIdentity(req);
      const pathname = url.split("?")[0];
      const sessionId = cookieValue(header(req.headers, "cookie"));
      if (req.method === "POST" && pathname === "/api/code") {
        const result2 = await api.requestCode(body, remote);
        send(res, result2.status, result2.body, secure);
        return;
      }
      const viewer = identity.verified && identity.kind === "person" && identity.emailVerified && identity.email && identity.sub ? { sub: identity.sub, email: identity.email, name: identity.name, emailVerified: true } : null;
      if (!viewer) {
        if (req.method === "POST" && pathname === "/api/login") {
          const result2 = await api.loginOpen(body);
          const sessionId2 = "sessionId" in result2 ? result2.sessionId : "";
          send(res, result2.status, result2.body, secure, sessionId2 ? sessionCookie(sessionId2, secure) : void 0);
          return;
        }
        if (req.method === "POST" && pathname === "/api/logout") {
          await api.logoutOpen(sessionId);
          send(res, 200, { ok: true }, secure, clearSessionCookie(secure));
          return;
        }
        const open = await api.openSession(sessionId);
        if (!open) {
          if (req.method === "GET" && pathname === "/api/me") {
            send(res, 200, api.openAccount(), secure);
            return;
          }
          send(res, 401, { error: "\u0633\u062C\u0644 \u0627\u0644\u062F\u062E\u0648\u0644." }, secure);
          return;
        }
        const opened = await api.dispatch(req.method ?? "GET", url, body, open);
        send(res, opened.status, opened.body, secure);
        return;
      }
      if (req.method === "POST" && pathname === "/api/login") {
        const result2 = await api.login(viewer, body);
        const signedIn = "sessionId" in result2 ? result2.sessionId : "";
        send(res, result2.status, result2.body, secure, signedIn ? sessionCookie(signedIn, secure) : void 0);
        return;
      }
      if (req.method === "POST" && pathname === "/api/logout") {
        await api.logout(viewer, sessionId);
        send(res, 200, { ok: true }, secure, clearSessionCookie(secure));
        return;
      }
      const staff = await api.sessionActor(viewer, sessionId);
      if (!staff) {
        if (req.method === "GET" && pathname === "/api/me") {
          send(res, 200, await api.account(viewer), secure);
          return;
        }
        send(res, 401, { error: "\u0633\u062C\u0644 \u0627\u0644\u062F\u062E\u0648\u0644." }, secure);
        return;
      }
      const result = await api.dispatch(req.method ?? "GET", url, body, staff);
      send(res, result.status, result.body, secure);
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === "too-large";
      if (!res.headersSent) send(res, tooLarge ? 413 : 500, { error: tooLarge ? "\u0627\u0644\u0637\u0644\u0628 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0644\u0627\u0632\u0645." : "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u0646\u0641\u064A\u0630." }, secure);
    }
  }
  return {
    name: "faris-handover",
    handle,
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    }
  };
}
async function handleWeb(request) {
  try {
    return await respond(request);
  } catch {
    return new Response(JSON.stringify({ error: "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u0646\u0641\u064A\u0630." }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
    });
  }
}
async function respond(request) {
  const plugin = handoverApi();
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body = request.method === "POST" ? Buffer.from(await request.arrayBuffer()) : Buffer.alloc(0);
  const req = import_node_stream.Readable.from([body]);
  req.method = request.method;
  req.url = `${url.pathname}${url.search}`;
  req.headers = headers;
  req.socket = { remoteAddress: "" };
  let status = 200;
  let payload = "";
  const responseHeaders = new Headers();
  let handed = false;
  const state = { statusCode: 200, headersSent: false };
  const res = {
    get statusCode() {
      return state.statusCode;
    },
    set statusCode(value) {
      state.statusCode = value;
    },
    get headersSent() {
      return state.headersSent;
    },
    setHeader(name, value) {
      responseHeaders.set(name, value);
    },
    end(chunk) {
      state.headersSent = true;
      status = state.statusCode;
      payload = chunk ?? "";
    }
  };
  await plugin.handle(req, res, () => {
    handed = true;
  });
  if (handed) return new Response("\u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", { status: 404 });
  return new Response(payload, { status, headers: responseHeaders });
}
var import_node_stream;
var init_plugin = __esm({
  "server/plugin.ts"() {
    "use strict";
    import_node_stream = require("node:stream");
    init_identity();
    init_api();
    init_guard();
    init_session();
  }
});

// server/entries/path.ts
var path_exports = {};
__export(path_exports, {
  GET: () => GET,
  POST: () => POST,
  runtime: () => runtime
});
module.exports = __toCommonJS(path_exports);

// server/call.ts
async function callWeb(request) {
  try {
    const { handleWeb: handleWeb2 } = await Promise.resolve().then(() => (init_plugin(), plugin_exports));
    return await handleWeb2(request);
  } catch {
    return new Response(JSON.stringify({ error: "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u0646\u0641\u064A\u0630." }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
    });
  }
}

// server/entries/path.ts
var runtime = "nodejs";
function GET(request) {
  return callWeb(request);
}
function POST(request) {
  return callWeb(request);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GET,
  POST,
  runtime
});
