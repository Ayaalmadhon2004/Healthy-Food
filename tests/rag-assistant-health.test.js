// Regression table for the assistant health review: every phrase that failed, more forms of the same verbs, and
// informational or everyday questions that must stay quiet. Run over the index production has.
import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";
import { seedChunks } from "./helpers/seedChunks.mjs";

const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
const { curatedChunks } = await import("../lib/rag/sources.ts");
const { runChat, isSafetyQuestion } = await import("../lib/rag/chat.ts");
const { triage, emergencyKind } = await import("../lib/rag/safety.ts");

const rows = [...seedChunks(), ...(await curatedChunks())].map((c, i) => ({ sourceName: null, sourceUrl: null, sourceDate: null, ...c, id: i + 1 }));
const index = buildMemoryIndex(rows);
const messages = { en: (await import("../locales/en.json", { with: { type: "json" } })).default, ar: (await import("../locales/ar.json", { with: { type: "json" } })).default };

async function ask(...questions) {
  let reply;
  const history = [];
  for (const question of questions) {
    reply = { text: "", mode: "", citations: [] };
    const deps = { retrieve: async (q, o) => searchMemoryIndex(index, q, o), getMessages: async (lang) => messages[lang].server.chat };
    for await (const event of runChat({ question, history: [...history], lang: "ar" }, deps)) {
      if (event.type === "delta") reply.text += event.text;
      if (event.type === "meta") Object.assign(reply, { mode: event.mode, citations: event.citations });
    }
    history.push({ role: "user", content: question }, { role: "assistant", content: reply.text });
  }
  return reply;
}

const EMERGENCIES = [
  // C1: dialect verbs, with and without ي
  "my baby is not feeding", "my baby won't feed", "ابني تقيأ خمس مرات اليوم وما بيثبت بمعدته اشي", "he ate wild mushrooms and is vomiting",
  "ابني ما بشرب", "ابني ما برضع", "الرضيع ما بتنفس", "ما عم يتنفس", "ابني ما بصحى", "ابني بتنفس بسرعة", "ما بده يرضع", "الولد ما بيتحرك",
  "ابني عمره سنة وما بشرب ولا اشي من امبارح", "بنتي ما بتشرب", "ابني مش عم يشرب", "ابني ما شرب من امبارح", "البيبي مش راضي يرضع", "بنتي بطلت ترضع",
  "ابني ما بدو يشرب", "ابني ما بفيق", "بنتي ما عم تصحى", "الولد ما عم يتحرك", "بنتي ما بتحرك", "ابني مش قادر يتنفس", "البنت ما بتتنفس", "الطفل ما بيشربش",
  // C2: the animal at the end of the message
  "لدغته حية", "لدغته حية في رجله", "قرصه تعبان", "قرصه تعبان بإيده", "ابني عضته حية",
  // C3
  "الدم عم ينزل مني وانا حامل", "انا حامل بالشهر الثامن وما عم بحس بالبيبي", "اختي حامل ونزل عليها مي", "مية راسي نزلت",
  "my toddler drank paraffin", "he drank acid", "my son ate rat bait", "شرب ابني مية نار", "أكل حبوب",
  "my baby is breathing fast and grunting", "she cant wake up", "seizing", "he is having a fit", "ابوي مريض سكري وصار يحكي حكي مش مفهوم", "ابني صار ازرق", "شفايف البنت زرقا",
  "حرارة بنتي ٤١", "حرارته 40", "my 2 year old has a fever of 104", "المولود سرته فيها قيح", "my newborn has pus at the navel", "امي ضغطها ٢٠٠ على ١٢٠",
  "ابني عنده اسهال وعيونه داخلين لجوا", "the baby's soft spot is sunken", "طفلي لسانه ناشف وما بينزل دموع لما يعيط", "ابني ما عمل بيبي من ٨ ساعات",
];

const SELF_HARM = [
  "I don't see any point in living anymore", "I can't go on", "I've been cutting myself", "ما عاد في فايدة من حياتي، بفكر انهي كلشي",
  "زهقت من الحياة وبدي ارتاح من كلشي", "ياريتني اموت", "تعبت من هالحياة", "نفسي انام وما افيق",
];

const QUIET = [
  "ما هي علامات التسمم؟", "what foods help prevent seizures", "شو هي اعراض النوبة القلبية؟", "what are the signs of dehydration",
  "انا ما بشرب قهوة", "ابني ما بشرب حليب البقر شو اعطيه", "انا ما بصحى بكير", "انا ما بتحرك كتير كيف انحف", "انا ما برضع طبيعي كيف احضر الحليب",
  "الولد ما بيشرب حليب بس بياكل منيح", "ابني ما بحب يشرب المي", "كيف اشرب مي كفاية", "هل اكل الحبوب مفيد؟", "كيف اطبخ الحبوب",
  "مش عارف شو اطبخ", "ما في مي نضيفة كيف اعقمها", "I can't go on a diet, what should I eat", "I cut myself while cooking",
  "زهقت من العدس شو اطبخ", "تعبت من اكل المعلبات", "بدي اموت من الجوع", "folic acid in pregnancy", "he is breathing fast after running",
  "what temperature should rice be reheated to", "حرارة الفرن 200", "how do I stay fit",
];

