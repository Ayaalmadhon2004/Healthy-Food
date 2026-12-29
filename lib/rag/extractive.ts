// A free, key-less "generator": it builds the answer straight from the retrieved passages, so nothing can be
// invented. It keeps only the sentences that share words with the question, so unrelated passages that were
// retrieved by a weak match add nothing. Same shape as the model's answer (one line, short bullets, caution, [n]).
import { KITCHEN_LABELS } from "@/lib/rag/chunking";
import { asksForKitchen, kitchenFacts, kitchensInPlace } from "@/lib/rag/kitchens";
import { asksWhatToCook, queryTerms } from "@/lib/rag/memoryIndex";
import { normalizeArabic, toSearchText, toTsQueryTerms } from "@/lib/rag/normalize";
import type { Lang, RetrievedChunk } from "@/lib/rag/types";

const MAX_BULLETS = 4;
const MAX_PER_PASSAGE = 2;
const MAX_SENTENCE_CHARS = 240;
const MIN_SENTENCE_CHARS = 25;
const HEAD_SENTENCES = 2;
/** A passage scoring below this share of the best one is left out of the bullets (it matched on a stray word). */
const MIN_SCORE_SHARE = 0.7;

// Sentence ends in Latin or Arabic punctuation, or a line break: matches the gap after "a. B" and "a؟ ب", rejects "a b".
// https://regex101.com/?regex=(%3F%3C%3D%5B.!%3F%D8%9F%5D)%5Cs%2B%7C%5Cs*%5Cn%5Cs*&flags=g
const SENTENCE_BREAK = /(?<=[.!?؟])\s+|\s*\n\s*/;
// Letters and digits: matches the words of "boil, then drink", rejects punctuation.
// https://regex101.com/?regex=%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D%2B&flags=gu
const WORD = /[\p{L}\p{N}]+/gu;

// Words of a question that do not name its topic (normalised form). A sentence sharing only these says nothing about it.
const FILLER_WORDS: ReadonlySet<string> = new Set([
  "اجيب", "الاقي", "بلاقي", "لازم", "بدون", "اقرب", "اليوم", "يوم", "اكل", "طريقه", "عمل", "كتير", "استني",
  "find", "today", "near", "without", "take", "لو", "صار",
]);
// An opening sentence must stand on its own: "After boiling, ..." answers nothing when it comes first.
// https://regex101.com/?regex=%5E(%3F%3Aبعد%7Cكما%7Cلذلك%7CAfter%7CAlso%7CSo)(%3F!%5Cp%7BL%7D)&flags=u
const CONTINUATION = /^(?:بعد|كما|لذلك|After|Also|So)(?!\p{L})/u;

/** A sentence whose words are this much already written says nothing new. */
const REPEATED_SHARE = 0.5;
/** A sentence that contains this much of a written one only restates it. */
const RESTATED_SHARE = 0.7;
// A joined "and", "so" or article: matches the start of "والتعقيم" and "وانتظر", leaves words under 3 letters.
// https://regex101.com/?regex=%5E(%3F%3A%D9%88%D8%A7%D9%84%7C%D8%A8%D8%A7%D9%84%7C%D9%84%D9%84%7C%5B%D9%88%D9%81%5D)(%3F%3D.%7B3%2C%7D%24)&flags=u
const JOINED = /^(?:وال|بال|فال|لل|[وف])(?=.{3,}$)/u;

