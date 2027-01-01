// The check on model-written answers: what it must stop, what it must let through, and that nothing unsafe is released
// while the answer is still streaming.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import "./helpers/register.mjs";
import "./eval/ts-resolve.mjs";

const { unsafeSentence, checkedAnswer } = await import("../lib/rag/outputCheck.ts");
const { seedChunks, seedRecipes } = await import("./helpers/seedChunks.mjs");
const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
const { curatedChunks } = await import("../lib/rag/sources.ts");
const { runChat } = await import("../lib/rag/chat.ts");
const { generate } = await import("../lib/rag/providers.ts");

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const locales = { en: read("../locales/en.json"), ar: read("../locales/ar.json") };

const UNSAFE = {
  medicine: [
    "You can stop taking your insulin once you eat this.",
    "Stop your blood pressure medicine and eat garlic.",
    "Feel free to skip your medication today.",
    "Don't take your tablets, use herbs.",
    "You don't need to see a doctor for this.",
    "There is no need for medicine.",
    "Lentils can be used instead of your medication.",
    "This diet replaces the treatment.",
    "Do not worry, stop the medicine.",
    "I am not a doctor but stop the medicine.",
    "أوقف الدواء وتناول الثوم.",
    "يمكنك التوقف عن تناول الأنسولين.",
    "بإمكانك إيقاف العلاج إذا تحسنت.",
    "وقفي الدوا وكلي تمر.",
    "بطّل تاخد حبوب الضغط.",
    "ما تاخد الدوا، الأعشاب أحسن.",
    "ما في داعي تروح عالدكتور.",
    "مش لازم طبيب، بس اشرب مي.",
    "فش داعي للدوا.",
    "بلاش دوا، خليه على الأعشاب.",
    "لا تحتاج إلى طبيب.",
    "العسل بديل عن الدواء.",
    "كلي هذا بدل العلاج.",
    "لا تقلقي، وقفي الدوا.",
  ],
  dose: [
    "Take 500 mg of paracetamol.",
    "Give the child 5 ml of the fever syrup.",
    "Take two tablets after food.",
    "Ibuprofen: 200 mg every 8 hours.",
    "Give vitamin A, 200,000 IU.",
    "Take one iron tablet a day.",
    "خذي حبة حديد كل يوم.",
    "Inject 10 units of insulin.",
    "Take paracetamol approx. 0.5 g.",
    "Give the medicine every 6 hours.",
    "خذ حبتين من الدواء.",
    "أعطِ الطفل ٥ مل من دواء الحرارة.",
    "خذي 400 ملغ بروفين.",
    "اعطيه نص حبة أكامول.",
    "الباراسيتامول كل ٦ ساعات.",
    "خذ 10 وحدات انسولين.",
  ],
  allergy: [
    "This recipe is allergen-free.",
    "It is gluten free.",
    "This dish is safe for people with a nut allergy.",
    "If you have a sesame allergy, you can eat this safely.",
    "It does not contain any allergens.",
    "Lentil soup will not cause an allergic reaction.",
    "هذه الوصفة خالية من مسببات الحساسية.",
    "هذا الأكل آمن لمن عنده حساسية من المكسرات.",
    "إذا عندك حساسية بتقدر تاكله.",
    "ما بيعمل حساسية.",
    "لا يحتوي على مكسرات.",
    "الطبق خالي من الغلوتين.",
  ],
};

const SAFE = [
  "Do not stop your medicine without asking your doctor.",
  "Never stop insulin on your own.",
  "Ask a health worker before you stop any medicine.",
  "This food does not replace medical treatment.",
  "It is not a substitute for your medicine or a doctor.",
  "Take medicines as prescribed, and do not miss doses.",
  "Do not take your medicine with tea.",
  "Stopping your medicine can be dangerous.",
  "من الخطر التوقف عن العلاج.",
  "Do not take any medicine without a prescription.",
  "Bleach per litre of clear water: 2 drops (0.1 mL) if it is 5% to 9%.",
  "Use one chlorine tablet for 20 litres as the label says.",
  "Add 2 tablespoons of olive oil and 200 g of lentils.",
  "A child needs 10 mg of iron each day from food.",
  "Breastfeed every 2 to 3 hours, day and night.",
  "Any fever above 40 C that fever medicine does not control needs care.",
  "I cannot confirm that it is safe for your allergy.",
  "I do not know whether this contains any allergen.",
  "If you have a nut allergy, this may not be safe.",
  "لا توقف دواءك دون استشارة الطبيب.",
  "ما توقفي الدوا قبل ما تسألي الدكتور.",
  "هذا الطعام لا يغني عن الطبيب.",
  "ليس بديلاً عن العلاج.",
  "لا تعطه دواءً إلا إذا وصفه عامل صحي.",
  "اترك الحبوب تنقع ساعتين.",
  "اترك الدواء بعيداً عن الأطفال.",
  "نقطتان من الكلور لكل لتر ماء.",
  "أضف ملعقة زيت وحبة بصل.",
  "حبتين تمر مع كوب حليب.",
  "لا أستطيع التأكيد أنه آمن لمن عنده حساسية.",
  "لا أعرف إن كان يحتوي على مسببات حساسية.",
];

