// Shared tunables of the nutrition assistant. Change them here, never inline.

/** Output size of the local multilingual embedding model (Xenova/multilingual-e5-small). */
export const EMBEDDING_DIM = 384;
export const EMBEDDING_MODEL = "Xenova/multilingual-e5-small";

/** Cheapest current Claude model; the answer comes from retrieved context so it is enough. */
export const CHAT_MODEL = "claude-haiku-5-5";
/** Hard cap on one answer. Keeps cost and latency bounded. */
export const CHAT_MAX_TOKENS = 1200;

export const KNOWLEDGE_KINDS = ["RECIPE", "TIP", "KITCHEN", "GUIDE", "DOCUMENT"] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

/** How many passages go into the prompt. */
export const RETRIEVE_TOP_K = 6;
/** Passages scoring below this (0..1, higher is better) are dropped; if none remain the assistant declines. */
export const MIN_RELEVANCE = 0.35;

/** A question is limited to this many characters; the conversation to this many turns. */
export const MAX_QUESTION_CHARS = 600;
export const MAX_HISTORY_TURNS = 6;
/** One turn is a user message plus the assistant's reply. */
export const MESSAGES_PER_TURN = 2;
/** Longest single history message accepted from the client. */
export const MAX_HISTORY_MESSAGE_CHARS = 4000;

/** Largest request body the chat endpoint will read (a full history is well under this). */
export const MAX_CHAT_BODY_CHARS = 40_000;
/** Retrieval (database + the first-use model load) must answer within this long, or the visitor is told it is unavailable. */
export const RETRIEVE_TIMEOUT_MS = 12_000;

/** Per signed-in user or IP: this many questions per window. */
export const CHAT_RATE_LIMIT = { limit: 15, windowMs: 10 * 60 * 1000 } as const;

/**
 * Model calls (Gemini, Claude) allowed in one 24-hour window: per signed-in user or IP, and for the whole site.
 * Overridden by LLM_DAILY_LIMIT_PER_USER and LLM_DAILY_LIMIT_TOTAL (lib/rag/budget.ts). The key-less extractive
 * answers cost nothing and are not counted.
 */
export const MODEL_DAILY_LIMITS = { perUser: 20, total: 200 } as const;
export const MODEL_BUDGET_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A warning is logged when a daily budget reaches this share of its limit. */
export const MODEL_BUDGET_WARN_SHARE = 0.8;

/** Thumbs up/down: higher than the question limit, so a changed mind on every answer still fits. */
export const FEEDBACK_RATE_LIMIT = { limit: 40, windowMs: 10 * 60 * 1000 } as const;
export const MAX_FEEDBACK_BODY_CHARS = 300;
