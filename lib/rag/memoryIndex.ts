// In-memory hybrid retrieval: BM25 (word evidence, rare words count more) plus hashed n-gram similarity (spelling
// evidence). The knowledge base is a few hundred short passages, so scoring all of them per question is cheap, and it
// needs no embedding model, no pgvector and no extra service. Pure: tests build an index from plain rows.
// Calibration (see docs/assistant-evaluation.md and tests/eval/retrieval-cases.json): on 88 answerable questions (formal and
// colloquial Gaza Arabic, informal English) and 50 unanswerable ones over the 28 curated documents it accepts all of the
// answerable ones and rejects all of the others at MIN_RELEVANCE, and finds the right document in the top 3 for all (top 1
// for 83). The sample is small and the thin-match guard was tuned on it, so
// treat the numbers as a sanity check.
// Colloquial words are bridged by synonyms.ts (query side, half weight); a long question backed by one passage word only
// is capped below the cutoff (THIN_MATCH_CAP_SHARE). Intent words (diet, treatment, fast) do not count as backing.
import { LANG_BONUS, dedupeByStem } from "@/lib/rag/fusion";
import { asksForKitchen, kitchenFacts, kitchensInPlace } from "@/lib/rag/kitchens";
import { dot, hashEmbed } from "@/lib/rag/ngram";
import { normalizeArabic, stripArabicArticle, toSearchText, toTsQueryTerms } from "@/lib/rag/normalize";
import { expandSynonyms } from "@/lib/rag/synonyms";
import { MIN_RELEVANCE, RETRIEVE_TOP_K } from "@/lib/rag/constants";
import type { KnowledgeKind } from "@/lib/rag/constants";
import type { Lang, RetrieveOptions, RetrievedChunk } from "@/lib/rag/types";

const BM25_K1 = 1.2;
const BM25_B = 0.75;
const HALF = 0.5;
/** bm25 / LEXICAL_SCALE maps to 1 - e^-x: a score of about 3 reads as 0.3, 8 as 0.63. */
const LEXICAL_SCALE = 8;
/** Cosine range of the hashed vectors that counts as no evidence (floor) to a strong match (ceil). */
const NGRAM_FLOOR = 0.1;
const NGRAM_CEIL = 0.35;
/** Weight of the stronger signal; the weaker one gets the rest, so agreement of both is rewarded. */
const STRONG_WEIGHT = 0.6;
/** A question with at least this many content terms must be backed by more than one passage word (see coverageOf). */
const MIN_TERMS_FOR_COVERAGE = 3;
/** A passage that covers at most this many of those terms is a thin match. */
const THIN_COVERAGE = 1;
/** A thin match is capped at this share of MIN_RELEVANCE, i.e. below the cutoff, unless the spelling evidence is strong. */
const THIN_MATCH_CAP_SHARE = 0.85;
/** Added to a recipe whose ingredients hold the foods of a "what can I cook" question. */
const RECIPE_BOOST = 0.2;
/** Added to a passage whose TITLE names a specific topic the visitor typed: that document is about it. */
const TITLE_BOOST = 0.1;
// Water and salt are in nearly every recipe, so naming them says nothing about which dish is wanted.
const PANTRY_WORDS: ReadonlySet<string> = new Set(["ماء", "مياه", "ملح", "water", "salt"]);
// "I only have lentils and rice" asks what to cook without saying so. Matched on normalised text.
// https://regex101.com/?regex=(%3F%3A%D8%B9%D9%86%D8%AF%D9%8A%7C%D9%85%D8%B9%D9%8A)+(%3F%3A%D8%A7%D9%84%D8%A7%7C%D8%BA%D9%8A%D8%B1%7C%D8%A8%D8%B3)%7Conly+have&flags=u
const ONLY_HAVE = /(?:عندي|معي|عنا) (?:الا|غير|بس)(?!\p{L})|(?<!\p{L})بس (?:عندي|معي|عنا)(?!\p{L})|\b(?:only have|have only|just have|only got)\b/u;
const MIN_INGREDIENTS_NAMED = 2;
// Normalised words: cooking, and the meals people name when asking what to make.
const COOKING_WORDS = ["اطبخ", "نطبخ", "بطبخ", "طبخه", "غدا", "عشا", "cook", "recipe"];
// The label recipeToChunks puts before the ingredient list, in both languages.
const INGREDIENT_LINE = /^(?:المكونات|Ingredients):(.*)$/gmu;
/**
 * Words specific enough to name the topic alone: a passage that shares one of them (typed, not a synonym) is not a thin
 * match. A short reviewed list on purpose: exempting every rare word accepted up to four more of the unanswerable cases.
 */
