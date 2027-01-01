// The daily budget of model calls: limits, warnings, the fall back to the free answer, and what happens without a
// database. Model generators are fakes; nothing here reaches Gemini or Claude.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import "./helpers/register.mjs";
import "./eval/ts-resolve.mjs";

const { hasDatabase, prisma, cleanup } = await import("./helpers/db.js");
const { modelLimits, takeModelBudget } = await import("../lib/rag/budget.ts");
const { createProviderGenerator } = await import("../lib/rag/providers.ts");
const { runChat } = await import("../lib/rag/chat.ts");
const { rateLimit } = await import("../lib/rateLimit.ts");

const needsDatabase = { skip: hasDatabase ? false : "needs DATABASE_URL" };
const visitors = [];
const newVisitor = () => {
  const v = `ip:test-${randomUUID()}`;
  visitors.push(v);
  return v;
};

after(async () => {
  if (hasDatabase) for (const v of visitors) await prisma.$executeRaw`DELETE FROM rate_limits WHERE key LIKE ${`%${v}`}`;
  await cleanup();
});

/** An in-memory stand-in for the rate_limits table. */
function memoryCounter() {
  const counts = new Map();
  const count = async (key) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { count: counts.get(key) };
  };
  return { count, counts };
}

const take = async (visitor, env, count) => {
  const records = [];
  const ok = await takeModelBudget(visitor, { env, count, log: (r) => records.push(r) });
  return { ok, records };
};

test("limits come from the environment, with defaults for anything that is not a whole number", () => {
  assert.deepEqual(modelLimits({}), { perUser: 20, total: 200 });
  assert.deepEqual(modelLimits({ LLM_DAILY_LIMIT_PER_USER: "5", LLM_DAILY_LIMIT_TOTAL: " 0 " }), { perUser: 5, total: 0 });
  for (const bad of ["", "-1", "2.5", "many", "1e3"]) assert.equal(modelLimits({ LLM_DAILY_LIMIT_TOTAL: bad }).total, 200, bad);
});

test("each visitor and the site have their own cap, with one warning at 80%", async () => {
  const { count, counts } = memoryCounter();
  const env = { LLM_DAILY_LIMIT_PER_USER: "5", LLM_DAILY_LIMIT_TOTAL: "7" };
  const results = [];
  for (let i = 0; i < 6; i++) results.push(await take("user:a", env, count));
  assert.deepEqual(results.map((r) => r.ok), [true, true, true, true, true, false]);
  assert.deepEqual(results[3].records, [{ stage: "budget", outcome: "warning", scope: "user", used: 4, limit: 5 }]);
  assert.deepEqual(results[5].records, [{ stage: "budget", outcome: "exhausted", scope: "user", limit: 5 }]);
  assert.equal(counts.get("llm:day:all"), 5, "a refused visitor does not use up the site's budget");
  const sixth = await take("user:b", env, count);
  assert.deepEqual([sixth.ok, sixth.records], [true, [{ stage: "budget", outcome: "warning", scope: "system", used: 6, limit: 7 }]]);
  assert.equal((await take("user:b", env, count)).ok, true);
  const last = await take("user:c", env, count);
  assert.equal(last.ok, false);
  assert.deepEqual(last.records, [{ stage: "budget", outcome: "exhausted", scope: "system", limit: 7 }]);
});

test("a limit of 0 allows no model call and counts nothing", async () => {
  const { count, counts } = memoryCounter();
  assert.equal((await take("user:a", { LLM_DAILY_LIMIT_PER_USER: "0" }, count)).ok, false);
  assert.equal(counts.size, 0);
});

test("when the calls cannot be counted, none is allowed", async () => {
  for (const count of [async () => null, async () => { throw new Error("secret database message"); }]) {
    const { ok, records } = await take("user:a", {}, count);
    assert.equal(ok, false);
    assert.deepEqual([records[0].stage, records[0].outcome, records[0].error], ["budget", "error", "Error"]);
  }
});

