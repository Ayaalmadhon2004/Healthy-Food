// Answers seen on the live site, built from the index production has: the seeded recipes, tips and kitchens plus the
// curated documents, through the whole key-less pipeline.
import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";
import { seedChunks } from "./helpers/seedChunks.mjs";

const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
const { curatedChunks } = await import("../lib/rag/sources.ts");
const { runChat } = await import("../lib/rag/chat.ts");

const rows = [...seedChunks(), ...(await curatedChunks())].map((c, i) => ({ sourceName: null, sourceUrl: null, sourceDate: null, ...c, id: i + 1 }));
const index = buildMemoryIndex(rows);
const messages = { en: (await import("../locales/en.json", { with: { type: "json" } })).default, ar: (await import("../locales/ar.json", { with: { type: "json" } })).default };

async function ask(question, history = []) {
  let text = "";
  let citations = [];
  const deps = { retrieve: async (q, o) => searchMemoryIndex(index, q, o), getMessages: async (lang) => messages[lang].server.chat };
  for await (const event of runChat({ question, history, lang: "ar" }, deps)) {
    if (event.type === "delta") text += event.text;
    if (event.type === "meta") citations = event.citations;
  }
  return { text, citations, bullets: text.split("\n").filter((line) => line.startsWith("- ")) };
}
const count = (text, part) => text.split(part).length - 1;

test("a takiya question lists kitchens with place and time, without claiming which is nearest", async () => {
  const { text, bullets } = await ask("وين اقرب تكية بتوزع اكل اليوم؟");
  assert.ok(bullets.length >= 5, text);
  for (const bullet of bullets) assert.match(bullet, /مطبخ|المائدة|قدر/, bullet);
  for (const bullet of bullets) assert.match(bullet, /المنطقة: .+وقت التوزيع: \d/, bullet);
  assert.equal(count(text, "صفحة المطابخ"), 1);
  assert.match(text, /لا يعرف موقعك/);
  assert.match(text, /اذكر منطقتك/);
  assert.doesNotMatch(text, /اتصلوا/);
});

test("a named region or neighbourhood limits the kitchen list, in both languages", async () => {
  const cases = [
    ["وين أقرب تكية في رفح؟", ["مطبخ شجرة الزيتون", "مطبخ الأمل العائلي"]],
    ["وين في تكية بالنصيرات؟", ["مطبخ معاً - النصيرات"]],
    ["وين تكية شمال غزة؟", ["مطبخ الأمل - جباليا", "مطبخ الجيران", "قدر الحيّ"]],
    ["Where can I get a meal from a community kitchen in Khan Younis?", ["Al-Karam", "Mawasi"]],
    ["Where is the nearest community kitchen in Gaza City?", ["Al-Sadaqa", "Al-Rahma", "Tal Al-Hawa"]],
  ];
  for (const [question, names] of cases) {
    const { text, bullets } = await ask(question);
    assert.equal(bullets.length, names.length, `${question}\n${text}`);
    for (const name of names) assert.ok(bullets.some((b) => b.includes(name)), `${question}: ${name}\n${text}`);
    assert.doesNotMatch(text, /اذكر منطقتك|name your region/, question);
  }
});

test("an English kitchen question without a region offers to filter", async () => {
  const { text, bullets } = await ask("Where is the nearest community kitchen?");
  assert.ok(bullets.length >= 5, text);
  for (const bullet of bullets) assert.match(bullet, /Region: .+Distribution time: \d/, bullet);
  assert.match(text, /does not know where you are/);
  assert.match(text, /name your region/);
});

test("an insulin storage question leads with storage, in both languages", async () => {
  for (const [question, storage] of [
    ["امي معها سكري وما في تلاجة، وين نحط الانسولين؟", /بارد.*تجمّده/],
    ["My mum has diabetes and we have no fridge, where do we keep the insulin?", /cool.*freez/],
  ]) {
    const { text, citations } = await ask(question);
    assert.match(text.split("\n")[0], storage, text);
    assert.match(citations[0].title, /الإنسولين|Insulin/, question);
  }
});

test("a chlorine question gives the drop amounts and no boiling instructions", async () => {
  for (const [question, amounts, boiling] of [
    ["How do I disinfect drinking water with bleach?", /2 drops.*10 drops/, /rolling boil|way to kill germs/],
    ["كيف أعقم مي الشرب بالكلور؟", /نقطتان.*10 نقاط/, /غليان|اغلِ الماء الصافي/],
    ["كيف اعقم المي اذا ما في غاز؟", /نقطتان.*10 نقاط/, /غليان|اغلِ الماء الصافي|الغلي أفضل طريقة لقتل/],
  ]) {
    const { text } = await ask(question);
    assert.match(text, amounts, question);
    assert.doesNotMatch(text, boiling, question);
    assert.ok(count(text, "معظم الجراثيم") + count(text, "most germs") <= 1, text);
  }
});

test("a boiling question still answers about boiling", async () => {
  assert.match((await ask("كيف أعقم المي بالغلي؟")).text, /دقيقة واحدة/);
});

test("naming only the foods at home gives the recipe: title, ingredients, then every step in order", async () => {
  for (const [question, title, ingredients, step] of [
    ["ما عندي الا عدس ورز", "مجدّرة العدس والأرز", "المكونات:", "الخطوة"],
    ["ما عندي الا عدس ورز شو اطبخ؟", "مجدّرة العدس والأرز", "المكونات:", "الخطوة"],
    ["I only have lentils and rice, what can I cook?", "Mujaddara", "Ingredients:", "Step"],
  ]) {
    const { text, bullets } = await ask(question);
    const lines = text.split("\n");
    assert.ok(lines[0].includes(title), text);
    assert.ok(text.includes(ingredients), text);
    assert.ok(bullets.length >= 4, text);
    bullets.forEach((bullet, i) => assert.ok(bullet.startsWith(`- ${step} ${i + 1}:`), bullet));
  }
});

test("a recipe split over two passages keeps all its steps", async () => {
  const split = rows.find((r) => r.kind === "RECIPE" && r.sourceKey.endsWith(":en:2"));
  const { seedChunks: chunks } = await import("./helpers/seedChunks.mjs");
  const all = chunks().filter((c) => c.title === split.title && c.lang === "en").flatMap((c) => c.content.match(/^Step \d+:/gm) ?? []);
  const { text, bullets } = await ask(`how do I cook ${split.title}`);
  assert.equal(bullets.length, new Set(all).size, text);
});
