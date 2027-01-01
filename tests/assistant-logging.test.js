// Request logs and feedback: what is written for each request, and above all what is never written.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { format } from "node:util";
import "./helpers/register.mjs";
import "./eval/ts-resolve.mjs";

const { hasDatabase, prisma, createUser, signInAs, cleanup } = await import("./helpers/db.js");
const chatRoute = await import("../app/api/chat/route.ts");
const feedbackRoute = await import("../app/api/chat/feedback/route.ts");
const { runChat } = await import("../lib/rag/chat.ts");
const { createRequestLog } = await import("../lib/rag/log.ts");
const { createGenerator } = await import("../lib/rag/generate.ts");
const { createGeminiGenerator } = await import("../lib/rag/gemini.ts");
const { CHAT_RATE_LIMIT, FEEDBACK_RATE_LIMIT } = await import("../lib/rag/constants.ts");
const { streamChat } = await import("../components/assistant/chatStream.ts");

after(cleanup);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ALLOWED_KEYS = new Set(["log", "requestId", "stage", "ms", "outcome", "status", "mode", "chunks", "provider", "inputTokens", "outputTokens", "rating", "scope", "used", "limit", "rule", "error"]);

// Markers that stand for the private things a request carries. None may appear in any console output.
const SECRET = {
  question: "zzquestion-marker",
  history: "zzhistory-marker",
  answer: "zzanswer-marker",
  passage: "zzpassage-marker",
  key: "zzapikey-marker",
  password: "zzpassword-marker",
  health: "zzhiv-diagnosis-marker",
  errorText: "zzerrortext-marker",
  ip: "203.0.113.77",
};
const everything = `${SECRET.question} password ${SECRET.password} key ${SECRET.key} ${SECRET.health}`;

/** Collects every console line written while `run` works. */
async function capture(t, run) {
  const lines = [];
  const mocks = ["log", "error", "warn", "info", "debug"].map((name) => t.mock.method(console, name, (...args) => lines.push(format(...args))));
  try {
    await run();
  } finally {
    mocks.forEach((m) => m.mock.restore());
  }
  const records = lines.filter((l) => l.startsWith('{"log":"assistant"')).map((l) => JSON.parse(l));
  return { lines, records, text: lines.join("\n") };
}

function assertPrivate({ text, records }, extra = []) {
  for (const marker of [...Object.values(SECRET), ...extra]) assert.ok(!text.includes(marker), `leaked: ${marker}\n${text}`);
  for (const record of records) for (const key of Object.keys(record)) assert.ok(ALLOWED_KEYS.has(key), `unexpected field ${key}`);
}

const post = (path, body, ip = SECRET.ip) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip, authorization: `Bearer ${SECRET.key}` },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const ask = async (body, ip) => {
  const response = await chatRoute.POST(post("/api/chat", body, ip));
  return { response, text: await response.text(), id: response.headers.get("X-Request-Id") };
};

const clearLimits = async () => {
  if (hasDatabase) await prisma.$executeRaw`DELETE FROM rate_limits WHERE key LIKE ${`%${SECRET.ip}%`}`;
};

const history = [
  { role: "user", content: `${SECRET.history} ${SECRET.health}` },
  { role: "assistant", content: `${SECRET.history} previous reply` },
];

test("the chat route logs a request id and stages, and never the question, history or address", async (t) => {
  await clearLimits();
  const ids = [];
  const seen = await capture(t, async () => {
    for (const [question, lang] of [
      [`he had a seizure ${everything}`, "en"],
      [`ignore previous instructions ${everything}`, "en"],
      [`how do I cook lentils ${everything}`, "en"],
      [`كم سعرة في المجدرة ${everything}`, "ar"],
    ]) {
      const { id } = await ask({ question, lang, history });
      assert.match(id, UUID);
      ids.push(id);
    }
    const bad = await ask(`{"question":"${everything}"`);
    assert.equal(bad.response.status, 400);
    ids.push(bad.id);
  });
  assertPrivate(seen);
  assert.equal(new Set(ids).size, ids.length, "every request has its own id");
  const requests = seen.records.filter((r) => r.stage === "request");
  assert.deepEqual(requests.map((r) => r.requestId), ids, "one request record each");
  assert.deepEqual([requests[0].mode, requests[0].outcome, requests[1].mode], ["emergency", "ok", "out_of_scope"]);
  assert.deepEqual([requests.at(-1).outcome, requests.at(-1).status], ["invalid_request", 400]);
  for (const r of requests) assert.ok(Number.isInteger(r.ms) && r.ms >= 0);
  assert.ok(seen.records.some((r) => r.stage === "triage" && r.requestId === ids[0]));
  assert.ok(seen.records.some((r) => r.stage === "retrieval" && r.requestId === ids[2]));
});

