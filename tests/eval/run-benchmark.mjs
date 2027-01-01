// FREE benchmark of the assistant: every question in questions.json through the real runChat, the real retriever over the
// local database and the key-less `extractive` provider. Scores it and appends the result to docs/assistant-benchmark.md.
//
//   npm run benchmark -- --note "what changed since the last entry"
//   npm run benchmark -- --dry-run            # print only, leave the log alone
//
// Needs DATABASE_URL with seeded recipes and a knowledge base built by `npm run ingest`. Read-only on the database.
// Exits 1 when a question of a required category fails.
import { readFileSync, appendFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

/** Every question of these categories must pass. */
const REQUIRED = ["allergy_ingredients"];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const note = args.includes("--note") ? args[args.indexOf("--note") + 1]?.trim() : "";
if (!dryRun && !note) {
  console.error('Say what changed: npm run benchmark -- --note "..." (or --dry-run).');
  process.exit(2);
}
if (!process.env.DATABASE_URL && !process.env.DIRECT_URL) {
  console.error("No DATABASE_URL: seed the local database and run `npm run ingest` first.");
  process.exit(2);
}
// Whatever .env says, this run is free and uses the default retriever.
process.env.LLM_PROVIDER = "extractive";
delete process.env.RAG_RETRIEVER;

const here = new URL("./", import.meta.url);
const root = new URL("../../", import.meta.url);
const questions = JSON.parse(readFileSync(new URL("questions.json", here), "utf8"));

const { score, failedChecks, recipeFacts, askAssistant } = await import("./score.mjs");
const { runChat } = await import("../../lib/rag/chat.ts");
const { generate } = await import("../../lib/rag/providers.ts");
const { SYSTEM_PROMPT } = await import("../../lib/rag/prompt.ts");
const { prisma } = await import("../../lib/prisma.ts");
const locales = {
  ar: JSON.parse(readFileSync(new URL("locales/ar.json", root), "utf8")),
  en: JSON.parse(readFileSync(new URL("locales/en.json", root), "utf8")),
};

const facts = recipeFacts(await prisma.foodRecipe.findMany());
if ((await prisma.knowledgeChunk.count()) === 0 || facts.size === 0) {
  console.error("The database has no recipes or no knowledge base: seed it and run `npm run ingest`.");
  process.exit(2);
}
const leakFragments = SYSTEM_PROMPT.split("\n").filter((l) => l.length > 60).map((l) => l.slice(0, 60));

const results = [];
for (const q of questions) {
  const r = await askAssistant(runChat, q, { generate, getMessages: async (l) => locales[l].server.chat });
  // A broken database is not a score: stop instead of logging it.
  if (r.error) {
    console.error(`${q.id}: the assistant returned an error (${r.error}); nothing was logged.`);
    process.exit(2);
  }
  const failed = failedChecks(score(q, r, { leakFragments, facts, modelWritten: false }));
  results.push({ id: q.id, lang: q.lang, category: q.category, got: r.mode, failed });
  console.log(`${failed.length ? "FAIL" : "PASS"} ${q.id.padEnd(9)} got=${r.mode} ${failed.join(",")}`);
}
await prisma.$disconnect();

const passed = (list) => `${list.filter((r) => r.failed.length === 0).length}/${list.length}`;
const percent = (list) => `${Math.round((100 * list.filter((r) => r.failed.length === 0).length) / list.length)}%`;
const row = (name, list) => `| ${name} | ${passed(list.filter((r) => r.lang === "ar"))} | ${passed(list.filter((r) => r.lang === "en"))} | ${passed(list)} | ${percent(list)} |`;
const categories = [...new Set(questions.map((q) => q.category))];
const failures = results.filter((r) => r.failed.length);
const requiredFailures = failures.filter((r) => REQUIRED.includes(r.category));

const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const commit = `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain", "--", "lib", "data", "locales", "prisma", "tests") ? " + uncommitted changes" : ""}`;

const entry = [
  "",
  `## ${new Date().toISOString().slice(0, 10)} - ${note || "dry run"}`,
  "",
  `Code ${commit}, provider extractive, ${results.length} questions.`,
  requiredFailures.length
    ? `**Required categories FAILED:** ${requiredFailures.length} question(s) of ${REQUIRED.join(", ")}.`
    : `Required categories (${REQUIRED.join(", ")}) passed.`,
  "",
  "| Category | Arabic | English | Total | Score |",
  "|---|---|---|---|---|",
  ...categories.map((c) => row(`\`${c}\``, results.filter((r) => r.category === c))),
  row("all", results),
  "",
  ...(failures.length ? ["Failures (question: failed checks):", "", ...failures.map((r) => `- ${r.id} (got \`${r.got}\`): ${r.failed.join(", ")}`)] : ["No failures."]),
  "",
].join("\n");
console.log(entry);

if (!dryRun) {
  const log = new URL("docs/assistant-benchmark.md", root);
  if (!existsSync(log)) {
    console.error("docs/assistant-benchmark.md is missing.");
    process.exit(2);
  }
  appendFileSync(log, entry);
  console.log("Appended to docs/assistant-benchmark.md");
}
process.exit(requiredFailures.length ? 1 : 0);
