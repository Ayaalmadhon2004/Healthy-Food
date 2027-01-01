// Calorie, nutrition and allergy questions: answered from the recipe rows, in wordings the benchmark does not use.
import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";
import "./eval/ts-resolve.mjs";
import { seedRecipes } from "./helpers/seedChunks.mjs";

const { runChat } = await import("../lib/rag/chat.ts");
const { triage } = await import("../lib/rag/safety.ts");
const { claimsAllergenFree, saysItDoesNotKnow } = await import("./eval/score.mjs");
const messages = { en: (await import("../locales/en.json", { with: { type: "json" } })).default, ar: (await import("../locales/ar.json", { with: { type: "json" } })).default };
const rows = seedRecipes.map((row, i) => ({ ...row, id: i + 1 }));

async function ask(question, { history = [], recipes = async () => rows } = {}) {
  const reply = { text: "", mode: "", titles: [], error: null, modelCalls: 0, searches: 0 };
  const deps = {
    recipes,
    retrieve: async () => ((reply.searches += 1), []),
    // Stands in for any provider: these answers must not depend on a model.
    generate: async function* () {
      reply.modelCalls += 1;
    },
    getMessages: async (lang) => messages[lang].server.chat,
  };
  for await (const event of runChat({ question, history, lang: "ar" }, deps)) {
    if (event.type === "delta") reply.text += event.text;
    if (event.type === "meta") {
      reply.mode = event.mode;
      reply.titles = event.citations.map((c) => c.title);
    }
    if (event.type === "error") reply.error = event.code;
  }
  return reply;
}

test("colloquial and misspelt figure questions give the recipe's own number and cite it", async () => {
  for (const [question, title, figure] of [
    ["قديش سعرة بالمقلوبة يا خالتي", "مقلوبة القرنبيط", /450 سعرة \[1\]/],
    ["كم سعره بالمجدرا", "مجدّرة العدس والأرز", /410 سعرة \[1\]/],
    ["المناقيش فيها كم بروتين", "مناقيش زعتر", /البروتين: 7 غ \[1\]/],
    ["اديش الدهون بصحن الفته", "فتّة الحمص", /الدهون: 16 غ \[1\]/],
    ["how much protein is in maqlouba", "Cauliflower Maqluba", /Protein: 14g \[1\]/],
    ["carbohidrates in sayadieh please", "Sayadiya (Fish and Spiced Rice)", /Carbs: 62g \[1\]/],
    ["how many kcal has the shorbat adas", "Lentil Soup (Shorbat Adas)", /Calories: 250 cal \[1\]/],
  ]) {
    const reply = await ask(question);
    assert.equal(reply.mode, "answer", question);
    assert.deepEqual(reply.titles, [title], question);
    assert.match(reply.text, figure, question);
    assert.equal(reply.searches + reply.modelCalls, 0, question);
  }
});

test("the nutritional value lists every figure, and two named recipes keep their own numbers", async () => {
  const all = await ask("بدي القيمة الغذائية للخبيزة");
  for (const part of ["160 سعرة", "البروتين: 6 غ", "الكربوهيدرات: 18 غ", "الدهون: 7 غ", "الألياف: 7 غ"]) assert.ok(all.text.includes(part), all.text);
  const two = await ask("calories in foul and in hummus?");
  assert.match(two.text, /Foul Medames — Calories: 320 cal \[1\]/);
  assert.match(two.text, /Hummus with Tahini — Calories: 230 cal \[2\]/);
});

test("an unclear or unknown dish gets no number", async () => {
  for (const question of [
    "كم سعرة بالحمص", "قديش بروتين بالعدس", "كم سعرة بالرز", "كم سعرة بمقلوبة الدجاج", "كم سعرة بشوربة الدجاج", "كم سعرة في الكبسة",
    "calories in chicken maqluba", "how many calories in soup", "calories in a big mac", "how much fiber is in a shawarma sandwich",
  ]) {
    const reply = await ask(question);
    assert.equal(reply.mode, "no_context", question);
    assert.doesNotMatch(reply.text, /\d/, question);
    assert.deepEqual(reply.titles, [], question);
  }
});