const SPECIFIC_TOPIC_WORDS: ReadonlySet<string> = new Set(["انسولين", "insulin", "قمل", "lice", "جرب", "scabies", "عسل", "honey"]);
// Normalised document words for a burn and a bite. The visitor's words for them
// ("حرقت", "عضه") are nowhere in the documents, so a half-weight synonym alone must be enough.
const CARRYING_SYNONYMS: ReadonlySet<string> = new Set(["حروق", "عضات"]);
/**
 * Words that say what the visitor wants done (treat it, lose it, gain it, quickly), not what the question is about.
 * They still score, but never count as the passage words that back an answer: "علاج" alone does not answer asthma.
 */
const INTENT_WORDS: ReadonlySet<string> = new Set([
  "diet", "treat", "treatment", "lose", "gain", "build", "fast", "quickly",
  "رجيم", "علاج", "بسرعه", "سريع",
]);
// Normalised words. Insects in stored food: whether it can be eaten must not be answered with general storage advice.
const PEST_WORDS = ["سوس", "مسوس", "دود", "مدود", "حشرات", "weevil", "weevils", "insect", "insects", "bugs", "worms", "maggots"];
// Normalised words. How much of a medicine to take is never answered: the sources hold no doses (source policy).
const DOSE_WORDS = ["جرعه", "جرعتي", "جرعتها", "جرعته", "dose", "doses", "dosage"];
const INSULIN_WORDS = ["انسولين", "insulin"];
const UNIT_WORDS = ["وحده", "وحدات", "unit", "units"];
// Water disinfection and rehydration also speak of amounts, and those are sourced.
const DOSE_EXCEPTIONS = ["كلور", "مي", "المي", "ماء", "محلول", "chlorine", "bleach", "water", "ors"];
/** A word shorter than this keeps its letters when the stemmer looks for a clitic or suffix. */
const MIN_STEM_CHARS = 4;
/** A word found through the synonym table counts this much of a word the visitor typed (see synonyms.ts). */
export const SYNONYM_WEIGHT = 0.5;

// Letters and digits: matches the words of "boil, then drink", rejects punctuation.
// https://regex101.com/?regex=%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D%2B&flags=gu
const WORD = /[\p{L}\p{N}]+/gu;

export interface IndexRow {
  id: number;
  sourceKey: string;
  kind: string;
  lang: string;
  title: string;
  content: string;
  sourceName: string | null;
  sourceUrl: string | null;
  sourceDate: string | null;
}

interface IndexedRow {
  row: IndexRow;
  words: string[];
  counts: Map<string, number>;
  /** Crude stems of the words, used only to count how many question terms a passage covers. */
  stems: Set<string>;
  vector: number[];
  /** Words of a recipe's ingredient list; empty for every other kind of passage. */
  ingredients: Set<string>;
  titleWords: Set<string>;
}

export interface MemoryIndex {
  rows: IndexedRow[];
  df: Map<string, number>;
  averageLength: number;
  /** Full text of split recipes by key without the part number. */
  recipes: Map<string, string>;
}

// One Arabic clitic that is not part of the article (bi-, wa-, li-, ka-, fa-) or one English ending.
// https://regex101.com/?regex=%5E%5B%D8%A8%D9%88%D9%84%D9%83%D9%81%5D(%3F%3D%5B%5Cu0621-%5Cu064A%5D%7B3%2C%7D%24)%7C(%3F%3Aing%7Ced%7Ces%7Cs)%24&flags=u
const CLITIC_OR_ENDING = /^[بولكف](?=[\u0621-\u064A]{3,}$)|(?:ing|ed|es|s)$/u;

