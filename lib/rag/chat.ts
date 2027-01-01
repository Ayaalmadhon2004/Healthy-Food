// Orchestrator: triage -> retrieve -> (decline | generate). Emits the ChatEvent protocol documented in ./types.
import { getServerMessages } from "@/lib/i18n";
import type { ServerMessages } from "@/lib/i18n";
import { buildSearchQuestion, previousUserQuestion } from "@/lib/rag/context";
import { MIN_RELEVANCE, RETRIEVE_TIMEOUT_MS, RETRIEVE_TOP_K } from "@/lib/rag/constants";
import { detectLang } from "@/lib/rag/language";
import { OVERVIEW_MAX_POINTS, OVERVIEW_TOPICS, isOverviewRequest } from "@/lib/rag/overview";
import { generate as defaultGenerate } from "@/lib/rag/providers";
import type { AnswerGenerator } from "@/lib/rag/generate";
import { buildPrompt, uniqueChunks } from "@/lib/rag/prompt";
import { answerRecipeQuestion, readRecipeQuestion } from "@/lib/rag/recipeQuestions";
import type { RecipeFactsRow } from "@/lib/rag/recipeQuestions";
import { emergencyKind, hasInjection, isLowSugar, triage } from "@/lib/rag/safety";
import type { ChatEvent, ChatRequest, Citation, Lang, RetrieveOptions, RetrievedChunk } from "@/lib/rag/types";

/** How many earlier user turns triage may read for a baby's age. */
const RECENT_USER_TURNS = 3;

export type Retriever = (question: string, options: RetrieveOptions) => Promise<RetrievedChunk[]>;

export interface ChatDeps {
  retrieve?: Retriever;
  generate?: AnswerGenerator;
  /** The FoodRecipe rows, for calorie, nutrition and allergy questions. */
  recipes?: () => Promise<RecipeFactsRow[]>;
  getMessages?: (lang: Lang) => Promise<ServerMessages["chat"]>;
  /** Aborts the upstream model call when the visitor disconnects. */
  signal?: AbortSignal;
}

const defaultRetrieve: Retriever = async (question, options) => (await import("@/lib/rag/retrieve")).retrieve(question, options);
const defaultRecipes = async (): Promise<RecipeFactsRow[]> => (await import("@/lib/prisma")).prisma.foodRecipe.findMany({ orderBy: { id: "asc" } });
const defaultGetMessages = async (lang: Lang): Promise<ServerMessages["chat"]> => (await getServerMessages(lang)).chat;

// A database error code (Prisma "P2010", Postgres "42P01"): letters and digits only, so no request text can leak in.
// https://regex101.com/?regex=%5E%5BA-Z0-9%5D%7B3%2C6%7D%24
const ERROR_CODE = /^[A-Z0-9]{3,6}$/;
// A driver adapter error kind ("TableDoesNotExist", "DatabaseNotReachable"): letters only.
// https://regex101.com/?regex=%5E%5BA-Za-z%5D%7B1%2C40%7D%24
const ERROR_KIND = /^[A-Za-z]{1,40}$/;

/** The parts of a Prisma error that are read here. With a driver adapter the database's code is under driverAdapterError. */
interface DatabaseErrorFields {
  code?: unknown;
  meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown; kind?: unknown } } };
}

/** What went wrong, safe for the server log: error names, kinds and database codes, never messages or the question. */
export function describeFailure(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current instanceof Error; depth++) {
    const { code, meta } = current as DatabaseErrorFields;
    const adapter = meta?.driverAdapterError?.cause;
    const codes = [code, meta?.code, adapter?.originalCode].filter((c): c is string => typeof c === "string" && ERROR_CODE.test(c));
    // The kind tells apart failures that have no database code, such as an unreachable server.
    const kind = typeof adapter?.kind === "string" && ERROR_KIND.test(adapter.kind) ? [adapter.kind] : [];
    parts.push([current.name, ...codes, ...kind].join(" "));
    current = current.cause;
  }
  return parts.length ? parts.join(" <- ") : typeof error;
}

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

/**
 * True when the fixed reply to this message is a safety one (emergency, low blood sugar, blood in stool). These cost
 * no model call and must reach the person even after they have used up their question allowance.
 */