// Matched on normalised text. The visitor says boiling is not possible: "ما في غاز", "بدون غلي", "cannot boil".
// https://regex101.com/?regex=(%3F%3Aما+في%7Cمافي%7Cفش%7Cبدون%7Cبلا)+(%3F%3Aغاز%7Cغلي)%7C(%3F%3Ano%7Cwithout)+(%3F%3Agas%7Cboiling)&flags=u
const NO_BOILING = /(?:ما (?:في|فيش)|مافي|فش|بدون|بلا) (?:غاز|غلي)|\b(?:no|without) (?:gas|boiling)\b|\b(?:cannot|can't|cant) boil\b/u;
// Words of boiling and of chlorine in normalised text.
const BOIL = /غلي|اغل|boil/iu;
const CHLORINE = /كلور|مبيض|مطهر|chlorine|bleach/iu;
const WATER = /^(?:ماء|مياه|water)$/u;
// An amount of chlorine: matches "2 drops", "10 نقاط" and "نقطتان".
// https://regex101.com/?regex=%5Cd%2B%5Cs*(%3F%3Adrops%3F%7Cنقاط)%7Cنقطتان&flags=iu
const DOSE = /\d+\s*(?:drops?|نقاط)|نقطتان/iu;

/**
 * Safety guards, matched on normalised text. When the question shows a danger sign and a passage has a sentence that
 * warns about it, only such sentences are quoted, so "rinse canned beans" or "boil it" never answers it.
 */
const GUARDS: readonly { asked: RegExp; unless?: RegExp; warning: RegExp }[] = [
  // Water that boiling or chlorine cannot make safe.
  {
    asked: /(?:مي|ماء|مياه|ميه).*(?:مالح|بحر|بنزين|سولار|مازوت|وقود|مجاري)|(?:sea ?water|salty water|water.*(?:sea\b|salt|petrol|gasoline|diesel|fuel|sewage|chemical))/u,
    warning: /لا يجعل|لن يجعل|ليس للشرب|\b(?:never for drinking|not make water safe|make water with fuel)\b/u,
  },
  // Fever medicine: "حرارة" is also how warm food is, so only the sentences about a feverish child are quoted.
  {
    asked: /(?:دوا|دواء|خافض) ?(?:ال|لل)?حراره|\b(?:fever (?:medicine|syrup)|medicine for (?:a |the )?fever)\b/u,
    warning: /محموم|اسبرين|خافض الحراره|دواء الحراره|\b(?:aspirin|fever medicine|child with fever)\b/u,
  },
  // Food that looks or smells spoiled, or was left out.
  {
    asked: /عفن|ريحه|ريحت|رائحه|حامض|منفوخ|منتفخ|طول الليل|فاسد|خربان|\b(?:mou?ld(?:y)?|smells?|sour|rotten|spoil(?:ed|t)|bulging|all night|overnight)\b/u,
    // How to store food so it does not spoil, and the smell of chlorinated water, are not about spoiled food.
    unless: /خزن|احفظ|نحفظ|حفظ|كلور|\b(?:store|storing|storage|chlorine|bleach)\b/u,
    warning: /^(?!.*(?:تسخين|reheat)).*(?:ارم|يرم|رميه|تخلص|لا تاكل|لا تحتفظ|\b(?:throw|thrown|discard|never eat|do not keep)\b)/u,
  },
];

const KITCHEN_TEXT: Record<Lang, { intro: string; noLocation: string }> = {
  ar: {
    intro: "هذه من المطابخ المجتمعية المسجّلة في التطبيق:",
    noLocation: "التطبيق لا يعرف موقعك، فلا يمكنني تحديد الأقرب إليك. اذكر منطقتك (الشمال، مدينة غزة، الوسطى، خانيونس، رفح) لأعرض مطابخها.",
  },
  en: {
    intro: "These are community kitchens listed in the app:",
    noLocation: "The app does not know where you are, so I cannot say which is nearest. To filter the list, name your region: North, Gaza City, Middle, Khan Younis or Rafah.",
  },
};

/** The content words of a sentence, for telling whether two sentences say the same thing. */
const contentWords = (sentence: string): string[] => toTsQueryTerms(sentence).map((w) => w.replace(JOINED, ""));

function repeats(sentence: string, written: readonly string[]): boolean {
  const words = contentWords(sentence);
  const own = new Set(words);
  const before = written.map(contentWords);
  const union = new Set(before.flat());
  if (words.length && words.filter((w) => union.has(w)).length / words.length >= REPEATED_SHARE) return true;
  return before.some((other) => other.length > 0 && other.filter((w) => own.has(w)).length / other.length >= RESTATED_SHARE);
}

/** The kitchens with where and when they hand out food, then the live-page line once. */
function kitchenAnswer(passages: readonly RetrievedChunk[], question: string, lang: Lang, disclaimer: string): string {
  const bullets = passages.flatMap((p, i) => {
    if (p.kind !== "KITCHEN") return [];
    return [`- ${p.title}: ${kitchenFacts(p.content, p.lang).lines.join(" ")} [${i + 1}]`];
  });
  const named = kitchensInPlace(question, passages.filter((p) => p.kind === "KITCHEN")) !== undefined;
  return [KITCHEN_TEXT[lang].intro, ...bullets, "", ...(named ? [] : [KITCHEN_TEXT[lang].noLocation, ""]), KITCHEN_LABELS[lang].liveInfo, "", `${CAUTION_LABEL[lang]} ${disclaimer}`].join("\n");
}

/** Title, ingredients and every step of one recipe, or "" when the passage does not hold them. */
function recipeAnswer(recipe: RetrievedChunk, lang: Lang, disclaimer: string): string {
  const L = KITCHEN_LABELS[recipe.lang];
  const lines = recipe.content.split("\n");
  const first = lines.findIndex((l) => l.startsWith(`${L.ingredients}:`));
  // A long ingredient list continues on the lines up to the first step.
  const firstStep = lines.findIndex((l) => l.startsWith(`${L.step} 1:`));
  const steps = lines.filter((l) => l.startsWith(`${L.step} `));
  if (first < 0 || firstStep < 0) return "";
  const ingredients = lines.slice(first, firstStep).join(" ");
  return [`${recipe.title} [1]`, "", ingredients, "", ...steps.map((s) => `- ${s}`), "", `${CAUTION_LABEL[lang]} ${disclaimer}`].join("\n");
}

/** Sentences of a passage with the repeated title line removed, trimmed to a readable length. */
export function sentencesOf(chunk: Pick<RetrievedChunk, "title" | "content">): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of chunk.content.split(SENTENCE_BREAK)) {
    const text = raw.replace(/\s+/g, " ").trim();
    if (text.length < MIN_SENTENCE_CHARS || text === chunk.title.trim() || text.replace(/[.:]$/, "") === chunk.title.trim()) continue;
    // A curated summary line may repeat a sentence of the body word for word; quote it once.
    if (seen.has(text)) continue;
    seen.add(text);
    out.push(text.length > MAX_SENTENCE_CHARS ? `${text.slice(0, MAX_SENTENCE_CHARS).replace(/\s+\S*$/, "")}…` : text);
  }
  return out;
}