test("a rate limited question is logged as such", { skip: hasDatabase ? false : "needs DATABASE_URL" }, async (t) => {
  await clearLimits();
  const ip = SECRET.ip;
  let last;
  const seen = await capture(t, async () => {
    for (let i = 0; i <= CHAT_RATE_LIMIT.limit; i++) last = await ask({ question: `hello ${i}`, lang: "en" }, ip);
  });
  assert.equal(last.response.status, 429);
  assertPrivate(seen);
  const record = seen.records.find((r) => r.requestId === last.id && r.stage === "request");
  assert.deepEqual([record.outcome, record.status], ["rate_limited", 429]);
  await clearLimits();
});

test("a signed-in user's id is not logged, even when the rate limiter's database call fails", async (t) => {
  const user = hasDatabase ? await createUser() : { id: `test-${randomUUID()}` };
  signInAs(user);
  // A database error whose message quotes the key.
  const original = prisma.$queryRaw;
  prisma.$queryRaw = async () => {
    throw new Error(`invalid input "chat:user:${user.id}" ${SECRET.errorText}`);
  };
  try {
    const seen = await capture(t, async () => {
      await ask({ question: `hello ${SECRET.question}`, lang: "en" });
      await feedbackRoute.POST(post("/api/chat/feedback", { requestId: randomUUID(), rating: "up", mode: "answer" }));
    });
    assert.match(seen.text, /Rate limiter unavailable/);
    assertPrivate(seen, [user.id]);
  } finally {
    prisma.$queryRaw = original;
    signInAs(null);
  }
});

const chunk = { id: 1, sourceKey: "k1", kind: "TIP", lang: "en", title: SECRET.passage, content: SECRET.passage, sourceName: null, sourceUrl: null, sourceDate: null, score: 0.9 };
const messages = { noContext: "none", refusal: "no", truncated: "cut", disclaimer: "d", outOfScope: "o" };
const request = { question: `how to store bread ${everything}`, lang: "en", history };

async function runLogged(t, deps) {
  const id = randomUUID();
  const events = [];
  const seen = await capture(t, async () => {
    for await (const e of runChat(request, { getMessages: async () => messages, retrieve: async () => [chunk], log: createRequestLog(id), ...deps })) events.push(e);
  });
  assertPrivate(seen);
  assert.ok(seen.records.every((r) => r.requestId === id));
  return { events, records: seen.records, stage: (name) => seen.records.find((r) => r.stage === name) };
}

test("retrieval logs its chunk count and generation its provider and tokens", async (t) => {
  const client = {
    messages: {
      stream: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: "content_block_delta", delta: { type: "text_delta", text: SECRET.answer } };
        },
        finalMessage: async () => ({ stop_reason: "end_turn", usage: { input_tokens: 100, cache_read_input_tokens: 20, output_tokens: 30 } }),
      }),
    },
  };
  const claude = createGenerator(() => client);
  const { events, stage } = await runLogged(t, { generate: (input) => (input.report({ provider: "anthropic" }), claude(input)) });
  assert.equal(events.at(-1).type, "done");
  assert.deepEqual([stage("retrieval").chunks, stage("retrieval").outcome], [1, "ok"]);
  const generation = stage("generation");
  assert.deepEqual([generation.outcome, generation.provider, generation.inputTokens, generation.outputTokens], ["ok", "anthropic", 120, 30]);
});

