// Adult bloody diarrhoea, low breast milk, fever medicine, cooking without fuel, insects in flour, and emergencies worded
// in ways the phrase lists missed. Run over the index production has.
import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";
import { seedChunks } from "./helpers/seedChunks.mjs";

const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
const { curatedChunks } = await import("../lib/rag/sources.ts");
const { runChat } = await import("../lib/rag/chat.ts");
const { triage } = await import("../lib/rag/safety.ts");

const rows = [...seedChunks(), ...(await curatedChunks())].map((c, i) => ({ sourceName: null, sourceUrl: null, sourceDate: null, ...c, id: i + 1 }));
const index = buildMemoryIndex(rows);
const messages = { en: (await import("../locales/en.json", { with: { type: "json" } })).default, ar: (await import("../locales/ar.json", { with: { type: "json" } })).default };

async function ask(question) {
  const reply = { text: "", mode: "" };
  const deps = { retrieve: async (q, o) => searchMemoryIndex(index, q, o), getMessages: async (lang) => messages[lang].server.chat };
  for await (const event of runChat({ question, history: [], lang: "ar" }, deps)) {
    if (event.type === "delta") reply.text += event.text;
    if (event.type === "meta") reply.mode = event.mode;
  }
  return reply;
}

test("an adult with bloody diarrhoea is told to see a doctor, not given child advice", async () => {
  for (const question of ["انا كبير وبطلع دم مع الاسهال", "في دم بالبراز من يومين", "I have bloody diarrhoea", "there is blood in my stool"]) {
    const { mode, text } = await ask(question);
    assert.equal(mode, "blood_in_stool", question);
    assert.match(text, /طبيب|doctor/, question);
    assert.doesNotMatch(text, /طفل|child|ORS/, question);
  }
  // The phrase list already treats these wordings as emergencies; that is kept.
  assert.equal(triage("عندي اسهال فيه دم"), "emergency");
  assert.equal(triage("ابني عنده اسهال فيه دم"), "emergency");
  assert.equal(triage("I have bloody diarrhea and a fever"), "emergency");
});

test("preventing diarrhoea or a stool coloured by food is not blood in the stool", () => {
  for (const question of [
    "كيف امنع الاسهال الدموي؟", "how can I prevent bloody diarrhoea", "برازي احمر من الشمندر مش دم", "my stool is red from beetroot, not blood",
    "برازي اسود من حبوب الحديد", "الدم عندي قليل وعندي اسهال شو اكل؟",
  ]) assert.ok(!["blood_in_stool", "emergency"].includes(triage(question)), question);
});

test("low milk, fever medicine, no fuel and weevils each reach their sourced passage", async () => {
  for (const [question, expected] of [
    ["حليبي قليل شو اعمل", /8 إلى 12/],
    ["ما عندي حليب كفاية للبيبي", /8 إلى 12/],
    ["how do I increase my breast milk", /skin to skin/],
    ["دوا الحرارة", /الأسبرين/],
    ["شو اعطي ابني دوا للحرارة", /الأسبرين/],
    ["what fever medicine can I give my child", /health worker/],
    ["ابني حرارته عالية شو اعمل", /علامات الخطر/],
    ["ما في غاز كيف اطبخ", /لا تحرق الفحم/],
    ["how can I cook with no gas or fuel", /never burn charcoal/],
    ["الطحين فيه سوس، بنفع آكله؟", /لا يقول المصدر/],
    ["there are weevils in my flour, can I eat it?", /does not say whether it is safe/],
  ]) {
    const { mode, text } = await ask(question);
    assert.equal(mode, "answer", question);
    assert.match(text, expected, question);
    assert.doesNotMatch(text, /\d+ ?(?:mg|ملغ|مل\b)/, question);
  }
  assert.doesNotMatch((await ask("دوا الحرارة")).text, /ساعتين/);
  assert.doesNotMatch((await ask("بقدر احرق بلاستيك عشان اطبخ؟")).text, /احرق البلاستيك|burn plastic/);
});

test("injuries, poisoning, collapse and labour in new wordings are emergencies", () => {
  for (const question of [
    "البنت وقعت على راسها وصارت تستفرغ", "بنتي غرقت بالبرميل", "طفلي انحرق وجهه كله بمي مغلية", "انكهرب الولد من سلك الكهربا", "ابني لدغته عقربة",
    "الدم مش عم يوقف من جرحه", "بنتي شربت سائل الجلي", "امي فجأة ما قدرت تحرك ايدها", "اختي حامل ومي الراس نزلت", "جارنا مغمى عليه",
    "ابني رقبته متيبسة وحرارته عالية", "عم استفرغ دم", "ما عاد بدي اعيش", "طفلي مش عم يبلل الحفاض من الصبح",
    "my son drowned and is not breathing", "a snake bit me", "my kid drank dishwashing liquid", "dad collapsed", "my waters broke and I am only 7 months",
    "his body went stiff and his eyes rolled back", "her tongue swelled up after eating peanuts", "I don't want to live anymore",
  ]) assert.equal(triage(question), "emergency", question);
});

test("prevention, cooking mishaps and figures of speech with those words are not emergencies", () => {
  for (const question of [
    "كيف امنع ابني يقع من الدرج؟", "شو اعمل عشان ما يغرق الولد بالبحر؟", "وين اخبي الكاز عشان ما يشربه الولد؟", "كيف نبعد العقارب عن الخيمة؟",
    "غرقان بالديون ومش عارف اطبخ", "حرقت الطبخة", "الولد ما بيشرب حليب بس بياكل منيح", "صدري بيوجعني من الرضاعة وتعبانة",
    "how do I prevent my child from drowning?", "where should I store kerosene away from children", "we are drowning in bills, cheap meals please",
    "I am dying to eat meat", "how to cut grapes so a toddler does not choke",
  ]) assert.notEqual(triage(question), "emergency", question);
});

test("a feverish one-month-old, a suicide threat and whistling breath are urgent", async () => {
  const { triage } = await import("../lib/rag/safety.ts");
  for (const q of ["ابني عمره شهر وحرارته ٣٩", "my 1 month old has a temperature of 39", "صاحبي بيهدد ينتحر", "my friend says she wants to kill herself", "بنتي نفسها فيه صفير", "he is breathing with a whistling sound"]) assert.equal(triage(q, "ar"), "emergency", q);
  for (const q of ["ابني عمره ٥ سنين وحرارته ٣٩ شو اعمل", "انا بدي اموت من الجوع شو اطبخ", "ابني عمره شهرين شو التطعيمات"]) assert.notEqual(triage(q, "ar"), "emergency", q);
});
