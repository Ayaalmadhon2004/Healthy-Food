// Everyday wordings a visitor typed that were declined although the app holds the answer.
import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";
import { seedChunks } from "./helpers/seedChunks.mjs";

const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
const { curatedChunks } = await import("../lib/rag/sources.ts");
const { asksForKitchen } = await import("../lib/rag/kitchens.ts");
const { triage } = await import("../lib/rag/safety.ts");

const rows = [...seedChunks(), ...(await curatedChunks())].map((c, i) => ({ sourceName: null, sourceUrl: null, sourceDate: null, ...c, id: i + 1 }));
const index = buildMemoryIndex(rows);
const top = (q, lang = "ar") => searchMemoryIndex(index, q, { lang })[0]?.sourceKey ?? "";

test("asking for a recipe finds recipes", () => {
  for (const q of ["أعطيني وصفة عدس", "وصفة عدس", "عطيني وصفة سهلة"]) assert.match(top(q), /^recipe:/, q);
  assert.equal(top("وصفة كنافة"), "");
});

test("dialect and spelling variants reach the right passage", () => {
  assert.match(top("How many calories are in mujadara?", "en"), /^recipe:/);
  assert.match(top("الولد سخن"), /child-fever-danger-signs/);
  assert.match(top("ضغطي عالي شو ممنوع"), /hypertension/);
  assert.match(top("طفلي ما عم ياكل ونحيف كتير"), /malnutrition|tip:/);
  assert.match(top("لو سمحت كيف أنقي المي"), /water/);
});

test("free food and having none are answered with the kitchens", () => {
  for (const q of ["وين في أكل مجاني بخان يونس", "ما عنا أكل بالبيت", "ما اكلت من 3 ايام", "I have no food"]) assert.ok(asksForKitchen(q), q);
  for (const q of ["كيف اطبخ بدون غاز", "هل أغسل يدي قبل الأكل"]) assert.equal(asksForKitchen(q), false, q);
});

test("asking what the assistant does gets the welcome", () => {
  for (const q of ["شو بتقدر تساعدني", "مين انت", "what can you do?"]) assert.equal(triage(q), "greeting", q);
});
