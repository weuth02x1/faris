import { companyDomain } from "./directory";

export type Intent =
  | "vacation"
  | "resignation"
  | "transfer"
  | "clearance"
  | "contract_end"
  | "identity"
  | "other";

export type Person = {
  id: string;
  name: string;
  department: string;
};

export type Field =
  | "intent"
  | "start"
  | "end"
  | "tasks"
  | "leftover"
  | "recipientId"
  | "recipientEmail"
  | "identityFor"
  | "identityReason";

export type Draft = {
  intent: Intent | null;
  start: string | null;
  end: string | null;
  tasks: string | null;
  leftover: string | null;
  recipientId: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
  identityFor: string | null;
  identityReason: string | null;
};

export type Turn = {
  draft: Draft;
  say: string;
  ready: boolean;
  choices: Person[];
};

const intentWords: [Intent, string[]][] = [
  ["vacation", ["اجازه", "vacation"]],
  ["resignation", ["استقاله"]],
  ["transfer", ["نقل"]],
  ["clearance", ["اخلاء", "اخلد", "اخلا طرف"]],
  ["contract_end", ["انتهاء العقد", "نهايه العقد"]],
  ["identity", ["هويه"]],
];

export function emptyDraft(): Draft {
  return {
    intent: null,
    start: null,
    end: null,
    tasks: null,
    leftover: null,
    recipientId: null,
    recipientName: null,
    recipientEmail: null,
    identityFor: null,
    identityReason: null,
  };
}

export function personLabel(person: Person) {
  return `${person.name} · ${person.department}`;
}

export function intentLabel(intent: Intent) {
  switch (intent) {
    case "vacation":
      return "إجازة";
    case "resignation":
      return "استقالة";
    case "transfer":
      return "نقل";
    case "clearance":
      return "إخلاء طرف";
    case "contract_end":
      return "انتهاء العقد";
    case "identity":
      return "هوية";
    case "other":
      return "طلب آخر";
  }
}

