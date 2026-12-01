export type CompanyFile = { name: string; body: string };

const stops = new Set([
  "في",
  "من",
  "على",
  "الى",
  "إلى",
  "هذا",
  "هذه",
  "وش",
  "ايش",
  "ما",
  "هي",
  "ماهي",
  "كم",
  "هل",
  "كيف",
  "وين",
  "متى",
  "ليش",
  "عن",
  "او",
  "أو",
  "ثم",
  "بعد",
  "قبل",
  "مع",
  "اللي",
  "التي",
  "الذي",
]);

function fold(value: string) {
  return value
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(value: string) {
  return fold(value)
    .split(" ")
    .map((word) => word.replace(/^(ال|و)/, ""))
    .filter((word) => word.length >= 3 && !stops.has(word));
}

export function policyQuestion(text: string) {
  const folded = fold(text);
  if (/^(السلام|سلام|هلا|اهلا|مرحبا|صباح الخير|مساء الخير|كيف الحال|كيفك|شلونك|شكرا)/.test(folded)) return false;
  if (/[?؟]/.test(text)) return true;
  if (/(سياسه|صلاح|دوام|ساعات العمل|ملفات الشركه|من يدخل|من يقدر)/.test(folded)) return true;
  return /^(وش|ايش|ما هي|ماهي|كم |هل |كيف |وين |متى |ليش )/.test(folded);
}

export function answerFromFiles(question: string, files: CompanyFile[]) {
  const wanted = tokens(question);
  if (wanted.length === 0) return null;
  let best: { name: string; body: string; score: number } | null = null;
  for (const file of files) {
    const have = new Set(tokens(`${file.name} ${file.body}`));
    const score = wanted.filter((word) => have.has(word)).length;
    if (!best || score > best.score) best = { name: file.name, body: file.body.slice(0, 500), score };
  }
  if (!best || best.score < 2) return null;
  return { name: best.name, body: best.body };
}