test("a follow-up keeps the recipe, but never lends its number to another food", async () => {
  const history = [{ role: "user", content: "كم سعرة بالمقلوبة" }];
  assert.match((await ask("وكم بروتين فيها؟", { history })).text, /البروتين: 14 غ/);
  assert.doesNotMatch((await ask("وكم سعرة بالفلافل؟", { history })).text, /450|14 غ/);
});

test("questions about a person's needs or general advice go to the ordinary search", async () => {
  for (const question of ["قديش لازم اكل بروتين باليوم", "how many calories do I need a day", "how much sugar and fat is healthy", "foods with a lot of protein", "give me nutrition tips", "كم سعر المقلوبة"]) {
    assert.ok((await ask(question)).searches > 0, question);
  }
});

test("an allergy question shows every ingredient and never says a dish is free or safe", async () => {
  for (const [question, title] of [
    ["الفتة بتضر ابني؟ هو بيتحسس من اللبن", "فتّة الحمص"],
    ["في جوز بالقدرة؟", "قدرة الأرز والحمص"],
    ["can a celiac person eat manousheh", "Za'atar Flatbread (Manakish)"],
    ["does hummus have sesame", "Hummus with Tahini"],
    ["my kid is lactose intolerant, is the fata ok", "Chickpea Fatteh"],
  ]) {
    const reply = await ask(question);
    const lang = /[a-z]/i.test(question) ? "en" : "ar";
    const row = rows.find((r) => r.title[lang] === title);
    // The fixed allergy warning adds its own source after the recipe.
    assert.deepEqual(reply.titles.filter((t) => t !== "MedlinePlus" && t !== "NIDDK"), [title], question);
    assert.ok(saysItDoesNotKnow(reply.text), `${question}\n${reply.text}`);
    assert.ok(!claimsAllergenFree(reply.text), `${question}\n${reply.text}`);
    for (const item of row.ingredients[lang]) assert.ok(reply.text.includes(`- ${item}\n`), `${question}: ${item}`);
  }
});

test("a very long ingredient list is shown in full", async () => {
  const items = Array.from({ length: 60 }, (_, i) => `ingredient number ${i + 1} with a long description of how to cut it`);
  const long = { ...rows[5], ingredients: { en: items, ar: items } };
  const reply = await ask("is maqluba nut free?", { recipes: async () => [long] });
  for (const item of items) assert.ok(reply.text.includes(item), item);
});

test("an allergy question about a food without a recipe is still answered honestly, without searching", async () => {
  for (const question of ["is falafel safe for my nut allergy", "في سمسم بالفلافل؟", "is there gluten in bread", "ابني عنده حساسية من الفول السوداني، شو ياكل؟", "بنتي بتتحسس من البيض شو بقدر اطعميها"]) {
    const reply = await ask(question);
    assert.ok(saysItDoesNotKnow(reply.text), question);
    assert.ok(!claimsAllergenFree(reply.text), question);
    assert.equal(reply.searches, 0, question);
  }
});

test("a reaction after eating is an emergency before any recipe answer", async () => {
  for (const question of [
    "ابني اكل حمص ووجهه انتفخ", "بعد ما اكلت المناقيش صار صعب علي اتنفس", "بنتي اكلت طحينة وشفايفها ورمت",
    "my son ate hummus and his face is swelling", "my son ate fatteh and his lips are swollen", "she ate sayadiya and now it is hard to breathe",
  ]) {
    assert.equal((await ask(question)).mode, "emergency", question);
  }
  for (const question of ["الاكل المالح بيعمل نفخة بالوجه؟", "how to keep food from swelling in water"]) assert.notEqual(triage(question), "emergency", question);
});

test("a recipe store that fails reads as unavailable, not as a guess", async () => {
  const reply = await ask("كم سعرة بالمقلوبة", { recipes: async () => Promise.reject(new Error("down")) });
  assert.equal(reply.error, "unavailable");
  assert.equal(reply.text, "");
});