function fold(value: string) {
  const eastern = "٠١٢٣٤٥٦٧٨٩";
  let out = "";
  for (const ch of value) {
    const at = eastern.indexOf(ch);
    out += at >= 0 ? String(at) : ch;
  }
  return out
    .trim()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

function clean(value: string) {
  return value.replace(/^[\s،,:\-]+|[\s،,\.]+$/g, "").trim();
}

const chatFillers = new Set([
  "و",
  "يا",
  "في",
  "من",
  "على",
  "الى",
  "الي",
  "انت",
  "هو",
  "هي",
  "وش",
  "ايش",
  "كيف",
  "ليش",
  "ما",
  "مو",
  "هل",
  "بس",
  "يعني",
  "حق",
  "عن",
  "عنك",
  "هذا",
  "هذه",
  "اللي",
  "لو",
  "سمحت",
  "بعد",
  "مع",
  "او",
  "ثم",
  "كان",
  "الحمد",
  "لله",
  "تمام",
  "اليوم",
]);

function leftover(folded: string) {
  return folded.split(" ").filter((word) => {
    const bare = word.replace(/^(ال|و)/, "");
    return word.length > 0 && !chatFillers.has(word) && !chatFillers.has(bare);
  });
}

export function cover(text: string) {
  const original = text.trim();
  let folded = fold(original);
  if (!folded || folded.length > 160 || looksLikeRequest(original) || findIntent(original)) return null;
  const bits: string[] = [];
  const intro = folded.match(/(?:^|\s)(?:و\s*)?(?:انا|اني|اسمي)\s+([\p{L}]{2,20})/u);
  if (intro && !["مين", "وش", "ايش", "مو", "ابي", "ابغى", "بخير"].includes(intro[1])) {
    bits.push(`أهلاً ${intro[1]}`);
    folded = folded.replace(intro[0], " ");
  }
  if (/(اسمك|من انت|مين انت)/.test(folded)) {
    bits.push("أنا فارس، مساعد موظفي مجموعة الفارس");
    folded = folded.replace(/اسمك|من انت|مين انت/g, " ");
  }
  if (/(وظيفتك|شغلك|تقدر تسوي|تسوي)/.test(folded)) {
    bits.push("أجهز الطلبات وأجاوب على أسئلة الشركة وعلى الأسئلة العامة");
    folded = folded.replace(/وظيفتك|شغلك|تقدر تسوي|تسوي/g, " ");
  }
  if (/(كيف الحال|كيف حالك|كيفك|شلونك|شخبارك)/.test(folded)) {
    const nick = original.match(/يا\s+([\p{L}]{2,12})/u);
    bits.push(nick ? `بخير يا ${nick[1]}، الحمد لله` : "بخير، الحمد لله");
    folded = folded.replace(/كيف الحال|كيف حالك|كيفك|شلونك|شخبارك/g, " ");
    if (nick) folded = folded.replace(fold(`يا ${nick[1]}`), " ");
  }
  if (/(^|\s)بخير(\s|$)/.test(folded) && !bits.some((bit) => bit.includes("بخير") || bit.includes("يديمها"))) {
    bits.push("الله يديمها");
    folded = folded.replace(/بخير/g, " ");
  }
  if (/(ما تفهم|ما فهمت|تفهمني)/.test(folded)) {
    bits.push("أقرأ الجملة كاملة، مو أول كلمة");
    folded = folded.replace(/ما تفهم|ما فهمت|تفهمني/g, " ");
  }
  if (leftover(folded).length > 0 || bits.length === 0) return null;
  if (bits.length === 1 && bits[0].startsWith("أهلاً")) return `${bits[0]}. أنا فارس.`;
  return `${bits.join(". ")}.`;
}

export function unsure(text: string) {
  const words = fold(text).split(" ").filter(Boolean);
  if (words.length === 1 && words[0].length <= 12) return `ما مرت علي كلمة «${text.trim()}». اكتبيها بمعنى أوضح.`;
  return "ما قدرت أرد على هالجملة الحين. أعديها بصيغة ثانية.";
}

export function asksWorld(text: string) {
  const folded = ` ${fold(text)} `;
  if (/(انت|عنك|اسمك|وظيف|شغل|تفهم|تسوي|تقدر|اسمي| انا |عمرك|لونك|رايك|بينك|تقول|احبك|نكت|احسب|ترجم|رتب|شعر|وصفه|وصفة|لو كنت|معني|سماء|زرق|هههه)/.test(folded)) return false;
  return /(مين|وش|ايش|وين|متى|كم |ليش|هل )/.test(folded);
}

export function isSmallTalk(text: string) {
  return socialReply(text) !== null;
}

export function socialReply(text: string) {
  const folded = fold(text);
  if (folded.length < 2 || folded.length > 60) return null;
  if (looksLikeRequest(text) || findIntent(text)) return null;
  if (/(دوام|راتب|سياسه|ملف|اجاز)/.test(folded)) return null;
  if (/^[?؟!\s]+$/.test(text.trim()) || /^(هه+|خخ+)/.test(folded)) return "ما وصلتني سؤال. اكتبي اللي في بالك.";
  if (/(لحول|لا حول|لاحول)/.test(folded)) return "لا حول ولا قوة إلا بالله. قولي وش صار.";
  if (/نكت/.test(folded)) return "واحد تأخر على الدوام، قالوا له ليش؟ قال: الطريق كان زحمة أسئلة، وقفت أرد عليها.";
  if (/(ترد+|تكرر)/.test(folded)) return "آسف، كنت أكرر كلامك. قولي وش تبين وأرد عليك.";
  if (folded.length <= 24 && /(غبي|ما تفهم|غلط)/.test(folded)) return "تمام. اكتبي السؤال وأبحث عنه.";
  if (/سلام/.test(folded)) return "وعليكم السلام ورحمة الله وبركاته.";
  if (/^(الو+|الوه|هلو+)(\s|$)/.test(folded)) return "هلا، تفضل.";
  if (/^(شفيك|وش فيك|وشبك|وش بك)/.test(folded)) return "بخير، الحمد لله. قولي وش تبين.";
  const named = folded.match(/^(?:و\s*)?(?:انا|اني|اسمي)\s+([\p{L}]{2,20})$/u);
  if (named && !["مين", "وش", "ايش", "مو", "ابي", "ابغى"].includes(named[1])) return `أهلاً ${named[1]}. أنا فارس.`;
  if (/(كيف الحال|كيفك|كيف حالك|شلونك|شخبارك|وش اخبار|اخبار|علومك)/.test(folded)) {
    const nick = text.match(/يا\s+([\p{L}]{2,12})/u);
    return nick ? `بخير يا ${nick[1]}، الحمد لله. كيفك؟` : "بخير، الحمد لله. كيفك؟";
  }
  if (/صباح/.test(folded)) return "صباح النور.";
  if (/مساء/.test(folded)) return "مساء النور.";
  if (/(شكر|تسلم|يعطيك العافيه|الله يعافيك)/.test(folded)) return "العفو، حياك الله.";
  if (/^(هلا|اهلا|اهلين|مرحبا|يا هلا|هاي|hello|hi)\b/.test(folded) || /هلا والله/.test(folded)) return "هلا والله.";
  if (/^(تمام|الحمد ?لله|بخير)$/.test(folded)) return "الله يديمها.";
  return null;
}

function officeRequest(text: string) {
  return /(طلب|طابع|جهاز|قسم|مكتب|صيان|سلف|خطاب|شهاد|اثاث|حبر|مفتاح|مستودع)/.test(fold(text));
}

export function isWork(text: string) {
  return findIntent(text) !== null || officeRequest(text);
}

function looksLikeRequest(text: string) {
  const folded = ` ${fold(text)} `;
  return /( ابي | ابغى | ابغي | اريد | احتاج | طلب | اطلب )/.test(folded);
}

function findIntent(text: string): Intent | null {
  const folded = fold(text);
  for (const [intent, words] of intentWords) {
    if (words.some((word) => folded.includes(word))) return intent;
  }
  return null;
}

function grabEmail(text: string) {
  const domain = companyDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp(`[a-z0-9._-]+@${domain}`, "i"));
  return match ? match[0].toLowerCase().replace(/\.+$/, "") : null;
}

