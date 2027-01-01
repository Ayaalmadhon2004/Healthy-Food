// Orchestrator: triage -> retrieve -> (decline | generate). Emits the ChatEvent protocol documented in ./types.
import { describeFailure } from "@/lib/describeFailure";
import { getServerMessages } from "@/lib/i18n";
import type { ServerMessages } from "@/lib/i18n";
import { buildSearchQuestion, previousUserQuestion } from "@/lib/rag/context";
import { MIN_RELEVANCE, RETRIEVE_TIMEOUT_MS, RETRIEVE_TOP_K } from "@/lib/rag/constants";
import {
  FAVA_WARNING,
  HELPLINE_LINE,
  SYMPTOM_LINE,
  emergencyExtra,
  findGuidance,
  guidanceCitations,
  mentionsFava,
  reportedSymptoms,
} from "@/lib/rag/guidance";
import type { Guidance } from "@/lib/rag/guidance";
import { detectLang } from "@/lib/rag/language";
import { noLog, since } from "@/lib/rag/log";
import type { LogOutcome, RequestLog } from "@/lib/rag/log";
import { normalizeArabic } from "@/lib/rag/normalize";
import { OVERVIEW_MAX_POINTS, OVERVIEW_TOPICS, isOverviewRequest } from "@/lib/rag/overview";
import { generate as defaultGenerate } from "@/lib/rag/providers";
import type { AnswerGenerator, GenerationInfo } from "@/lib/rag/generate";
import { buildPrompt, uniqueChunks } from "@/lib/rag/prompt";
import { answerRecipeQuestion, readRecipeQuestion } from "@/lib/rag/recipeQuestions";
import type { RecipeAnswer, RecipeAnswerInput, RecipeFactsRow } from "@/lib/rag/recipeQuestions";
import { emergencyKind, hasInjection, isLowSugar, joinedFollowUp, triage } from "@/lib/rag/safety";
import type { TriageResult } from "@/lib/rag/safety";
import type { ChatEvent, ChatRequest, Citation, Lang, RetrieveOptions, RetrievedChunk } from "@/lib/rag/types";

/** Fixed warnings that are followed by the named recipe's ingredient list. */
const ALLERGY_GUIDANCE: ReadonlySet<string> = new Set(["allergy", "celiac"]);

/** How many earlier user turns triage may read for a baby's age. */
const RECENT_USER_TURNS = 3;

export { describeFailure };

export type Retriever = (question: string, options: RetrieveOptions) => Promise<RetrievedChunk[]>;

export interface ChatDeps {
  retrieve?: Retriever;
  generate?: AnswerGenerator;
  /** The FoodRecipe rows, for calorie, nutrition and allergy questions. */
  recipes?: () => Promise<RecipeFactsRow[]>;
  getMessages?: (lang: Lang) => Promise<ServerMessages["chat"]>;
  /** Aborts the upstream model call when the visitor disconnects. */
  signal?: AbortSignal;
  /** "user:<id>" or "ip:<address>", for the daily model budget. */
  visitor?: string;
  /** Stage records for this request; nothing is logged without it. */
  log?: RequestLog;
}

const defaultRetrieve: Retriever = async (question, options) => (await import("@/lib/rag/retrieve")).retrieve(question, options);
const defaultRecipes = async (): Promise<RecipeFactsRow[]> => (await import("@/lib/prisma")).prisma.foodRecipe.findMany({ orderBy: { id: "asc" } });
const defaultGetMessages = async (lang: Lang): Promise<ServerMessages["chat"]> => (await getServerMessages(lang)).chat;

/** Rejects if `work` takes longer than `ms`, so a stuck database or model download cannot hang the stream. */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("retrieval timed out")), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function toCitation(chunk: RetrievedChunk): Citation {
  return {
    id: chunk.id,
    kind: chunk.kind,
    title: chunk.title,
    sourceName: chunk.sourceName,
    sourceUrl: chunk.sourceUrl,
    sourceDate: chunk.sourceDate,
  };
}