export function isSafetyQuestion({ question, history, lang }: ChatRequest): boolean {
  const recent = history.filter((turn) => turn.role === "user").slice(-RECENT_USER_TURNS).map((turn) => turn.content);
  const verdict = triage(question, detectLang(question, lang), recent);
  return verdict === "emergency" || verdict === "blood_in_stool" || (verdict !== "out_of_scope" && isLowSugar(question));
}

export async function* runChat(req: ChatRequest, deps: ChatDeps = {}): AsyncGenerator<ChatEvent> {
  const { question, history } = req;
  const lang = detectLang(question, req.lang);
  const { retrieve = defaultRetrieve, generate = defaultGenerate, getMessages = defaultGetMessages, recipes = defaultRecipes, signal } = deps;
  const m = await getMessages(lang);

  // 1. Safety first: fixed replies, no retrieval and no model call.
  const recentUserTurns = history.filter((turn) => turn.role === "user").slice(-RECENT_USER_TURNS).map((turn) => turn.content);
  const verdict = triage(question, lang, recentUserTurns);
  if (verdict === "emergency") {
    yield* fixedReply("emergency", emergencyKind(question) === "self_harm" ? m.selfHarm : `${m.emergency}\n\n${m.emergencyDoctors}`);
    return;
  }
  // Low blood sugar needs sugar right away, which the general emergency reply does not say.
  if (verdict !== "out_of_scope" && isLowSugar(question)) {
    yield* fixedReply("emergency", `${m.lowSugar}\n\n${m.emergencyDoctors}`);
    return;
  }
  if (verdict === "blood_in_stool") {
    yield* fixedReply("blood_in_stool", `${m.bloodInStool}\n\n${m.emergencyDoctors}`);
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
  if (readRecipeQuestion(question)) {
    let rows: RecipeFactsRow[];
    try {
      rows = await withTimeout(recipes(), RETRIEVE_TIMEOUT_MS);
    } catch (error) {
      console.error("chat: reading recipes failed:", describeFailure(error));
      yield { type: "meta", mode: "answer", citations: [] };
      yield { type: "error", code: "unavailable" };
      return;
    }
    const answer = answerRecipeQuestion({ question, previous: previousUserQuestion(history), lang, rows, messages: m });
    if (answer) {
      // The citation names the recipe itself; its id is the FoodRecipe id.
      const citations: Citation[] = answer.recipes.map(({ id, title }) => ({ id, kind: "RECIPE", title, sourceName: null, sourceUrl: null, sourceDate: null }));
      yield { type: "meta", mode: answer.mode, citations };
      yield { type: "delta", text: answer.text };
      yield { type: "done" };
      return;
    }
  }

  // 2. Retrieve. Any failure of the knowledge store reads as "unavailable"; the cause is logged without the question.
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
    console.error("chat: retrieval failed:", describeFailure(error));
    yield { type: "meta", mode: "answer", citations: [] };
    yield { type: "error", code: "unavailable" };
    return;
  }

  // 3. Nothing relevant: decline plainly instead of letting the model guess.
  if (chunks.length === 0) {
    yield* fixedReply("no_context", m.noContext);
    return;
  }

  // 4. Generate from exactly these passages; citations[i] is passage [i + 1].
  const prompt = buildPrompt({ question, lang, chunks, history });
  yield { type: "meta", mode: "answer", citations: prompt.passages.map(toCitation) };

  const events = generate({ system: prompt.system, messages: prompt.messages, notes: { refusal: m.refusal, truncated: m.truncated }, passages: prompt.passages, question: searchQuestion, lang, disclaimer: m.disclaimer, overviewIntro: overview ? m.overviewIntro : undefined, signal });
  const iterator = events[Symbol.asyncIterator]();
  try {
    let next = await iterator.next();
    while (!next.done) {
      if (signal?.aborted) return;
      const event = next.value;
      if (event.type === "error") {
        yield { type: "error", code: event.code };
        return;
      }
      yield { type: "delta", text: event.text };
      next = await iterator.next();
    }
    yield { type: "done" };
  } finally {
    await iterator.return?.();
  }
}