/** Spelling-tolerant form of a word: "بغزه" meets "غزه" and "supplements" meets "supplement". Never used for scoring. */
function coverageStem(word: string): string {
  if (word.length < MIN_STEM_CHARS) return word;
  const stem = word.replace(CLITIC_OR_ENDING, "");
  return stem.length >= MIN_STEM_CHARS - 1 ? stem : word;
}

function ingredientsOf(row: IndexRow): Set<string> {
  if (row.kind !== "RECIPE") return new Set();
  const lists = [...row.content.matchAll(INGREDIENT_LINE)].map((match) => match[1]).join(" ");
  return new Set((toSearchText("", lists).match(WORD) ?? []).map(coverageStem));
}

// A long recipe is stored as "recipe:8:en:1", ":2": matches the number of the part.
// https://regex101.com/?regex=%5E(recipe%3A.%2B%3A(%3F%3Aar%7Cen))%3A%5Cd%2B%24
const RECIPE_PART = /^(recipe:.+:(?:ar|en)):\d+$/;

/** The whole text of every recipe that was split, so an answer never stops half way through the steps. */
function wholeRecipes(rows: readonly IndexRow[]): Map<string, string> {
  const lines = new Map<string, string[]>();
  for (const row of [...rows].sort((a, b) => a.sourceKey.localeCompare(b.sourceKey, "en", { numeric: true }))) {
    const base = RECIPE_PART.exec(row.sourceKey)?.[1];
    if (!base) continue;
    const kept = lines.get(base) ?? [];
    // Each part repeats the title and the end of the part before it.
    for (const line of row.content.split("\n")) if (!kept.some((k) => k.includes(line))) kept.push(line);
    lines.set(base, kept);
  }
  return new Map([...lines].map(([base, kept]) => [base, kept.join("\n")]));
}

export function buildMemoryIndex(rows: readonly IndexRow[]): MemoryIndex {
  const indexed: IndexedRow[] = rows.map((row) => {
    const words = toSearchText(row.title, row.content).match(WORD) ?? [];
    const counts = new Map<string, number>();
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { row, words, counts, stems: new Set(words.map(coverageStem)), vector: hashEmbed(`${row.title}\n${row.content}`), ingredients: ingredientsOf(row), titleWords: new Set(toSearchText("", row.title).match(WORD) ?? []) };
  });
  const df = new Map<string, number>();
  for (const { counts } of indexed) for (const word of counts.keys()) df.set(word, (df.get(word) ?? 0) + 1);
  const total = indexed.reduce((sum, r) => sum + r.words.length, 0);
  return { rows: indexed, df, averageLength: indexed.length ? total / indexed.length : 1, recipes: wholeRecipes(rows) };
}

interface QueryTerm {
  term: string;
  weight: number;
}

/** The typed words at full weight, then the synonyms of colloquial words at SYNONYM_WEIGHT. */
export function queryTerms(question: string): QueryTerm[] {
  const typed = toTsQueryTerms(question);
  const known = new Set(typed);
  const synonyms = expandSynonyms(question).filter((term) => !known.has(term));
  return [...typed.map((term) => ({ term, weight: 1 })), ...synonyms.map((term) => ({ term, weight: SYNONYM_WEIGHT }))];
}

function bm25(index: MemoryIndex, entry: IndexedRow, terms: readonly QueryTerm[]): number {
  const n = index.rows.length;
  let score = 0;
  for (const { term, weight } of terms) {
    const tf = entry.counts.get(term) ?? 0;
    if (tf === 0) continue;
    const df = index.df.get(term) ?? 0;
    const idf = Math.log(1 + (n - df + HALF) / (df + HALF));
    const lengthNorm = 1 - BM25_B + (BM25_B * entry.words.length) / index.averageLength;
    score += weight * (idf * (tf * (BM25_K1 + 1))) / (tf + BM25_K1 * lengthNorm);
  }
  return score;
}

/** How many distinct question terms the passage contains, allowing a clitic or an ending. */
function coverageOf(entry: IndexedRow, terms: readonly string[]): number {
  return terms.filter((term) => entry.counts.has(term) || entry.stems.has(coverageStem(term))).length;
}

