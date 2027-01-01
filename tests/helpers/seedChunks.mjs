// The seeded recipes, tips and kitchens as chunks, the way production ingests them. prisma/seed.js opens a database
// connection when imported, so its data section (between the helpers and the sync functions) is evaluated on its own.
import { readFileSync } from "node:fs";
import "./register.mjs";

const { recipeToChunks, tipToChunks, kitchenToChunks } = await import("../../lib/rag/chunking.ts");

const source = readFileSync(new URL("../../prisma/seed.js", import.meta.url), "utf8");
const data = source.slice(source.indexOf("const L ="), source.indexOf("async function syncRecipes"));
const { healthTips, foodRecipes, kitchens } = new Function(`${data}\nreturn { healthTips, foodRecipes, kitchens };`)();

/** The seeded recipe rows, for tests that compare an answer with the stored values. */
export const seedRecipes = foodRecipes;

export const seedChunks = () => [
  ...foodRecipes.flatMap((row, i) => recipeToChunks({ ...row, id: i + 1 })),
  ...healthTips.flatMap((row, i) => tipToChunks({ ...row, id: i + 1 })),
  ...kitchens.flatMap((row, i) => kitchenToChunks({ ...row, id: i + 1 })),
];
