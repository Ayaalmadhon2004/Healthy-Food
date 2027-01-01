// Picks the answer generator from the environment. Free by default:
//   LLM_PROVIDER=extractive  no key, no model: the answer is assembled from the retrieved passages (default)
//   LLM_PROVIDER=gemini      Google Gemini free tier (needs GEMINI_API_KEY); chosen automatically when that key is set
//   LLM_PROVIDER=anthropic   Claude (paid, needs ANTHROPIC_API_KEY); never chosen unless asked for explicitly
//
// Model answers (gemini, anthropic) have a daily budget (./budget) and are checked before release (./outputCheck).
// A spent budget gives the extractive answer, which quotes the curated sources and needs neither.
import { takeModelBudget } from "@/lib/rag/budget";
import { buildExtractiveAnswer, buildOverviewAnswer } from "@/lib/rag/extractive";
import { createGeminiGenerator } from "@/lib/rag/gemini";
import { generate as generateWithClaude } from "@/lib/rag/generate";
import type { AnswerGenerator, GenerateInput } from "@/lib/rag/generate";
import { checkedAnswer } from "@/lib/rag/outputCheck";

export type Provider = "extractive" | "gemini" | "anthropic";

export function chooseProvider(env: NodeJS.ProcessEnv = process.env): Provider {
  const wanted = env.LLM_PROVIDER?.trim().toLowerCase();
  if (wanted === "anthropic" || wanted === "gemini" || wanted === "extractive") return wanted;
  return env.GEMINI_API_KEY ? "gemini" : "extractive";
}

async function* generateExtractive(input: GenerateInput) {
  const text = input.overviewIntro
    ? buildOverviewAnswer({ passages: input.passages ?? [], intro: input.overviewIntro, lang: input.lang ?? "en", disclaimer: input.disclaimer ?? "" })
    : buildExtractiveAnswer({ passages: input.passages ?? [], question: input.question, lang: input.lang ?? "en", disclaimer: input.disclaimer ?? "" });
  if (!text) {
    yield { type: "error", code: "unavailable" } as const;
    return;
  }
  yield { type: "delta", text } as const;
}

export interface ProviderDeps {
  env?: NodeJS.ProcessEnv;
  gemini?: AnswerGenerator;
  claude?: AnswerGenerator;
  takeBudget?: typeof takeModelBudget;
}

export function createProviderGenerator({
  env = process.env,
  gemini = createGeminiGenerator(),
  claude = generateWithClaude,
  takeBudget = takeModelBudget,
}: ProviderDeps = {}): AnswerGenerator {
  // The provider is chosen per call so tests and env changes take effect immediately.
  return async function* generateWithProvider(input) {
    let provider = chooseProvider(env);
    if (provider !== "extractive" && !(await takeBudget(input.visitor ?? "unknown", { log: input.log, env }))) provider = "extractive";
    input.report?.({ provider });
    if (provider === "extractive") yield* generateExtractive(input);
    else yield* checkedAnswer(provider === "anthropic" ? claude : gemini, input);
  };
}

/** The generator used in production. */
export const generate: AnswerGenerator = createProviderGenerator();