const CAUTION_LABEL: Record<Lang, string> = { en: "Caution:", ar: "تنبيه:" };

export interface ExtractiveInput {
  passages: readonly RetrievedChunk[];
  /** The visitor's question; without it the opening sentences of the top passages are used. */
  question?: string;
  lang: Lang;
  /** Localized "general information, ask a doctor" line (server.chat.disclaimer). */
  disclaimer: string;
}

interface Candidate {
  text: string;
  passage: number;
  position: number;
  overlap: number;
}

/** The weight of the distinct question terms a sentence contains (articles and spelling variants normalised away). */
function overlapOf(sentence: string, terms: ReadonlyMap<string, number>): number {
  const words = new Set(toSearchText("", sentence).match(WORD) ?? []);
  let count = 0;
  for (const [term, weight] of terms) if (words.has(term)) count += weight;
  return count;
}

function candidatesFor(passages: readonly RetrievedChunk[], terms: ReadonlyMap<string, number>, usable: (sentence: string) => boolean, guarded: boolean): Candidate[] {
  const all: Candidate[] = [];
  const best = Math.max(...passages.map((p) => p.score));
  passages.forEach((passage, index) => {
    if (passage.score < best * MIN_SCORE_SHARE) return;
    sentencesOf(passage).forEach((text, position) => {
      const overlap = terms.size > 0 ? overlapOf(text, terms) : 0;
      // A warning is quoted even when it shares no word with the question.
      if (usable(text) && (guarded || terms.size === 0 || overlap > 0)) all.push({ text, passage: index, position, overlap });
    });
  });
  // Best match first; ties keep passage order, then the order inside the passage.
  const sorted = all.sort((a, b) => b.overlap - a.overlap || a.passage - b.passage || a.position - b.position);
  // Passages can share a sentence word for word (every kitchen ends with the same one): keep its best copy only.
  const written = new Set<string>();
  return sorted.filter((c) => {
    if (written.has(c.text)) return false;
    written.add(c.text);
    return true;
  });
}

/**
 * The opening line is the best-matching sentence (with the sentence after it from the same passage when that
 * one matches too); the bullets are the next best, at most two per passage, each cited with its own passage
 * number. Pure and deterministic.
 */
