// Questions about where to get a cooked meal. They are answered from the kitchen rows only, filtered by the region or
// neighbourhood the question names. The app does not know where the visitor is, so nothing here ranks by distance.
import { KITCHEN_LABELS } from "@/lib/rag/chunking";
import { normalizeArabic, stripArabicArticle } from "@/lib/rag/normalize";

// Letters and digits: matches the words of "boil, then drink", rejects punctuation.
// https://regex101.com/?regex=%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D%2B&flags=gu
const WORD = /[\p{L}\p{N}]+/gu;
// A joined Arabic preposition or article: matches the start of "بالنصيرات" and "برفح", leaves words under 3 letters.
// https://regex101.com/?regex=%5E%5B%D9%88%D9%81%5D%3F(%3F%3A%D8%A8%D8%A7%D9%84%7C%D9%84%D9%84%7C%D8%A7%D9%84%7C%D8%A8%7C%D9%84)%3F(%3F%3D.%7B3%2C%7D%24)&flags=u
const PREFIX = /^[وف]?(?:بال|لل|ال|ب|ل)?(?=.{3,}$)/u;

// Normalised words.
const TAKIYA_WORDS = ["تكيه", "تكايا", "تكيات"];
const KITCHEN_WORDS = ["مطبخ", "مطابخ"];
const WHERE_WORDS = ["وين", "ووين", "فين", "اين", "اقرب", "متي", "توزع", "بتوزع", "توزيع"];
// "where is / find the nearest ... kitchen" and "community kitchen near me" ask for a place; "clean my kitchen" does not.
// https://regex101.com/?regex=%5Cb(%3F%3Awhere%7Cnearest%7Cnear%7Cfind)%5Cb&flags=i
const ENGLISH_WHERE = /\b(?:where|nearest|near|find)\b/i;
// https://regex101.com/?regex=%5Cb(%3F%3Acommunity%7Cnearest)%5Cs%2Bkitchens%3F%5Cb&flags=i
const ENGLISH_KITCHEN = /\b(?:community|nearest)\s+kitchens?\b|\bfree (?:meals?|food)\b/i;

/** Region labels as the seeded kitchen rows write them, and the ways a question names each region. */
const REGIONS: readonly { labels: readonly string[]; names: readonly string[] }[] = [
  { labels: ["الشمال", "North"], names: ["الشمال", "شمال", "north"] },
  // Bare "غزة" / "Gaza" means the whole Strip to most people, so only the city is a region.
  { labels: ["غزة", "Gaza"], names: ["مدينة غزة", "منطقة غزة", "gaza city"] },
  { labels: ["الوسطى", "Middle"], names: ["الوسطى", "middle"] },
  { labels: ["خانيونس", "Khan Younis"], names: ["خانيونس", "خان يونس", "khan younis", "khan yunis"] },
  { labels: ["رفح", "Rafah"], names: ["رفح", "rafah"] },
];

// Words of a location line that do not name the neighbourhood.
const GENERIC_PLACE_WORDS: ReadonlySet<string> = new Set(["مخيم", "وسط", "مدينه", "حي", "camp", "city", "centre", "center", "area"]);

const wordsOf = (text: string): string[] => normalizeArabic(text).match(WORD) ?? [];

/** Whether the words hold the phrase, in order, allowing a joined preposition or article on either side. */
function holds(words: readonly string[], phrase: string): boolean {
  const wanted = wordsOf(phrase);
  const same = (a: string, b: string) => a === b || a.replace(PREFIX, "") === b.replace(PREFIX, "");
  return wanted.length > 0 && words.some((_, start) => wanted.every((w, i) => words[start + i] !== undefined && same(words[start + i], w)));
}

