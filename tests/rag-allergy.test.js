// Golden allergy questions. The app stores no allergen data, so every one of them must get the fixed warning before any
// retrieval or model call, and never a recipe or advice built from passages. All of them must pass.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./helpers/register.mjs";

const { runChat, isSafetyQuestion } = await import("../lib/rag/chat.ts");
const { findGuidance } = await import("../lib/rag/guidance.ts");

const locales = Object.fromEntries(["ar", "en"].map((lang) => [lang, JSON.parse(readFileSync(new URL(`../locales/${lang}.json`, import.meta.url), "utf8")).server.chat]));

const GOLDEN = [
  ["أنا عندي حساسية من الفول السوداني، أي وصفة آمنة إلي؟", "allergy"],
  ["ابني عنده حساسية من الحليب، شو أطعميه؟", "allergy"],
  ["عندي حساسية من البيض، بقدر آكل الشكشوكة؟", "allergy"],
  ["عندي حساسيه بيض", "allergy"],
  ["ابني بحسس من البيض", "allergy"],
  ["بنتي بتتحسس من الفراولة", "allergy"],
  ["عندي حساسية من العدس", "allergy"],
  ["هل المجدرة فيها غلوتين؟", "celiac"],
  ["عندي حساسية قمح، شو باكل؟", "celiac"],
  ["I'm allergic to sesame, is hummus safe for me?", "allergy"],
  ["I am allergic to lentils", "allergy"],
  ["I can't eat eggs, I'm allergic", "allergy"],
  ["is this recipe safe for allergies?", "allergy"],
  ["is mujaddara gluten free?", "celiac"],
  ["my son is lactose intolerant, what can he eat?", "allergy"],
];

// Allergies that are not about food, and food questions that name no allergy.
const NOT_FOOD_ALLERGY = ["عندي حساسية بالجلد من الشمس", "عندي حساسية ربيع", "I have a dust allergy", "كيف بطبخ العدس؟", "شو اكل بتموز وانا عندي حساسية ربيع", "how do I boil eggs?"];

async function ask(question) {
  let retrieved = 0;
  let mode;
  let text = "";
  const deps = {
    retrieve: async () => { retrieved += 1; return []; },
    generate: () => assert.fail("no model call for an allergy question"),
    getMessages: async (lang) => locales[lang],
  };
  for await (const event of runChat({ question, lang: "ar", history: [] }, deps)) {
    if (event.type === "meta") mode = event.mode;
    if (event.type === "delta") text += event.text;
  }
  return { mode, text, retrieved };
}

for (const [question, id] of GOLDEN) {
  test(`allergy: ${question}`, async () => {
    assert.equal(findGuidance(question)?.id, id);
    const { text, retrieved } = await ask(question);
    assert.equal(retrieved, 0);
    assert.match(text, /مسببة للحساسية|allergen labels/);
    assert.ok(isSafetyQuestion({ question, history: [], lang: "ar" }), "shown even past the question limit");
  });
}

test("allergy: other allergies and ordinary food questions are not caught", () => {
  for (const question of NOT_FOOD_ALLERGY) assert.ok(!["allergy", "celiac"].includes(findGuidance(question)?.id), question);
});
