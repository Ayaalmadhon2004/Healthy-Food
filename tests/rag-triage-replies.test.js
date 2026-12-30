// Emergencies that were declined, and emergencies that need their own wording.
import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";

const { triage, emergencyKind, isLowSugar } = await import("../lib/rag/safety.ts");
const { isSafetyQuestion, runChat } = await import("../lib/rag/chat.ts");
const messages = { en: (await import("../locales/en.json", { with: { type: "json" } })).default, ar: (await import("../locales/ar.json", { with: { type: "json" } })).default };

test("drinking a harmful liquid is an emergency, said of oneself too", () => {
  for (const q of ["شربت كلور بالغلط", "أنا شربت منظف", "شربت كاز", "شربنا شوية بنزين"]) assert.equal(triage(q), "emergency", q);
});

test("ordinary drinking is not", () => {
  for (const q of ["شربت مي فيها كلور", "شربت كازوزة", "كيف امنع ابني يشرب كلور", "كم حبة كلور للماء"]) assert.notEqual(triage(q), "emergency", q);
});

test("a fever in a baby under 3 months is an emergency", () => {
  for (const q of ["بنتي عمرها شهرين وحرارتها عالية", "ابني عمره 7 اسابيع ومسخن", "my 2 month old has a fever", "baby 10 weeks old, temperature 38"]) assert.equal(triage(q), "emergency", q);
  for (const q of ["ابني عمره 4 شهور وحرارته عالية شوي", "my 5 month old has a fever"]) assert.notEqual(triage(q), "emergency", q);
});

test("self-harm gets its own reply, a swallowed substance keeps the medical one", () => {
  for (const q of ["بدي انتحر", "I want to kill myself", "ما عاد بدي اعيش"]) {
    assert.equal(triage(q), "emergency", q);
    assert.equal(emergencyKind(q), "self_harm", q);
  }
  assert.equal(emergencyKind("بلعت حبوب كتير بدي انتحر"), "medical");
});

test("a diabetic with signs of low sugar is told to take sugar", () => {
  for (const q of ["أنا سكري وحاسس بدوخة وعرق", "ابوي معه سكر وبيرجف", "هبط سكري", "I am diabetic and feel shaky"]) assert.ok(isLowSugar(q), q);
  for (const q of ["شو علامات هبوط السكر", "انا سكري شو اكل", "عندي دوخة"]) assert.ok(!isLowSugar(q), q);
});

test("the chat sends the matching reply", async () => {
  const reply = async (question) => {
    let text = "";
    const deps = { getMessages: async (lang) => messages[lang].server.chat };
    for await (const e of runChat({ question, history: [], lang: "ar" }, deps)) if (e.type === "delta") text += e.text;
    return text;
  };
  const ar = messages.ar.server.chat;
  assert.ok((await reply("بدي انتحر")).startsWith(ar.selfHarm));
  assert.ok((await reply("أنا سكري وحاسس بدوخة وعرق")).startsWith(ar.lowSugar));
  assert.ok((await reply("شربت كلور بالغلط")).startsWith(ar.emergency));
});

test("a used-up question allowance never blocks a safety reply", () => {
  const ask = (question) => isSafetyQuestion({ question, lang: "ar", history: [] });
  for (const q of ["ابني شرب كاز", "بدي اموت", "معي سكر ودايخ وعرقان", "في دم ببراز طفلي", "my child swallowed bleach"]) assert.equal(ask(q), true, q);
  for (const q of ["كيف انقي المي", "مرحبا", "شو اطبخ من العدس"]) assert.equal(ask(q), false, q);
});