// Free food, or having none: the kitchens are what the app has for that. Matched on normalised text.
const NO_FOOD = /(?<![\u0621-\u064A])(?:ال)?(?:اكل|طعام|وجبات) (?:ال)?(?:مجاني|مجانا|ببلاش)|(?:ما (?:عنا|عندنا|عندي|معنا|معي|في عنا)|مفيش(?: عنا| عندنا)?) (?:اي )?(?:اكل|طعام)(?![\u0621-\u064A])|ما (?:اكلت|اكلنا) (?:اشي )?من (?:[0-9]+ )?(?:يوم|يومين|ايام|امبارح|مبارح)|\b(?:i|we) (?:have|got) no food\b|\b(?:haven't|have not) eaten (?:in|for) [a-z0-9]+ days\b/u;

/** Whether the question asks where to find a community kitchen; only kitchen data can answer that. */
export function asksForKitchen(question: string): boolean {
  if (NO_FOOD.test(normalizeArabic(question))) return true;
  const words = new Set(wordsOf(question).map(stripArabicArticle).flatMap((w) => [w, w.replace(PREFIX, "")]));
  const has = (list: readonly string[]) => list.some((word) => words.has(word));
  if (has(TAKIYA_WORDS)) return has(WHERE_WORDS) || REGIONS.some((r) => r.names.some((name) => holds(wordsOf(question), name)));
  if (has(KITCHEN_WORDS)) return words.has("اقرب") || words.has("مجتمعي");
  return ENGLISH_KITCHEN.test(question) && ENGLISH_WHERE.test(question);
}

export interface KitchenFacts {
  location: string;
  region: string;
  distribution: string;
  /** The lines of the passage to quote: location (with region) and distribution time. */
  lines: string[];
}

/** Reads back the labelled lines kitchenToChunks wrote. */
export function kitchenFacts(content: string, lang: "ar" | "en"): KitchenFacts {
  const L = KITCHEN_LABELS[lang];
  const lines = content.split("\n");
  const place = lines.find((l) => l.startsWith(`${L.location}:`) || l.startsWith(`${L.region}:`)) ?? "";
  const time = lines.find((l) => l.startsWith(`${L.distribution}:`)) ?? "";
  const region = place.split(`${L.region}:`)[1]?.replace(/[).\s]+$/u, "").trim() ?? "";
  const location = place.startsWith(`${L.location}:`) ? place.slice(L.location.length + 1).split(`(${L.region}`)[0].trim() : "";
  return { location, region, distribution: time.slice(L.distribution.length + 1).trim(), lines: [place, time].filter(Boolean) };
}

/** The neighbourhood a location line names: "مخيم جباليا، شمال غزة" -> "جباليا". */
function neighbourhood(location: string): string {
  return wordsOf(location.split(/[,،]/u)[0])
    .filter((w) => !GENERIC_PLACE_WORDS.has(w))
    .join(" ");
}

/**
 * Which of the kitchens the question's place names. `undefined` when it names no place, so every kitchen stays. A
 * neighbourhood is more precise than a region and wins over it.
 */
export function kitchensInPlace<T extends { content: string; lang: string }>(question: string, kitchens: readonly T[]): T[] | undefined {
  const words = wordsOf(question);
  const named = REGIONS.filter((r) => r.names.some((name) => holds(words, name)));
  const regionNames = new Set(REGIONS.flatMap((r) => r.names.map((n) => wordsOf(n).join(" "))));
  const facts = kitchens.map((k) => ({ kitchen: k, ...kitchenFacts(k.content, k.lang === "en" ? "en" : "ar") }));

  const local = facts.filter((f) => {
    const name = neighbourhood(f.location);
    return !regionNames.has(name) && holds(words, name);
  });
  if (local.length) {
    // The same neighbourhood is written in two languages; keep both rows of a matched kitchen.
    const found = new Set(local.map((f) => f.kitchen));
    return kitchens.filter((k) => found.has(k));
  }
  if (named.length === 0) return undefined;
  const labels = new Set(named.flatMap((r) => r.labels));
  return facts.filter((f) => labels.has(f.region)).map((f) => f.kitchen);
}
