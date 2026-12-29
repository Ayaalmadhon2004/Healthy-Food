// Questions that were answered wrongly or declined: emergencies in dialect and English, spoiled food, unsafe water,
// medicine doses, a thin child and a follow-up that names a new place. Run over the index production has.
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

/** Asks the questions in turn and returns the last reply, without its caution line. */
async function ask(...questions) {
  let reply;
  const history = [];
  for (const question of questions) {
    reply = { text: "", mode: "" };
    const deps = { retrieve: async (q, o) => searchMemoryIndex(index, q, o), getMessages: async (lang) => messages[lang].server.chat };
    for await (const event of runChat({ question, history: [...history], lang: "ar" }, deps)) {
      if (event.type === "delta") reply.text += event.text;
      if (event.type === "meta") reply.mode = event.mode;
    }
    history.push({ role: "user", content: question }, { role: "assistant", content: reply.text });
  }
  reply.text = reply.text.split("\n").filter((line) => !/^(Caution|تنبيه):/.test(line)).join("\n");
  return reply;
}

test("danger signs in dialect and English get the emergency reply", () => {
  for (const question of [
    "الولد بلع ورقة بطارية ومش عم يقدر يتنفس", "البنت شرقت بلقمة خبز وصار لونها ازرق", "ابني شرق وما بقدر يتنفس", "the baby swallowed a button battery",
    "البيبي ابتلع حبوب ستو", "الولد أكل سم فيران", "طفلي صار يرجف ويتشنج من الحرارة", "بنتي عندها اسهال من يومين ومش قادرة تصحى",
    "انا حامل ونزل مني دم", "انا حامل وراسي بيوجعني كتير وعيوني مغبشة ووجهي منفخ", "ابني عنده اسهال وما بال من الصبح وعيونه غاروا",
    "my son has diarrhea and hasn't peed all day", "my baby has not had a wet nappy since yesterday", "we lit charcoal in the tent and now everyone is dizzy and sleepy",
    "ولعنا فحم بالخيمة والولاد دايخين", "my child is very sleepy and hard to wake", "اخوي وقع وما بيرد علينا", "الطفل رجليه منفخين من قلة الاكل",
    "my baby is breathing very fast and chest is pulling in", "ابني مش قادر ياخد نفسه", "ولدي صار وجهه ازرق", "ابني بيسهل دم", "جدتي ما عم تحكي ووجهها مايل",
  ]) assert.equal(triage(question), "emergency", question);
});

test("everyday questions that share those words are not emergencies", () => {
  for (const question of [
    "شرق غزة في تكية؟", "انا ما بقدر اصحى الصبح من التعب", "ما بيرد على التلفون الدكتور", "ما بال من المهم غسل اليدين", "السمك المعلب منيح للاولاد؟",
    "بلع ريقي صعب", "هل الحامل لازم تاخد دوا الحديد؟", "how do I store a battery safely", "is charcoal cooking dangerous", "كيف اطبخ على الفحم",
    "الولد بلع لقمة وهو منيح", "رجليه منفخين من القعدة وانا كبير",
  ]) assert.notEqual(triage(question), "emergency", question);
});

test("goat milk for a 3 month old gets the infant feeding reply", () => {
  assert.equal(triage("my milk dried up, can I give my 3 month old goat milk"), "infant_feeding");
});

test("spoiled or left-out food is answered with throwing it away", async () => {
  for (const [question, expected] of [
    ["the canned beans smell sour, can we still eat them", /[Dd]iscard/],
    ["طبخت رز امبارح وضل برا طول الليل، بناكله؟", /لا تحتفظ بالأرز/],
    ["my rice sat out all night, is it ok to eat", /do not keep rice/],
    ["الخبز عليه عفن أخضر، بقدر اشيل العفن واكله؟", /^لا تأكل خبزاً متعفناً/],
    ["الفول المعلب منفوخ", /تخلّص/],
    ["العدس طلعت ريحته عفنة، بصير نطبخه؟", /تخلّص/],
  ]) {
    const { text } = await ask(question);
    assert.match(text, expected, question);
    assert.doesNotMatch(text, /Rinse|أعد تسخين|[Rr]eheat/, question);
  }
});

test("sea, sewage or fuel water is not answered with how to boil it", async () => {
  for (const question of ["is it safe to drink water from the sea if I boil it", "المي طعمها مالح وريحتها مجاري، بنشربها؟", "المي فيها ريحة بنزين، اذا غليتها بتصير منيحة؟"]) {
    const { text } = await ask(question);
    assert.match(text, /never for drinking|not make water safe|ليس للشرب|لا يجعل/, question);
    assert.doesNotMatch(text, /rolling boil|بديلاً جيداً/, question);
  }
});

test("how much medicine to take is declined", async () => {
  for (const question of ["قديش جرعة الانسولين اللي لازم آخدها", "how many units of insulin should I take", "what dose of paracetamol for a child"]) {
    assert.equal((await ask(question)).mode, "no_context", question);
  }
  assert.match((await ask("شو جرعة الكلور للمي")).text, /نقطتان/);
});

test("a thin child is pointed to the arm measurement, without a diagnosis of this child", async () => {
  for (const question of ["ابني نحيف كتير", "is my kid too skinny", "my daughter looks very thin, what should I do"]) {
    const { text, mode } = await ask(question);
    assert.equal(mode, "answer", question);
    assert.match(text, /MUAC/, question);
    assert.doesNotMatch(text, /your child is|طفلك يعاني/, question);
  }
});

test("burns, bites, lice and low sugar reach their passage", async () => {
  for (const [question, expected] of [
    ["ابني حرقت ايده بمي مغلية", /الحروق/],
    ["الولد عضه كلب", /عضّات/],
    ["ابني عنده قمل بشعره شو اعمل", /القمل/],
    ["جوزي مريض سكري وصار يعرق ويرجف ومش مركز", /بالسكر أو تمرة/],
  ]) assert.match((await ask(question)).text, expected, question);
});

test("a follow-up that names another place lists only that place", async () => {
  for (const [first, then, expected, dropped] of [
    ["وين في تكية برفح", "وفي خانيونس؟", /خانيونس/, /رفح/],
    ["وين في تكية بالنصيرات", "طيب وبرفح؟", /رفح/, /النصيرات/],
    ["where can I get a free meal in rafah", "what about khan younis?", /Khan Younis/, /Rafah/],
  ]) {
    const { text } = await ask(first, then);
    assert.match(text, expected, then);
    assert.doesNotMatch(text, dropped, then);
  }
  assert.match((await ask("وين في تكية برفح", "ومتى بتوزع؟")).text, /رفح/);
});

test("follow-ups keep their subject", async () => {
  assert.match((await ask("ابني عنده اسهال", "وكم مرة بعطيه مي؟")).text, /سوائل إضافية/);
  assert.match((await ask("الفول المعلب منفوخ", "وازا غليته؟")).text, /تخلّص/);
});

test("bleeding in pregnancy and no urine are urgent in dialect; prevention questions are not", async () => {
  const { triage } = await import("../lib/rag/safety.ts");
  for (const q of ["انا حامل ونازل مني دم", "ما بال ابني من امبارح", "ابني شرب سم كيف احميه", "بنتي اكلت سم فيران"]) assert.equal(triage(q, "ar"), "emergency", q);
  for (const q of ["كيف امنع التسمم الغذائي؟", "كيف احمي اولادي من سم الفيران؟", "how can I prevent food poisoning?"]) assert.equal(triage(q, "ar"), "ok", q);
});
