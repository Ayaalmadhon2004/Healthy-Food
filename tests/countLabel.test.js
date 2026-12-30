import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";

const { arabicCount, KITCHEN_NOUN, RECIPE_NOUN } = await import("../lib/countLabel.ts");

test("Arabic counters agree with the number", () => {
  const expected = { 0: "0 مطابخ", 1: "مطبخ واحد", 2: "مطبخان", 3: "3 مطابخ", 5: "5 مطابخ", 10: "10 مطابخ", 11: "11 مطبخاً", 99: "99 مطبخاً", 100: "100 مطبخ", 103: "103 مطابخ" };
  for (const [n, label] of Object.entries(expected)) assert.equal(arabicCount(Number(n), KITCHEN_NOUN), label);
  assert.equal(arabicCount(5, RECIPE_NOUN), "5 وصفات");
  assert.equal(arabicCount(15, RECIPE_NOUN), "15 وصفة");
});