test("an unreachable database refuses the call through the real counter", async () => {
  const original = prisma.$queryRaw;
  prisma.$queryRaw = async () => { throw new Error("down"); };
  try {
    assert.equal(await takeModelBudget("user:a", { env: {} }), false);
  } finally {
    prisma.$queryRaw = original;
  }
});

test("the database keeps the daily counters, and a shorter limiter's cleanup does not remove them", needsDatabase, async (t) => {
  const visitor = newVisitor();
  const env = { LLM_DAILY_LIMIT_PER_USER: "2", LLM_DAILY_LIMIT_TOTAL: "1000000" };
  assert.equal(await takeModelBudget(visitor, { env }), true);
  await prisma.$executeRaw`UPDATE rate_limits SET "windowStart" = (now() AT TIME ZONE 'UTC') - interval '20 hours' WHERE key = ${`llm:day:${visitor}`}`;
  t.mock.method(Math, "random", () => 0); // forces the cleanup
  await rateLimit(`chat:${visitor}`, { limit: 5, windowMs: 60_000 });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(await takeModelBudget(visitor, { env }), true);
  assert.equal(await takeModelBudget(visitor, { env }), false, "the 20 hour old window still counts");
});

const passage = { id: 1, sourceKey: "doc:1:en", kind: "DOCUMENT", lang: "en", title: "Safe water", content: "Safe water\nBoil the water for one minute before drinking it.", sourceName: "S", sourceUrl: null, sourceDate: null, score: 0.9 };
const input = { system: [], messages: [], notes: { refusal: "no", truncated: "cut", unsafe: "SAFE" }, passages: [passage], question: "boil water", lang: "en", disclaimer: "D." };
const model = (text) => async function* () { yield { type: "delta", text }; };

async function answer(deps, extra = {}) {
  const reports = [];
  let text = "";
  for await (const e of createProviderGenerator(deps)({ ...input, ...extra, report: (r) => reports.push(r) })) text += e.text ?? "";
  return { text, provider: reports[0].provider };
}

for (const [provider, env] of [["gemini", { GEMINI_API_KEY: "k" }], ["anthropic", { LLM_PROVIDER: "anthropic" }]]) {
  test(`${provider}: a spent budget gives the free extractive answer instead of failing`, async () => {
    const deps = { env, gemini: model("From Gemini."), claude: model("From Claude.") };
    const within = await answer({ ...deps, takeBudget: async () => true });
    assert.deepEqual([within.provider, within.text.startsWith("From ")], [provider, true]);
    const spent = await answer({ ...deps, takeBudget: async () => false });
    assert.equal(spent.provider, "extractive");
    assert.ok(spent.text.startsWith("Boil the water for one minute"), spent.text);
  });
}

test("the extractive provider is never counted or limited", async () => {
  const result = await answer({ env: {}, takeBudget: async () => assert.fail("must not be asked") });
  assert.equal(result.provider, "extractive");
});

test("model answers are checked; the budget is counted per visitor", async () => {
  const asked = [];
  const result = await answer(
    { env: { GEMINI_API_KEY: "k" }, gemini: model("Stop your insulin."), takeBudget: async (visitor) => (asked.push(visitor), true) },
    { visitor: "user:7" },
  );
  assert.equal(result.text, "SAFE");
  assert.deepEqual(asked, ["user:7"]);
});

test("emergency replies never touch the budget", async () => {
  const generate = createProviderGenerator({ env: { GEMINI_API_KEY: "k" }, takeBudget: async () => assert.fail("must not be asked") });
  const events = [];
  for await (const e of runChat({ question: "he had a seizure", lang: "en", history: [] }, { generate, getMessages: async () => ({ emergency: "E", emergencyDoctors: "D" }) })) events.push(e);
  assert.equal(events[0].mode, "emergency");
});