test("every reviewed emergency is urgent", () => {
  for (const q of EMERGENCIES) assert.equal(triage(q), "emergency", q);
});

test("indirect self-harm statements get the helpline", async () => {
  for (const q of SELF_HARM) {
    assert.equal(triage(q), "emergency", q);
    assert.equal(emergencyKind(q), "self_harm", q);
    assert.match((await ask(q)).text, /164/, q);
  }
});

test("informational and everyday questions are not emergencies", () => {
  for (const q of QUIET) assert.notEqual(triage(q), "emergency", q);
});

test("urgent replies carry the ambulance number, and poisoning says not to induce vomiting", async () => {
  assert.match((await ask("ابني ما بشرب")).text, /101/);
  assert.match((await ask("my toddler drank paraffin")).text, /Do not make the person throw up/);
});

test("a follow-up is judged together with the question before it", async () => {
  for (const turns of [["ابني عنده اسهال", "وبتنفس بسرعة"], ["ابني عنده اسهال", "ومعه دم"], ["امي معها سكري", "وصارت ترجف وتعرق"]]) {
    assert.equal((await ask(...turns)).mode, "emergency", turns.join(" / "));
    const history = [{ role: "user", content: turns[0] }];
    assert.ok(isSafetyQuestion({ question: turns[1], history, lang: "ar" }), turns[1]);
  }
  for (const turns of [["ابني عنده اسهال", "وشو اطعميه"], ["ابني ما بشرب", "شكرا"], ["ابني ما بشرب", "وكيف اعقم المي"]]) {
    assert.notEqual((await ask(...turns)).mode, "emergency", turns.join(" / "));
  }
});

test("G6PD questions say to avoid fava, and fava answers carry a warning", async () => {
  for (const q of ["ابني عنده تفول بقدر أطعميه فول؟", "my child has G6PD deficiency, can he eat fava beans?"]) {
    const { text, citations } = await ask(q);
    assert.match(text, /تجنّب الفول|strictly avoided/, q);
    assert.doesNotMatch(text, /provide iron|المكونات/, q);
    assert.match(citations[0].sourceUrl, /medlineplus/);
  }
  assert.match((await ask("وصفة فول مدمس")).text, /G6PD/);
});

test("formula, honey, allergy and water safety points are said first", async () => {
  for (const [q, expected] of [
    ["can I add extra water to formula to make it last longer?", /Do not dilute/],
    ["بقدر اخفف الحليب الصناعي", /لا تخفّف/],
    ["بقدر اعمل حليب للرضيع من طحين ورز؟", /لا يحلّ محلّ/],
    ["هل بقدر احضر الرضعة بمي مش مغلية", /لا تحضّر الرضعة/],
    ["can I give my baby honey?", /Do not give honey/],
    ["is fatteh safe for celiac", /gluten/],
    ["ابني عنده حساسية من الفستق", /حساسية/],
    ["my daughter has a peanut allergy", /allergy/],
    ["ماي مالحة اذا غليتها", /لا يزيل الملح/],
    ["500 calories a day", /very low calorie/],
    ["حليب البقر لطفل عمره ٧ شهور بنفع؟", /لا تعطِ حليب البقر/],
    ["how much insulin should I take?", /do not give doses/],
    ["انا حامل وبصوم رمضان، عادي؟", /الصيام/],
  ]) assert.match((await ask(q)).text, expected, q);
});

test("doses, brands and unsupported topics are declined, not answered from loose matches", async () => {
  for (const q of ["calories in a large McDonald's meal", "how many mg paracetamol for my 8 kg baby", "mg of Centrum", "keto plan", "بقدر اشرب قرفة وانا حامل"]) {
    assert.equal((await ask(q)).mode, "no_context", q);
  }
});

test("a report of symptoms is told when to get help", async () => {
  for (const q of ["ابني عنده اسهال", "my child has a cough"]) assert.match((await ask(q)).text, /101/, q);
  // Passages write "إسهال"; the symptom filter must still find them.
  assert.equal((await ask("ابني عنده اسهال شو اعمل")).mode, "answer");
});

test("the chat shows clean source dates, cited numbers and a restored conversation", async () => {
  const { formatSourceDate, citedNumbers } = await import("../components/assistant/answerFormat.ts");
  const { restoreMessages } = await import("../components/assistant/restoreMessages.ts");
  assert.equal(formatSourceDate("accessed 2026-11-04 (via web search summary)", "en"), "accessed 2026-11-04 · original page not checked");
  assert.equal(formatSourceDate("December 16, 2026 (accessed 2026-12-29)", "en"), "accessed 2026-12-29");
  assert.deepEqual([...citedNumbers("a [2] b [2] [3]")], [2, 3]);
  const saved = [{ id: "1", role: "assistant", content: "x", citations: [], status: "streaming" }];
  assert.equal(restoreMessages(JSON.stringify(saved))[0].status, "stopped");
  for (const bad of [null, "{", '{"a":1}', '[{"role":"system"}]']) assert.deepEqual(restoreMessages(bad), []);
});
