export type SearchHit = { title: string; url: string; snippet: string };

const stops = new Set([
  "في",
  "من",
  "على",
  "الى",
  "الي",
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
  "او",
  "ثم",
  "بعد",
  "قبل",
  "مع",
  "اللي",
  "التي",
  "الذي",
  "مين",
  "انت",
  "انتي",
]);

function fold(value: string) {
  return value
    .replace(/[\u064B-\u0652\u0670\u0640\u200c\u200d\u200e\u200f]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(value: string) {
  return fold(value)
    .split(" ")
    .map((word) => word.replace(/^(ال|و)/, ""))
    .filter((word) => word.length >= 3 && !stops.has(word));
}

function clean(value: string) {
  return value
    .replace(/[\u064B-\u0652\u0670\u0640\u200c\u200d\u200e\u200f]/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

export function searchQuery(message: string) {
  const folded = fold(message);
  const aboutCompany = /(اسسها|شركاتنا|رئيسها|موقعكم|عندنا|المجموعه|الشركه)/.test(folded);
  if (aboutCompany && !/الفارس|alfaris/i.test(message)) return `${message} مجموعة الفارس`;
  const chatter = new Set(["روعه", "حلو", "تمام", "تعرف", "تعرفين", "مين", "من", "هو", "هي", "وش", "ايش", "كيف", "متى", "وين", "هل", "ليش", "كم", "يا", "قلي", "قولي", "تبي", "ابغى", "ابي", "اللي", "هذا", "هذه"]);
  const kept = message
    .trim()
    .split(/\s+/)
    .filter((word) => {
      const bare = fold(word);
      return bare.length >= 2 && !chatter.has(bare);
    });
  return kept.join(" ").slice(0, 180);
}

export function cleanNote(text: string) {
  return text
    .replace(/\(تلفظ[^)]*\)/g, " ")
    .replace(/\/[^\s/]{1,48}\//g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const attributes = new Set(["مؤسس", "مؤسسه", "عاصمه", "عاصمتها", "رئيس", "سكان", "سعر", "عدد", "تاريخ", "اسس", "اسسها"].map(fold));
const ordinals = new Set(["اولى", "اول", "ثانيه", "ثالثه", "رابعه"].map(fold));

function topic(question: string) {
  const wanted = words(question).filter((word) => word.length >= 4);
  const ordinal = wanted.find((word) => ordinals.has(word));
  const subject = [...wanted].reverse().find((word) => !attributes.has(word) && !ordinals.has(word)) ?? wanted[wanted.length - 1] ?? "";
  return { wanted, subject, ordinal };
}

export function focusSnippet(question: string, extract: string) {
  const { wanted } = topic(question);
  const key = wanted.find((word) => attributes.has(word)) ?? wanted[0];
  const stems = key ? [key.slice(0, 4)] : [];
  if (key && (key.startsWith("مؤس") || key.startsWith("اسس"))) stems.push("اسس", "امام");
  const clauses = extract
    .split(/[.\n]/)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length >= 8);
  const hit = stems.length ? clauses.find((clause) => stems.some((stem) => fold(clause).includes(stem))) : undefined;
  const text = cleanNote(hit || extract);
  if (text.length <= 280) return text;
  const cut = text.slice(0, 280);
  const end = Math.max(cut.lastIndexOf("،"), cut.lastIndexOf("."), cut.lastIndexOf(" "));
  return (end > 80 ? cut.slice(0, end) : cut).trim();
}

export function pickTitle(question: string, titles: string[]) {
  const { wanted, subject, ordinal } = topic(question);
  if (!subject) return titles[0] ?? "";
  const keys = wanted.filter((word) => !attributes.has(word) && !ordinals.has(word));
  const folded = titles.map((title) => ({ title, hay: fold(title), score: keys.filter((word) => fold(title).includes(word)).length }));
  const withBoth = ordinal ? folded.filter((item) => item.hay.includes(subject) && item.hay.includes(ordinal)) : [];
  const pool = withBoth.length ? withBoth : folded.filter((item) => item.hay.includes(subject));
  return pool.sort((a, b) => b.score - a.score || a.title.length - b.title.length)[0]?.title ?? "";
}

export function spokenNote(notes: string) {
  const text = cleanNote(notes).split("\n").map((line) => line.trim()).find((line) => line.length > 20) ?? "";
  if (!text) return "";
  const sentence = text.split(/(?<=[.!?؟])\s+/).slice(0, 2).join(" ").trim();
  if (sentence.length < 20) return "";
  if (/https?:|www\.|itunes|instagram|facebook/i.test(sentence)) return "";
  const latin = sentence.match(/[A-Za-z]{3,}/g)?.length ?? 0;
  if (latin >= 3) return "";
  return sentence.length > 360 ? `${sentence.slice(0, 340).trim()}.` : sentence;
}

export function usesNote(question: string, reply: string, notes: string) {
  if (!notes.trim()) return true;
  const asked = new Set(words(question));
  const extra = words(notes).filter((word) => !asked.has(word) && word.length >= 4);
  if (!extra.length) return true;
  const said = new Set(words(reply));
  return extra.some((word) => said.has(word));
}

export function relevantHits(question: string, hits: SearchHit[]) {
  const { subject } = topic(question);
  if (!subject) return hits.slice(0, 4);
  return hits.filter((hit) => fold(`${hit.title} ${hit.snippet}`).includes(subject)).slice(0, 4);
}

export function parseGoogle(html: string) {
  if (!html || html.includes("enablejs") && !html.includes("/url?q=")) return [];
  const hits: SearchHit[] = [];
  const pattern = /<a href="\/url\?q=([^"&]+)[^"]*"[\s\S]*?<div class="BNeawe[^"]*">([^<]*)<\/div>[\s\S]*?<div class="BNeawe s3v9rd[^"]*">([\s\S]*?)<\/div>/g;
  for (const match of html.matchAll(pattern)) {
    const url = decodeURIComponent(match[1]);
    const title = clean(match[2]);
    const snippet = clean(match[3]);
    if (!title || !snippet || !/^https?:\/\//.test(url)) continue;
    hits.push({ title, url, snippet });
    if (hits.length === 5) break;
  }
  return hits;
}

export function parseRss(xml: string) {
  const hits: SearchHit[] = [];
  for (const item of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = item[1];
    const title = clean(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const snippet = clean(block.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? "");
    const url = clean(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "");
    if (!title || !snippet || !/^https?:\/\//.test(url)) continue;
    hits.push({ title, url, snippet });
    if (hits.length === 8) break;
  }
  return hits;
}

async function fetchText(url: string, headers: Record<string, string>) {
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(7000),
    headers,
  });
  if (!response.ok) return "";
  return response.text();
}

const browser = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "accept-language": "ar,en;q=0.8",
};

const wikiAgent = {
  "user-agent": "Faris/1.0 (https://faris-zeta.vercel.app)",
  accept: "application/json",
};

export async function webSearch(question: string) {
  const query = searchQuery(question);
  if (!query || process.env.VITEST) return [];
  try {
    const google = await fetchText(`https://www.google.com/search?q=${encodeURIComponent(query)}&hl=ar&gl=sa&num=5&gbv=1`, browser);
    const fromGoogle = relevantHits(query, parseGoogle(google));
    if (fromGoogle.length) return fromGoogle;
  } catch {
    /* Google often returns a script wall. The web results below still answer. */
  }
  try {
    const rss = await fetchText(`https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`, browser);
    const fromBing = relevantHits(query, parseRss(rss));
    if (fromBing.length) return fromBing;
  } catch {
    /* The feed is often empty for Arabic. Wikipedia still answers. */
  }
  try {
    return await wiki(query);
  } catch {
    return [];
  }
}

async function wiki(query: string) {
  const found = await fetchText(
    `https://ar.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=5&format=json&utf8=1&origin=*`,
    wikiAgent,
  );
  if (!found.startsWith("{")) return [];
  const pages = (JSON.parse(found) as { query?: { search?: { title?: string }[] } }).query?.search ?? [];
  const title = pickTitle(query, pages.map((page) => page.title ?? "").filter(Boolean));
  if (!title) return [];
  const detail = await fetchText(
    `https://ar.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exchars=1400&redirects=1&titles=${encodeURIComponent(title)}&format=json&utf8=1&origin=*`,
    wikiAgent,
  );
  if (!detail.startsWith("{")) return [];
  const record = JSON.parse(detail) as { query?: { pages?: Record<string, { extract?: string }> } };
  const extract = clean(Object.values(record.query?.pages ?? {})[0]?.extract ?? "");
  if (extract.length < 40) return [];
  return [{ title, url: `https://ar.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`, snippet: focusSnippet(query, extract) }];
}