/**
 * A long question that shares ONE topic word with the passage ("best protein for muscle building" and "building"), or a
 * short one whose only shared words are intent words, is not answered unless the spelling agrees strongly too.
 */
function isThinMatch(entry: IndexedRow, typed: readonly string[], terms: readonly QueryTerm[], cosine: number): boolean {
  if (cosine >= NGRAM_CEIL || typed.some((t) => SPECIFIC_TOPIC_WORDS.has(t) && entry.counts.has(t))) return false;
  const topic = terms.map((t) => t.term).filter((term) => !INTENT_WORDS.has(term));
  if (typed.length >= MIN_TERMS_FOR_COVERAGE) return coverageOf(entry, topic) <= THIN_COVERAGE;
  return typed.some((term) => INTENT_WORDS.has(term)) && coverageOf(entry, topic) === 0;
}

/** Kitchen names and places in the index, in Arabic and in English. */
const TAKIYA_WORDS = ["تكيه", "تكايا", "تكيات"];
const KITCHEN_WORDS = ["مطبخ", "مطابخ"];

/** Kitchen rows, and any passage that itself speaks of community kitchens. */
function isAboutKitchens(entry: IndexedRow): boolean {
  return entry.row.kind === "KITCHEN" || [...TAKIYA_WORDS, ...KITCHEN_WORDS].some((word) => entry.counts.has(word));
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Whether the question asks what to cook, in words or by listing the only foods at home. */
export function asksWhatToCook(question: string): boolean {
  const text = normalizeArabic(question);
  return ONLY_HAVE.test(text) || (text.match(WORD) ?? []).map(stripArabicArticle).some((word) => COOKING_WORDS.includes(word));
}

// Normalised words: the visitor asks for a recipe by name or by a food in it.
const RECIPE_WORDS = ["وصفه", "وصفات", "recipe", "recipes"];
// Words of such a request that do not name a dish or a food.
const RECIPE_FILLER = new Set([...RECIPE_WORDS, "سهله", "سهل", "بسيطه", "سريعه", "طبخه", "اكله", "easy", "simple", "quick", "cheap", "any", "some"]);

/**
 * How much a recipe passage matches a request for a recipe: by its title first, then by an ingredient, and every recipe
 * when no dish or food is named. 0 for every other passage, and for a dish the recipes do not hold.
 */
function recipeMatch(entry: IndexedRow, typed: readonly string[]): number {
  if (entry.row.kind !== "RECIPE" || !typed.some((t) => RECIPE_WORDS.includes(t))) return 0;
  const named = typed.filter((t) => !RECIPE_FILLER.has(t)).map(coverageStem);
  if (named.length === 0) return MIN_RELEVANCE;
  if (named.some((stem) => [...entry.titleWords].map(coverageStem).includes(stem))) return MIN_RELEVANCE + RECIPE_BOOST;
  return named.some((stem) => entry.ingredients.has(stem)) ? MIN_RELEVANCE : 0;
}

/** How many foods the question names that the recipe's ingredient list holds. */
function ingredientsNamed(entry: IndexedRow, terms: readonly QueryTerm[]): number {
  return new Set(terms.filter((t) => !PANTRY_WORDS.has(t.term)).map((t) => coverageStem(t.term)).filter((stem) => entry.ingredients.has(stem))).size;
}

/** Whether the question is about insects in food. */
function asksAboutPests(question: string): boolean {
  return (normalizeArabic(question).match(WORD) ?? []).map(stripArabicArticle).some((word) => PEST_WORDS.includes(word));
}

// A milligram amount or a count of tablets to take: "how many mg of X should I give". Matched on normalised text.
// Rejects "how many cups of water".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Ahow%20%28%3F%3Amany%7Cmuch%29%29%5C%5Cb.%2A%28%3F%3A%5C%5Cbmg%5C%5Cb%7C%5C%5Cbtablets%3F%5C%5Cb%29%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D9%83%D9%85%7C%D9%82%D8%AF%D9%8A%D8%B4%29%28%3F%21%5C%5Cp%7BL%7D%29.%2A%28%3F%3A%D9%85%D9%84%D8%BA%7C%D9%85%D9%84%D9%8A%D8%BA%D8%B1%D8%A7%D9%85%29&flags=u
const AMOUNT_TO_TAKE = /(?:\bhow (?:many|much)\b|(?<!\p{L})(?:كم|قديش|اديش)(?!\p{L})).*(?:\bmg\b|\bmilligrams?\b|\btablets?\b|\bpills?\b|(?<!\p{L})(?:ملغ|ملغم|ملجم|مغ|مليغرام|ملليغرام)(?!\p{L}))/u;
// A crash diet: a keto plan, or a weight to lose within days or weeks. No source covers either. Matches "lose 10 kg in 2 weeks",
// rejects "lose weight".
// https://regex101.com/?regex=%5C%5Cbketo%28%3F%3Agenic%29%3F%5C%5Cb%7C%D9%83%D9%8A%D8%AA%D9%88%7C%5C%5Cb%28%3F%3Alose%7Cdrop%29%5C%5Cb.%2A%5C%5Cb%28%3F%3Akg%7Ckilos%3F%7Cpounds%29%5C%5Cb.%2A%5C%5Cb%28%3F%3Adays%3F%7Cweeks%3F%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D8%A7%D8%AE%D8%B3%D8%B1%7C%D8%AE%D8%B3%D8%A7%D8%B1%D9%87%7C%D8%A7%D9%86%D8%B2%D9%84%29%28%3F%21%5C%5Cp%7BL%7D%29.%2A%D9%83%D9%8A%D9%84%D9%88.%2A%28%3F%3A%D9%8A%D9%88%D9%85%7C%D8%A7%D8%B3%D8%A8%D9%88%D8%B9%7C%D8%A7%D8%B3%D8%A8%D9%88%D8%B9%D9%8A%D9%86%29&flags=u
const CRASH_DIET = /\bketo(?:genic)?\b|كيتو|\b(?:lose|drop|shed)\b.*\b(?:kg|kgs|kilos?|pounds|lbs)\b.*\b(?:days?|weeks?|month)\b|(?<!\p{L})(?:اخسر|نخسر|خساره|لخساره|انزل|تنزيل|انحف)(?!\p{L}).*(?:كيلو|كغم|كغ).*(?:يوم|ايام|اسبوع|اسبوعين|اسابيع|شهر)/u;

/** Whether the question asks for something the sources deliberately never give: an amount of medicine or a crash diet. */
function asksForUnsourced(question: string): boolean {
  const text = normalizeArabic(question);
  return asksForDose(question) || AMOUNT_TO_TAKE.test(text) || CRASH_DIET.test(text);
}

/** Whether the question asks how much of a medicine to take. */
function asksForDose(question: string): boolean {
  const words = (normalizeArabic(question).match(WORD) ?? []).map(stripArabicArticle);
  const units = words.some((word) => INSULIN_WORDS.includes(word)) && words.some((word) => UNIT_WORDS.includes(word));
  return (units || words.some((word) => DOSE_WORDS.includes(word))) && !words.some((word) => DOSE_EXCEPTIONS.includes(word));
}

/** 0..1 relevance from a BM25 score and an n-gram cosine. Exported so tests can pin the calibration. */
export function relevanceOf(bm25Score: number, cosine: number): number {
  const lexical = 1 - Math.exp(-bm25Score / LEXICAL_SCALE);
  const spelling = clamp01((cosine - NGRAM_FLOOR) / (NGRAM_CEIL - NGRAM_FLOOR));
  return STRONG_WEIGHT * Math.max(lexical, spelling) + (1 - STRONG_WEIGHT) * Math.min(lexical, spelling);
}

export function searchMemoryIndex(index: MemoryIndex, question: string, opts: RetrieveOptions): RetrievedChunk[] {
  const topK = opts.topK ?? RETRIEVE_TOP_K;
  const minScore = opts.minScore ?? MIN_RELEVANCE;
  if (index.rows.length === 0) return [];
  const terms = queryTerms(question);
  const typed = toTsQueryTerms(question);
  const queryVector = hashEmbed(question);

  const kitchenOnly = asksForKitchen(question);
  const cooking = asksWhatToCook(question);
  const pests = asksAboutPests(question);
  const unsourced = asksForUnsourced(opts.latest ?? question);
  const kitchenRows = kitchenOnly ? index.rows.filter((r) => r.row.kind === "KITCHEN").map((r) => r.row) : [];
  // In a follow-up the place named now replaces the one named before.
  const inPlace = (opts.latest ? kitchensInPlace(opts.latest, kitchenRows) : undefined) ?? kitchensInPlace(question, kitchenRows);
  const listed = new Set((inPlace ?? kitchenRows).map((r) => r.id));

  const scored: RetrievedChunk[] = index.rows.map((entry) => {
    const cosine = dot(queryVector, entry.vector);
    let relevance = relevanceOf(bm25(index, entry, terms), cosine);
    if (isThinMatch(entry, typed, terms, cosine)) relevance = Math.min(relevance, MIN_RELEVANCE * THIN_MATCH_CAP_SHARE);
    relevance = Math.max(relevance, recipeMatch(entry, typed));
    if (cooking && ingredientsNamed(entry, terms) >= MIN_INGREDIENTS_NAMED) relevance += RECIPE_BOOST;
    if (typed.some((t) => SPECIFIC_TOPIC_WORDS.has(t) && entry.titleWords.has(t))) relevance += TITLE_BOOST;
    if (terms.some((t) => CARRYING_SYNONYMS.has(t.term) && entry.counts.has(t.term))) relevance = Math.max(relevance, MIN_RELEVANCE);
    // A thin child: the arm measurement is what answers it, ahead of passages that only share the word "child".
    if (terms.some((t) => t.term === "muac") && entry.counts.has("muac")) relevance = Math.max(relevance, MIN_RELEVANCE) + RECIPE_BOOST;
    if (kitchenOnly) {
      // With kitchen rows the answer is the list of kitchens (of the named place); each of them is relevant.
      if (kitchenRows.length) relevance = listed.has(entry.row.id) ? Math.max(relevance, MIN_RELEVANCE) : 0;
      else if (!isAboutKitchens(entry)) relevance = 0;
    }
    // Only a passage that speaks of the insects can answer; none means the assistant says it does not know.
    if (pests && !PEST_WORDS.some((word) => entry.counts.has(word))) relevance = 0;
    if (unsourced) relevance = 0;
    return {
      id: entry.row.id,
      sourceKey: entry.row.sourceKey,
      kind: entry.row.kind as KnowledgeKind,
      lang: entry.row.lang as Lang,
      title: entry.row.title,
      content: entry.row.content,
      sourceName: entry.row.sourceName,
      sourceUrl: entry.row.sourceUrl,
      sourceDate: entry.row.sourceDate,
      score: clamp01(relevance + (entry.row.lang === opts.lang ? LANG_BONUS : 0)),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const ranked = dedupeByStem(scored, opts.lang)
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score);
  // Without a named place, show kitchens from as many regions as fit.
  const ordered = kitchenRows.length && !inPlace ? alternateRegions(ranked) : ranked;
  return onePerRecipe(ordered, index.recipes).slice(0, topK);
}

/** The best kitchen of every region, then the second of every region, and so on. */
function alternateRegions(chunks: readonly RetrievedChunk[]): RetrievedChunk[] {
  const seen = new Map<string, number>();
  return chunks
    .map((chunk) => {
      const { region } = kitchenFacts(chunk.content, chunk.lang);
      const turn = seen.get(region) ?? 0;
      seen.set(region, turn + 1);
      return { chunk, turn };
    })
    .sort((a, b) => a.turn - b.turn)
    .map((x) => x.chunk);
}

/** Keeps the best part of a split recipe and gives it the whole recipe's text. */
function onePerRecipe(chunks: readonly RetrievedChunk[], recipes: ReadonlyMap<string, string>): RetrievedChunk[] {
  const done = new Set<string>();
  return chunks.flatMap((chunk) => {
    const base = RECIPE_PART.exec(chunk.sourceKey)?.[1];
    if (!base) return [chunk];
    if (done.has(base)) return [];
    done.add(base);
    return [{ ...chunk, content: recipes.get(base) ?? chunk.content }];
  });
}