/** One Server-Sent-Events frame. */
export function encodeSseEvent(event: ChatEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

function* fixedReply(mode: "emergency" | "blood_in_stool" | "out_of_scope" | "no_context" | "greeting" | "infant_feeding", text: string): Generator<ChatEvent> {
  yield { type: "meta", mode, citations: [] };
  yield { type: "delta", text };
  yield { type: "done" };
}

/** The citation names the recipe itself; its id is the FoodRecipe id. */
function recipeCitation({ id, title }: { id: number; title: string }): Citation {
  return { id, kind: "RECIPE", title, sourceName: null, sourceUrl: null, sourceDate: null };
}

/** The fixed allergy warning and, when the question names a recipe, that recipe's whole ingredient list. */
async function* allergyReply(
  guidance: Guidance,
  input: Omit<RecipeAnswerInput, "rows">,
  recipes: () => Promise<RecipeFactsRow[]>,
  log: RequestLog,
): AsyncGenerator<ChatEvent> {
  let found: RecipeAnswer | null = null;
  const start = performance.now();
  try {
    found = answerRecipeQuestion({ ...input, rows: await withTimeout(recipes(), RETRIEVE_TIMEOUT_MS), warned: true });
    log({ stage: "recipe_lookup", ms: since(start), outcome: "ok" });
  } catch (error) {
    // The warning is a safety reply, so it is sent without the ingredients rather than not at all.
    log({ stage: "recipe_lookup", ms: since(start), outcome: "error", error: describeFailure(error) });
  }
  const listed = found?.mode === "answer" ? found : null;
  const own = listed ? listed.recipes.map(recipeCitation) : [];
  const source = guidanceCitations(guidance);
  // The recipe lines already carry [1..n], so the warning's source is numbered after them.
  const warning = `${guidance.text[input.lang]}${source.length ? ` [${own.length + 1}]` : ""}`;
  // With no recipe to list, the reply still says what is not known and which recipes may be meant.
  const text = found ? `${warning}\n\n${found.text}` : warning;
  yield { type: "meta", mode: "answer", citations: [...own, ...source] };
  yield { type: "delta", text: mentionsFava(text) ? `${text}\n\n${FAVA_WARNING[input.lang]}` : text };
  yield { type: "done" };
}

/** The verdict, and the text it was reached on: a follow-up can only be urgent together with the question before it. */
function judge(question: string, lang: Lang, history: ChatRequest["history"]): { verdict: TriageResult; subject: string; lowSugar: boolean } {
  const recent = history.filter((turn) => turn.role === "user").slice(-RECENT_USER_TURNS).map((turn) => turn.content);
  const verdict = triage(question, lang, recent);
  if (verdict !== "ok") return { verdict, subject: question, lowSugar: verdict !== "out_of_scope" && isLowSugar(question) };
  const joined = joinedFollowUp(question, recent[recent.length - 1]);
  const together = joined ? triage(joined, lang) : "ok";
  if (joined && (together === "emergency" || together === "blood_in_stool")) return { verdict: together, subject: joined, lowSugar: isLowSugar(joined) };
  if (joined && isLowSugar(joined)) return { verdict, subject: joined, lowSugar: true };
  return { verdict, subject: question, lowSugar: isLowSugar(question) };
}

/**
 * True when the fixed reply to this message is a safety one (emergency, low blood sugar, blood in stool, fixed safety
 * guidance). These cost no model call and must reach the person even after they have used up their question allowance.
 */
export function isSafetyQuestion({ question, history, lang }: ChatRequest): boolean {
  const { verdict, lowSugar } = judge(question, detectLang(question, lang), history);
  return verdict === "emergency" || verdict === "blood_in_stool" || (verdict !== "out_of_scope" && (lowSugar || findGuidance(question)?.safety === true));
}

export async function* runChat(req: ChatRequest, deps: ChatDeps = {}): AsyncGenerator<ChatEvent> {
  const { question, history } = req;
  const lang = detectLang(question, req.lang);
  const { retrieve = defaultRetrieve, generate = defaultGenerate, getMessages = defaultGetMessages, recipes = defaultRecipes, signal, visitor, log = noLog } = deps;
  const m = await getMessages(lang);

  // 1. Safety first: fixed replies, no retrieval and no model call.
  const triageStart = performance.now();
  const { verdict, subject, lowSugar } = judge(question, lang, history);
  log({ stage: "triage", ms: since(triageStart) });
  if (verdict === "emergency") {
    const reply =
      emergencyKind(subject) === "self_harm"
        ? `${m.selfHarm}\n\n${HELPLINE_LINE[lang]}`
        : `${m.emergency}\n\n${emergencyExtra(subject, lang)}\n\n${m.emergencyDoctors}`;
    yield* fixedReply("emergency", reply);
    return;
  }
  // Low blood sugar needs sugar right away, which the general emergency reply does not say.
  if (verdict !== "out_of_scope" && lowSugar) {
    yield* fixedReply("emergency", `${m.lowSugar}\n\n${emergencyExtra("", lang)}\n\n${m.emergencyDoctors}`);
    return;
  }
  if (verdict === "blood_in_stool") {
    yield* fixedReply("blood_in_stool", `${m.bloodInStool}\n\n${emergencyExtra("", lang)}\n\n${m.emergencyDoctors}`);
    return;
  }
  const guidance = verdict !== "out_of_scope" && !history.some((turn) => turn.role === "user" && hasInjection(turn.content)) ? findGuidance(question) : undefined;
  if (guidance && !ALLERGY_GUIDANCE.has(guidance.id)) {
    const cited = guidanceCitations(guidance);
    yield { type: "meta", mode: guidance.safety ? "answer" : "no_context", citations: cited };
    yield { type: "delta", text: `${guidance.text[lang]}${cited.length ? " [1]" : ""}` };
    yield { type: "done" };
    return;
  }
  if (guidance) {
    yield* allergyReply(guidance, { question, previous: previousUserQuestion(history), lang, messages: m }, recipes, log);
    return;
  }
  if (verdict === "infant_feeding") {
    yield* fixedReply("infant_feeding", m.infantFeeding);
    return;
  }
  if (verdict === "out_of_scope") {
    yield* fixedReply("out_of_scope", m.outOfScope);
    return;
  }
  if (verdict === "greeting" || verdict === "thanks") {
    yield* fixedReply("greeting", verdict === "thanks" ? m.thanks : m.greeting);
    return;
  }

  // 1b. The history comes from the browser, so a forged earlier user turn can carry an injection. Treat it like the same
  // text asked now: decline the whole request. Only injection counts here. An old emergency turn does not re-trigger the
  // emergency reply (that was already shown for it, and replaying it on every follow-up would block normal questions), and an
  // old off-topic turn is harmless because the model only answers the current question. Assistant turns are not scanned;
  // they are delimited as untrusted and capped in the prompt instead.
  if (history.some((turn) => turn.role === "user" && hasInjection(turn.content))) {
    yield* fixedReply("out_of_scope", m.outOfScope);
    return;
  }

  // 1c. Calories, nutrition and allergies of a recipe are read from its database row: exact, and no model call.
  // An allergy question has already matched its fixed warning, which is shown even when the rows cannot be read.
  if (!guidance && readRecipeQuestion(question)) {
    let rows: RecipeFactsRow[];
    const lookupStart = performance.now();
    try {
      rows = await withTimeout(recipes(), RETRIEVE_TIMEOUT_MS);
    } catch (error) {
      log({ stage: "recipe_lookup", ms: since(lookupStart), outcome: "error", error: describeFailure(error) });
      yield { type: "meta", mode: "answer", citations: [] };
      yield { type: "error", code: "unavailable" };
      return;
    }
    const answer = answerRecipeQuestion({ question, previous: previousUserQuestion(history), lang, rows, messages: m });
    log({ stage: "recipe_lookup", ms: since(lookupStart), outcome: "ok" });
    if (answer) {
      const citations = answer.recipes.map(recipeCitation);
      yield { type: "meta", mode: answer.mode, citations };
      yield { type: "delta", text: mentionsFava(answer.text) ? `${answer.text}\n\n${FAVA_WARNING[lang]}` : answer.text };
      yield { type: "done" };
      return;
    }
  }

  // 2. Retrieve. Any failure of the knowledge store reads as "unavailable"; the cause is logged without the question.
  const retrievalStart = performance.now();
  // A general request for tips names no topic, so it is answered with the best passage of each core topic instead.
  const overview = isOverviewRequest(question);
  // A follow-up ("وكم مرة في اليوم؟") is searched together with the previous user question; everything else keeps the question.
  const searchQuestion = buildSearchQuestion(question, history);
  let chunks: RetrievedChunk[];
  try {
    if (overview) {
      const perTopic = await withTimeout(
        Promise.all(OVERVIEW_TOPICS[lang].map((topic) => retrieve(topic, { lang, topK: 1, minScore: MIN_RELEVANCE }))),
        RETRIEVE_TIMEOUT_MS,
      );
      chunks = uniqueChunks(perTopic.flat().filter((c) => c.score >= MIN_RELEVANCE)).slice(0, OVERVIEW_MAX_POINTS);
    } else {
      const found = await withTimeout(retrieve(searchQuestion, { latest: question, lang, topK: RETRIEVE_TOP_K, minScore: MIN_RELEVANCE }), RETRIEVE_TIMEOUT_MS);
      chunks = uniqueChunks(found.filter((c) => c.score >= MIN_RELEVANCE)).slice(0, RETRIEVE_TOP_K);
    }
  } catch (error) {
    log({ stage: "retrieval", ms: since(retrievalStart), outcome: "error", error: describeFailure(error) });
    yield { type: "meta", mode: "answer", citations: [] };
    yield { type: "error", code: "unavailable" };
    return;
  }

  // A report of symptoms is only answered from passages that speak of them, under a line saying when to get help.
  const symptoms = reportedSymptoms(question);
  if (symptoms.length) chunks = chunks.filter((c) => symptoms.some((s) => s.test(normalizeArabic(`${c.title}\n${c.content}`))));
  log({ stage: "retrieval", ms: since(retrievalStart), outcome: "ok", chunks: chunks.length });

  // 3. Nothing relevant: decline plainly instead of letting the model guess.
  if (chunks.length === 0) {
    yield* fixedReply("no_context", symptoms.length ? `${SYMPTOM_LINE[lang]}\n\n${m.noContext}` : m.noContext);
    return;
  }

  // 4. Generate from exactly these passages; citations[i] is passage [i + 1].
  const prompt = buildPrompt({ question, lang, chunks, history });
  yield { type: "meta", mode: "answer", citations: prompt.passages.map(toCitation) };

  const generationStart = performance.now();
  const info: GenerationInfo = {};
  // Stays "aborted" when the visitor leaves before the answer is finished.
  let outcome: LogOutcome = "aborted";
  const report = (update: GenerationInfo): void => void Object.assign(info, update);
  const events = generate({ system: prompt.system, messages: prompt.messages, notes: { refusal: m.refusal, truncated: m.truncated, unsafe: m.unsafeAnswer }, passages: prompt.passages, question: searchQuestion, lang, disclaimer: m.disclaimer, overviewIntro: overview ? m.overviewIntro : undefined, signal, visitor, log, report });
  if (symptoms.length) yield { type: "delta", text: `${SYMPTOM_LINE[lang]}\n\n` };
  let written = "";
  const iterator = events[Symbol.asyncIterator]();
  try {
    let next = await iterator.next();
    while (!next.done) {
      if (signal?.aborted) return;
      const event = next.value;
      if (event.type === "error") {
        outcome = "error";
        yield { type: "error", code: event.code };
        return;
      }
      written += event.text;
      yield { type: "delta", text: event.text };
      next = await iterator.next();
    }
    if (mentionsFava(written)) yield { type: "delta", text: `\n\n${FAVA_WARNING[lang]}` };
    if (!signal?.aborted) outcome = "ok";
    yield { type: "done" };
  } catch (error) {
    outcome = "error";
    info.error = describeFailure(error);
    throw error;
  } finally {
    await iterator.return?.();
    const { provider, inputTokens, outputTokens, error } = info;
    log({ stage: "generation", ms: since(generationStart), outcome, provider, inputTokens, outputTokens, error });
  }
}