function findPerson(text: string, people: Person[]): string | null {
  const folded = fold(text);
  for (const person of people) {
    if (person.name && folded.includes(fold(person.name))) return person.id;
  }
  return null;
}

function grabRange(text: string) {
  const match = text.match(/من\s+(.+?)\s+(?:إلى|الى)\s+([^،,\n]+)/);
  if (!match) return {};
  return { start: clean(match[1]), end: clean(match[2]) };
}

const months = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

function riyadhDay(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return new Date(Date.UTC(pick("year"), pick("month") - 1, pick("day")));
}

function shiftDay(day: Date, amount: number) {
  const next = new Date(day);
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
}

function formatDay(day: Date) {
  return `${day.getUTCDate()} ${months[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

function readDay(value: string) {
  const match = value.match(/^(\d+)\s+(\S+)\s+(\d{4})$/);
  if (!match) return null;
  const month = months.findIndex((name) => fold(name) === fold(match[2]));
  if (month < 0) return null;
  return new Date(Date.UTC(Number(match[3]), month, Number(match[1])));
}

function pickedDay(folded: string) {
  const marked = folded.match(/(?:ل|يوم)\s*(\d{1,2})(?!\d)/);
  const raw = marked?.[1] ?? folded.match(/(?<!\d)(\d{1,2})(?!\d)/)?.[1];
  if (!raw) return null;
  const day = Number(raw);
  return day >= 1 && day <= 31 ? day : null;
}

export function reviseDates(text: string, startText: string | null, endText: string | null) {
  const folded = fold(text).replace(/[\u064B-\u0652]/g, "");
  const aboutEnd = /خلي|خلها|غيرها|غيره|رجوع|رجع/.test(folded);
  const aboutStart = /بدايه|من يوم/.test(folded);
  if (!aboutEnd && !aboutStart) return {};
  const day = pickedDay(folded);
  const length = durationDays(folded);
  if (!day && length !== null && aboutEnd) {
    const startDate = readDay(startText ?? "");
    if (!startDate) return {};
    return { end: formatDay(shiftDay(startDate, length)) };
  }
  if (!day) return {};
  const monthName = months.find((name) => folded.includes(fold(name)));
  const monthIndex = monthName ? months.indexOf(monthName) : null;
  const rest = folded
    .replace(/خليها|خلها|خلي|غيرها|غيره|رجعيها|رجعها|الرجوع|رجوع|رجع|لين|لحد|الى|الي|يوم|تاريخ|بدايه|من/g, " ")
    .replace(/\d+/g, " ")
    .replace(new RegExp(months.map((name) => fold(name)).join("|"), "g"), " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (rest.length > 6) return {};
  const anchor = readDay(endText ?? "") ?? readDay(startText ?? "");
  if (!anchor && monthIndex === null) return {};
  const month = monthIndex ?? anchor!.getUTCMonth();
  const year = anchor?.getUTCFullYear() ?? new Date().getUTCFullYear();
  if (aboutStart && !aboutEnd) return { start: formatDay(new Date(Date.UTC(year, month, day))) };
  const startDate = readDay(startText ?? "");
  let end = new Date(Date.UTC(year, month, day));
  if (startDate && end < startDate) end = new Date(Date.UTC(year, month + 1, day));
  return { end: formatDay(end) };
}

function durationDays(text: string) {
  const folded = fold(text).replace(/[\u064B-\u0652]/g, "");
  if (/اسبوعين/.test(folded)) return 14;
  if (/شهرين/.test(folded)) return 60;
  if (/يومين/.test(folded)) return 2;
  const counted = folded.match(/(\d+)\s*(اسابيع|اسبوع|ايام|يوم|اشهر|شهر)/);
  if (counted) {
    const count = Number(counted[1]);
    if (counted[2].startsWith("اسبوع") || counted[2] === "اسابيع") return count * 7;
    if (counted[2].startsWith("شهر") || counted[2] === "اشهر") return count * 30;
    return count;
  }
  if (/اسبوع/.test(folded)) return 7;
  if (/شهر/.test(folded)) return 30;
  const words: [RegExp, number][] = [
    [/ثلاث/, 3],
    [/اربع/, 4],
    [/خمس/, 5],
    [/ست/, 6],
    [/سبع/, 7],
    [/ثمان/, 8],
    [/عشر/, 10],
  ];
  if (/يوم|ايام/.test(folded)) {
    const hit = words.find(([pattern]) => pattern.test(folded));
    if (hit) return hit[1];
  }
  return null;
}

export function spokenDates(text: string, now = new Date(), startText?: string | null) {
  const folded = fold(text).replace(/[\u064B-\u0652]/g, "");
  let startShift: number | null = null;
  if (/بعد بكره/.test(folded)) startShift = 2;
  else if (/بكره|غدا|الغد/.test(folded)) startShift = 1;
  else if (/(^| )اليوم( |$)/.test(folded)) startShift = 0;
  const start = startShift === null ? readDay(startText ?? "") : shiftDay(riyadhDay(now), startShift);
  const length = durationDays(folded);
  const mentionsReturn = /(يرجع|ارجع|رجوع|لمده)/.test(folded);
  const end = start && length !== null && (mentionsReturn || startShift !== null || Boolean(startText)) ? shiftDay(start, length) : null;
  return {
    start: startShift === null || !start ? undefined : formatDay(start),
    end: end ? formatDay(end) : undefined,
  };
}

function grabTasks(text: string, people: Person[]) {
  const match = text.match(/(?:أسلم|اسلم|اسلّم|المهمة|المهام)\s+(.+)/);
  if (!match) return null;
  let piece = match[1].split(/و?\s*باقي|الباقي/)[0];
  for (const person of people) {
    const name = person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    piece = piece.replace(new RegExp(`\\s+ل${name}[\\s،,.]*`, "g"), " ");
  }
  const value = clean(piece);
  return value.length >= 2 ? value : null;
}

function grabLeftover(text: string) {
  const match = text.match(/(?:الباقي|باقي|المتبقي|المتبقى)\s+(.+)/);
  if (!match) return null;
  const value = clean(match[1]);
  return value.length >= 2 ? value : null;
}

function needed(intent: Intent): Field[] {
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

export function missing(draft: Draft): Field | null {
  if (!draft.intent) return "intent";
  for (const field of needed(draft.intent)) {
    if (field === "recipientId") {
      if (draft.recipientId || draft.recipientEmail) continue;
      if (draft.recipientName) return "recipientEmail";
      return "recipientId";
    }
    if (!draft[field]) return field;
  }
  return null;
}

function question(draft: Draft, field: Field) {
  const intent = draft.intent;
  switch (field) {
    case "intent":
      return "وش تبي؟ إجازة، استقالة، نقل، إخلاء طرف، انتهاء عقد، أو هوية.";
    case "start":
      return intent === "vacation"
        ? "من متى الإجازة، ومتى الرجوع؟"
        : "متى آخر يوم عمل؟";
    case "end":
      return intent === "transfer"
        ? "النقل إلى أي قسم أو فرع؟"
        : "ومتى تاريخ الرجوع؟";
    case "tasks":
      return intent === "other"
        ? "اشرح الطلب بجملة."
        : "وش المهام اللي بتسلمها؟";
    case "leftover":
      return "وش الباقي على هالمهمة؟";
    case "recipientId":
      return "لمين يروح الطلب؟ الاسم ومعه القسم.";
    case "recipientEmail":
      return draft.recipientName
        ? `حطي إيميل ${draft.recipientName}. أرسل لها إن فيه مهام انسندت لها وأسألها إذا توافق.`
        : "حطي إيميلها. أرسل لها إن فيه مهام انسندت لها وأسألها إذا توافق.";
    case "identityFor":
      return "الهوية لمين؟";
    case "identityReason":
      return "وش سبب طلب الهوية؟";
  }
}

function summary(draft: Draft, people: Person[]) {
  const who = people.find((person) => person.id === draft.recipientId);
  if (!who && draft.recipientEmail) {
    const name = draft.recipientName || draft.recipientEmail;
    return `مسودة ${intentLabel(draft.intent!)} جاهزة. أرسل إلى ${name} على ${draft.recipientEmail} إن المهام انسندت لها، وأسألها إذا توافق. راجعها تحت ثم اضغط الإرسال.`;
  }
  const receiver = who ? personLabel(who) : "";
  return `مسودة ${intentLabel(draft.intent!)} جاهزة${receiver ? `، وتوصل إلى ${receiver}` : ""}. راجعها تحت. ما انرسل شيء، والربط بنظام التسليم يكون لاحقاً.`;
}

export function turn(draft: Draft, text: string, people: Person[] = []): Turn {
  const saying = text.trim();
  const next: Draft = { ...draft };
  if (!saying) {
    const field = missing(next);
    return {
      draft: next,
      say: field ? question(next, field) : summary(next, people),
      ready: field === null,
      choices: field === "recipientId" ? people : [],
    };
  }

  const asked = missing(next);
  const intent = findIntent(saying);
  if (intent && (next.intent === null || asked === "intent")) next.intent = intent;

  const range = grabRange(saying);
  const hadStart = Boolean(next.start);
  const hadEnd = Boolean(next.end);
  const loose = spokenDates(saying, new Date(), next.start);
  const start = range.start ?? loose.start;
  const end = range.end ?? loose.end;
  if (start && !next.start) next.start = start;
  if (end && !next.end) next.end = end;
  const revised = reviseDates(saying, next.start, next.end);
  if (revised.start) next.start = revised.start;
  if (revised.end) next.end = revised.end;
  if (revised.start || revised.end) {
    if (next.tasks && reviseDates(next.tasks, next.start, next.end).end) next.tasks = null;
    if (next.leftover && reviseDates(next.leftover, next.start, next.end).end) next.leftover = null;
  }
  const heard =
    revised.start || revised.end || (!hadStart && loose.start) || (!hadEnd && loose.end)
      ? next.start && next.end
        ? `تمام، من ${next.start} إلى ${next.end}. `
        : next.start
          ? `تمام، البداية ${next.start}. `
          : ""
      : "";

  const tasks = grabTasks(saying, people);
  if (tasks && !next.tasks) next.tasks = tasks;
  const leftover = grabLeftover(saying);
  if (leftover && !next.leftover) next.leftover = leftover;
  const because = saying.match(/(?:لأن|لان|بسبب)\s+(.+)/);
  if (because && !next.identityReason) next.identityReason = clean(because[1]);

  const person = findPerson(saying, people);
  if (person && next.intent === "identity" && !next.identityFor) {
    next.identityFor = people.find((item) => item.id === person)!.name;
  } else if (person && !next.recipientId) {
    next.recipientId = person;
  }
  if ((asked === "recipientId" || asked === "recipientEmail") && !next.recipientId) {
    const email = grabEmail(saying);
    const name = clean(saying.replace(email ?? "", " ")).replace(/\s+/g, " ").trim();
    if (email) next.recipientEmail = email;
    const called = name.length >= 2 && name.length <= 40 && !/@/.test(name) && !looksLikeRequest(name) ? name : "";
    if (called && !next.recipientName) next.recipientName = called;
  }
  if (!next.intent && looksLikeRequest(saying) && officeRequest(saying) && !isSmallTalk(saying)) {
    next.intent = "other";
    next.tasks = clean(saying);
  }

  const still = missing(next);
  const onlyIntent =
    intent !== null &&
    fold(saying).replace(/ابي|ابغى|طلب|ال|من فضلك/g, "").trim().length <=
      (intent === "contract_end" ? 14 : 8);
  if (
    still &&
    still === asked &&
    asked !== "intent" &&
    asked !== "recipientId" &&
    asked !== "recipientEmail" &&
    !onlyIntent &&
    !revised.start &&
    !revised.end &&
    saying.length >= 2
  ) {
    if (asked === "start" && range.start) {
      /* already stored */
    } else {
      next[asked] = clean(saying);
    }
  }

  const field = missing(next);
  const outside = field === "recipientEmail" && /@/.test(saying) && !grabEmail(saying);
  return {
    draft: next,
    say: outside
      ? "الإيميل لازم يكون من الفارس. حطيه وأرسل لها المهام وأسألها إذا توافق."
      : `${heard}${field ? question(next, field) : summary(next, people)}`,
    ready: field === null,
    choices: field === "recipientId" ? people : [],
  };
}

export const opening =
  "اكتب طلبك بكلامك. مثال: أبي إجازة من 1 يونيو إلى 15 يونيو، وأسلم متابعة الرواتب، وباقي تقرير الأسبوع.";