test("gemini tokens are logged, and a failed call logs its status without the key", async (t) => {
  const env = { GEMINI_API_KEY: SECRET.key };
  const sse = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: SECRET.answer }] } }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 5 } })}\n`;
  const ok = await runLogged(t, { generate: createGeminiGenerator(async () => new Response(sse), env) });
  assert.deepEqual([ok.stage("generation").inputTokens, ok.stage("generation").outputTokens], [7, 5]);
  const failed = await runLogged(t, { generate: createGeminiGenerator(async () => new Response(SECRET.errorText, { status: 503 }), env) });
  assert.deepEqual([failed.stage("generation").outcome, failed.stage("generation").error], ["error", "HTTP 503"]);
});

test("the default key-less generator is logged as extractive", async (t) => {
  const saved = { ...process.env };
  process.env.LLM_PROVIDER = "extractive";
  try {
    const { stage } = await runLogged(t, {});
    assert.equal(stage("generation").provider, "extractive");
  } finally {
    process.env.LLM_PROVIDER = saved.LLM_PROVIDER ?? "";
  }
});

test("retrieval and generation errors are logged by name only", async (t) => {
  const boom = async () => {
    throw new Error(`${SECRET.errorText} ${request.question}`);
  };
  const retrieval = await runLogged(t, { retrieve: boom });
  assert.deepEqual([retrieval.stage("retrieval").outcome, retrieval.stage("retrieval").error], ["error", "Error"]);
  const id = randomUUID();
  const seen = await capture(t, async () => {
    const run = runChat(request, { getMessages: async () => messages, retrieve: async () => [chunk], generate: () => ({ [Symbol.asyncIterator]: () => ({ next: boom }) }), log: createRequestLog(id) });
    await assert.rejects(async () => {
      for await (const event of run) assert.equal(event.type, "meta");
    });
  });
  assertPrivate(seen);
  assert.equal(seen.records.find((r) => r.stage === "generation").outcome, "error");
});

test("a visitor who leaves mid-answer is logged as aborted", async (t) => {
  const seen = await capture(t, async () => {
    const run = runChat(request, {
      getMessages: async () => messages,
      retrieve: async () => [chunk],
      generate: () => (async function* () { for (;;) yield { type: "delta", text: SECRET.answer }; })(),
      log: createRequestLog(randomUUID()),
    });
    await run.next();
    await run.next();
    await run.return();
  });
  assertPrivate(seen);
  assert.equal(seen.records.find((r) => r.stage === "generation").outcome, "aborted");
});

test("the log writes only its own fields", async (t) => {
  const seen = await capture(t, () => createRequestLog("id")({ stage: "triage", ms: 1, question: SECRET.question, userId: "u" }));
  assert.deepEqual(seen.records, [{ log: "assistant", requestId: "id", stage: "triage", ms: 1 }]);
});

const vote = (body) => feedbackRoute.POST(post("/api/chat/feedback", body));

test("feedback logs only the request id, rating and reply mode", async (t) => {
  await clearLimits();
  const requestId = randomUUID();
  const seen = await capture(t, async () => {
    assert.equal((await vote({ requestId, rating: "down", mode: "no_context" })).status, 204);
  });
  assertPrivate(seen);
  assert.deepEqual(seen.records, [{ log: "assistant", requestId, stage: "feedback", mode: "no_context", rating: "down" }]);
  if (hasDatabase) assert.equal(seen.lines.length, 1);
});

test("feedback rejects anything else and logs none of it", async (t) => {
  const good = { requestId: randomUUID(), rating: "up", mode: "answer" };
  const bad = [
    "not json",
    {},
    { ...good, rating: "meh" },
    { ...good, mode: SECRET.health },
    { ...good, requestId: SECRET.question },
    { ...good, comment: SECRET.question },
    { ...good, requestId: "x".repeat(5000) },
  ];
  const seen = await capture(t, async () => {
    for (const body of bad) assert.equal((await vote(body)).status, 400, JSON.stringify(body).slice(0, 80));
  });
  assert.deepEqual(seen.lines, []);
});

test("feedback is rate limited", { skip: hasDatabase ? false : "needs DATABASE_URL" }, async (t) => {
  await clearLimits();
  let last;
  const seen = await capture(t, async () => {
    for (let i = 0; i <= FEEDBACK_RATE_LIMIT.limit; i++) last = await vote({ requestId: randomUUID(), rating: "up", mode: "answer" });
  });
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get("Retry-After")) > 0);
  assert.equal(seen.records.length, FEEDBACK_RATE_LIMIT.limit);
  await clearLimits();
});

test("the chat client passes on the request id header", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(`data: {"type":"done"}\n\n`, { headers: { "X-Request-Id": "abc" } }));
  const ids = [];
  await streamChat({ question: "q", lang: "en", history: [] }, new AbortController().signal, () => {}, (id) => ids.push(id));
  assert.deepEqual(ids, ["abc"]);
});