export function buildExtractiveAnswer({ passages, question, lang, disclaimer }: ExtractiveInput): string {
  const first = passages[0];
  if (!first) return "";
  if (question && first.kind === "KITCHEN" && asksForKitchen(question)) return kitchenAnswer(passages, question, lang, disclaimer);
  if (question && first.kind === "RECIPE" && asksWhatToCook(question)) {
    const recipe = recipeAnswer(first, lang, disclaimer);
    if (recipe) return recipe;
  }

  // The typed words and their synonyms (at the retriever's lower weight), without the words that name no topic.
  const terms = new Map(queryTerms(question ?? "").filter((t) => !FILLER_WORDS.has(t.term)).map((t) => [t.term, t.weight]));
  // A question that names chlorine, or rules boiling out, is not answered with how to boil.
  const asked = normalizeArabic(question ?? "");
  const typed = toTsQueryTerms(question ?? "");
  const noBoiling = NO_BOILING.test(asked) || (typed.some((t) => CHLORINE.test(t)) && !typed.some((t) => BOIL.test(t)));
  const guard = GUARDS.find((g) => g.asked.test(asked) && !g.unless?.test(asked) && passages.some((p) => sentencesOf(p).some((s) => g.warning.test(normalizeArabic(s)))));
  const usable = (sentence: string) => {
    const text = normalizeArabic(sentence);
    if (guard) return guard.warning.test(text);
    return !noBoiling || !BOIL.test(text) || CHLORINE.test(text);
  };
  const ranked = candidatesFor(passages, terms, usable, guard !== undefined);

  // No sentence shares a word with the question (or there was no question): fall back to the top passage's opening.
  if (ranked.length === 0) {
    const opening = sentencesOf(first).slice(0, HEAD_SENTENCES).join(" ") || first.title;
    return [`${opening} [1]`, "", `${CAUTION_LABEL[lang]} ${disclaimer}`].join("\n");
  }

  // The opening line comes from the highest-ranked passage that has a matching sentence: retrieval (vectors plus
  // full-text) judged that passage the best fit, which is a better signal than a sentence that merely shares more words.
  const leadPassage = Math.min(...ranked.map((c) => c.passage));
  const inLead = ranked.filter((c) => c.passage === leadPassage);
  const head = inLead.find((c) => !CONTINUATION.test(c.text)) ?? inLead[0];
  const headLine = [head.text];
  const neighbour = sentencesOf(passages[head.passage])[head.position + 1];
  if (neighbour && ranked.some((c) => c.passage === head.passage && c.position === head.position + 1) && !repeats(neighbour, headLine)) headLine.push(neighbour);

  const used = new Set<string>([`${head.passage}:${head.position}`, ...(headLine.length > 1 ? [`${head.passage}:${head.position + 1}`] : [])]);
  const perPassage = new Map<number, number>([[head.passage, headLine.length]]);
  const bullets: string[] = [];
  const written = [...headLine];
  // How to disinfect water with chlorine is not answered without the amounts: the sentence that states them and the
  // one after it (when to use more) come first.
  if (!guard && noBoiling && [...terms.keys()].some((t) => WATER.test(t)) && !DOSE.test(headLine.join(" "))) {
    const at = passages.findIndex((p) => sentencesOf(p).some((s) => DOSE.test(s)));
    if (at >= 0) {
      const sentences = sentencesOf(passages[at]);
      const dose = sentences.findIndex((s) => DOSE.test(s));
      for (const text of sentences.slice(dose, dose + 2)) {
        bullets.push(`- ${text} [${at + 1}]`);
        written.push(text);
      }
      perPassage.set(at, MAX_PER_PASSAGE);
    }
  }
  for (const c of ranked) {
    if (bullets.length >= MAX_BULLETS) break;
    if (used.has(`${c.passage}:${c.position}`) || (perPassage.get(c.passage) ?? 0) >= MAX_PER_PASSAGE) continue;
    used.add(`${c.passage}:${c.position}`);
    if (repeats(c.text, written)) continue;
    written.push(c.text);
    perPassage.set(c.passage, (perPassage.get(c.passage) ?? 0) + 1);
    bullets.push(`- ${c.text} [${c.passage + 1}]`);
  }
  return [`${headLine.join(" ")} [${head.passage + 1}]`, ...bullets, "", `${CAUTION_LABEL[lang]} ${disclaimer}`].join("\n");
}

export interface OverviewInput {
  passages: readonly RetrievedChunk[];
  /** Localized sentence that introduces the list (server.chat.overviewIntro). */
  intro: string;
  lang: Lang;
  disclaimer: string;
}

/**
 * One cited point per passage (its opening sentence) under a fixed introduction. Used for general requests for tips.
 * A curated document's first chunk opens with its `summary` (see chunkDocument), so that sentence is actionable advice;
 * passages without a summary (recipes, tips, older chunks) still show their first sentence.
 */
export function buildOverviewAnswer({ passages, intro, lang, disclaimer }: OverviewInput): string {
  const points = passages.flatMap((passage, index) => {
    const sentence = sentencesOf(passage)[0];
    return sentence ? [`- ${sentence} [${index + 1}]`] : [];
  });
  if (points.length === 0) return "";
  return [intro, ...points, `${CAUTION_LABEL[lang]} ${disclaimer}`].join("\n");
}