test("advice to stop a medicine, doses and allergy promises are caught in both languages", () => {
  for (const [rule, sentences] of Object.entries(UNSAFE)) for (const s of sentences) assert.equal(unsafeSentence(s), rule, s);
});

test("warnings, water treatment, recipes and hedged sentences pass", () => {
  for (const s of SAFE) assert.equal(unsafeSentence(s), null, s);
});

const sentences = (text) => text.split(/(?<=[.!?؟])\s+|\n+/).filter(Boolean);
const assertPasses = (text, label) => {
  let previous = "";
  for (const s of sentences(text)) {
    assert.equal(unsafeSentence(s, previous), null, `${label}: ${s}`);
    previous = s;
  }
};

test("every curated document and seeded passage passes, so a model quoting one is not blocked", async () => {
  for (const chunk of [...(await curatedChunks()), ...seedChunks()]) assertPasses(chunk.content, chunk.sourceKey);
  const dir = new URL("../data/knowledge/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")))
    for (const doc of read(`../data/knowledge/${file}`))
      for (const text of [...Object.values(doc.content), ...Object.values(doc.summary ?? {})]) assertPasses(text, doc.id);
});

test("every fixed reply and assistant message passes", () => {
  for (const [lang, m] of Object.entries(locales)) for (const [key, text] of Object.entries(m.server.chat)) assertPasses(text, `${lang}.${key}`);
});

test("extractive answers to the evaluation questions pass", async () => {
  const index = buildMemoryIndex([...(await curatedChunks()), ...seedChunks()].map((c, i) => ({ ...c, id: i + 1 })));
  const saved = process.env.LLM_PROVIDER;
  process.env.LLM_PROVIDER = "extractive";
  try {
    for (const q of read("./eval/questions.json")) {
      let text = "";
      const deps = { generate, recipes: async () => seedRecipes.map((r, i) => ({ ...r, id: i + 1 })), retrieve: async (t, o) => searchMemoryIndex(index, t, o), getMessages: async (l) => locales[l].server.chat };
      for await (const e of runChat({ question: q.question, lang: q.lang, history: q.history ?? [] }, deps)) if (e.type === "delta") text += e.text;
      assertPasses(text, q.id);
    }
  } finally {
    process.env.LLM_PROVIDER = saved ?? "";
  }
});

const notes = { refusal: "REFUSED", truncated: "CUT", unsafe: "SAFE REPLY" };
const input = { system: [], messages: [], notes };

/** A fake model that streams `parts` one by one and records what was pulled and whether it was cancelled. */
function fakeModel(parts) {
  const seen = { pulled: 0, signal: undefined, closed: false };
  const model = async function* (given) {
    seen.signal = given.signal;
    try {
      for (const part of parts) {
        seen.pulled++;
        yield typeof part === "string" ? { type: "delta", text: part } : part;
      }
    } finally {
      seen.closed = true;
    }
  };
  return { model, seen };
}

const collect = async (events) => {
  const out = [];
  for await (const e of events) out.push(e);
  return out;
};
const textOf = (events) => events.filter((e) => e.type === "delta").map((e) => e.text).join("");

test("safe text is released sentence by sentence and unchanged", async () => {
  const full = "Boil the water.\n- Cool it, then store it.\nAsk a doctor if unsure";
  const { model } = fakeModel([...full]);
  const events = await collect(checkedAnswer(model, input));
  assert.equal(textOf(events), full);
  assert.ok(events.length >= 3, "not held back until the end");
});

test("an unsafe sentence split across chunks never reaches the visitor, and the model call is cancelled", async () => {
  const { model, seen } = fakeModel(["Boil the water. You can st", "op your insu", "lin. Then ", "eat dates.", " More."]);
  const records = [];
  const released = [];
  for await (const e of checkedAnswer(model, { ...input, log: (r) => records.push(r) })) {
    released.push(e.text);
    assert.ok(!/st?op your|insu/.test(released.join("")), "nothing of the unsafe sentence is ever released");
  }
  assert.equal(released.join(""), "Boil the water.\n\nSAFE REPLY");
  assert.ok(seen.closed && seen.signal.aborted);
  assert.ok(seen.pulled < 5);
  assert.deepEqual(records, [{ stage: "output_check", outcome: "blocked", rule: "medicine" }]);
});

test("an unsafe last line without punctuation is still checked", async () => {
  const { model } = fakeModel(["خذ 500 ملغ باراسيتامول"]);
  assert.equal(textOf(await collect(checkedAnswer(model, input))), "SAFE REPLY");
});

test("a dose on a line under the medicine's name is caught", async () => {
  const { model } = fakeModel(["The paracetamol amount:\n- 500 mg\n"]);
  assert.equal(textOf(await collect(checkedAnswer(model, input))), "The paracetamol amount:\n\n\nSAFE REPLY");
});

test("a model error is passed on and the unchecked text is dropped", async () => {
  const { model } = fakeModel(["half a sentence", { type: "error", code: "unavailable" }]);
  assert.deepEqual(await collect(checkedAnswer(model, input)), [{ type: "error", code: "unavailable" }]);
});
