import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/register.mjs";

const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
const { curatedChunks } = await import("../lib/rag/sources.ts");
const { recipeToChunks } = await import("../lib/rag/chunking.ts");
const { buildExtractiveAnswer } = await import("../lib/rag/extractive.ts");
const { buildSearchQuestion } = await import("../lib/rag/context.ts");

const rows = (await curatedChunks()).map((c, i) => ({ sourceName: null, sourceUrl: null, sourceDate: null, ...c, id: i + 1 }));
const index = buildMemoryIndex(rows);
const search = (q, idx = index) => searchMemoryIndex(idx, q, { lang: "ar" });
const answer = (q) => buildExtractiveAnswer({ passages: search(q), question: q, lang: "ar", disclaimer: "D" });

test("a single specific topic word is enough evidence in a long question", () => {
  assert.equal(search("وين بلاقي انسولين لابوي")[0]?.sourceKey, "doc:insulin-storage-medlineplus:ar");
  assert.match(answer("انا حامل ... من وين اجيب الحديد").split("\n")[0], /الحديد/);
});

test("the answer does not open with a sentence that leans on an earlier one", () => {
  assert.doesNotMatch(answer("كيف أعقم الماء بدون غلي"), /^بعد/);
});

test("a nearest-takiya question is declined without kitchen data and answered with it", () => {
  const q = "وين اقرب تكية بتوزع اكل اليوم";
  assert.deepEqual(search(q), []);
  const kitchen = { ...rows[0], id: rows.length + 1, sourceKey: "kitchen:1:ar", kind: "KITCHEN", lang: "ar", title: "تكية الحي", content: "تكية الحي توزع الأكل اليوم." };
  assert.equal(search(q, buildMemoryIndex([...rows, kitchen]))[0]?.kind, "KITCHEN");
});

test("a short waiting-time follow-up is searched with the water question before it", () => {
  const history = [{ role: "user", content: "كيف أعقم المي" }];
  const merged = buildSearchQuestion("طيب وقديش لازم استنى", history);
  assert.equal(merged, "كيف أعقم المي طيب وقديش لازم استنى");
  // The chlorine document is the one that states a waiting time.
  assert.equal(search(merged)[0]?.sourceKey, "doc:water-chlorine-disinfection-no-fuel:ar");
});

test("a broken fridge to repair is not a food question", () => {
  assert.deepEqual(search("وين أصلح التلاجة الخربانة"), []);
});

test("naming the foods at home and asking what to cook surfaces the recipe that uses them", () => {
  // Production ingests recipes from the database; this row mirrors the seeded mujaddara.
  const recipe = recipeToChunks({
    id: 7,
    title: { ar: "مجدّرة العدس والأرز", en: "Mujaddara (Lentils and Rice with Onions)" },
    ingredients: { ar: ["كوب من العدس البنّي", "ثلاثة أرباع الكوب من الأرز", "3 حبات بصل"], en: ["1 cup brown lentils", "3/4 cup rice", "3 onions"] },
    instructions: { ar: ["اسلق العدس في الماء حتى يبدأ بالليونة."], en: ["Boil the lentils until they begin to soften."] },
  }).map((c, i) => ({ sourceName: null, sourceUrl: null, sourceDate: null, ...c, id: rows.length + i + 1 }));
  const withRecipe = buildMemoryIndex([...rows, ...recipe]);
  for (const q of ["ما عندي الا عدس ورز شو اطبخ؟", "معي بس رز وعدس شو اعمل غدا"]) assert.equal(search(q, withRecipe)[0]?.sourceKey, "recipe:7:ar", q);
});

test("a question about the amount of bleach leads with the amounts, in both languages", () => {
  const first = (q, lang) => buildExtractiveAnswer({ passages: searchMemoryIndex(index, q, { lang }), question: q, lang, disclaimer: "D" }).split("\n")[0];
  assert.match(first("how much bleach should I add to water", "en"), /2 drops.*10 drops/);
  assert.match(first("كم نقطة كلور بحط على المي", "ar"), /نقطتان.*10 نقاط/);
});

test("without cooking gas, a disinfecting question leads with chlorine, not boiling", () => {
  assert.match(answer("كيف اعقم المي اذا ما في غاز").split("\n")[0], /الكلور/);
});

test("a bulging can reaches the when-in-doubt document and a nursing mother gets her own nutrition", async () => {
  const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
  const { curatedChunks } = await import("../lib/rag/sources.ts");
  const { buildSearchQuestion } = await import("../lib/rag/context.ts");
  const index = buildMemoryIndex((await curatedChunks()).map((c, i) => ({ id: i + 1, sourceName: null, sourceUrl: null, sourceDate: null, ...c })));
  const top = (q) => searchMemoryIndex(index, q, { lang: "ar" })[0]?.sourceKey;
  assert.match(top("علبة التونة منفوخة، بآكلها؟") ?? "", /safety-food-when-in-doubt/);
  assert.match(top("انا مرضعة شو اكل") ?? "", /breastfeeding-women-micronutrients/);
  assert.doesNotMatch(top("بطني منفوخ شو اكل") ?? "", /safety-food-when-in-doubt/);
  const history = [{ role: "user", content: "متى ابدا الاكل للرضيع؟" }];
  assert.equal(buildSearchQuestion("انا مرضعة شو اكل", history), "انا مرضعة شو اكل");
});

test("intent words such as diet, treatment or fast do not count as evidence for another subject", () => {
  for (const q of ["best diet to lose belly fat", "علاج الربو", "علاج الربو عند الأطفال", "how do i build muscle and gain weight fast"]) {
    assert.deepEqual(search(q), [], q);
  }
  for (const q of ["علاج الاسهال", "what is the treatment for diarrhoea", "diet for diabetes"]) assert.ok(search(q).length > 0, q);
});

test("a bleach question carries no breastfeeding bullet, in both languages", () => {
  for (const [q, lang] of [["How do I disinfect drinking water with bleach?", "en"], ["كيف أعقم مي الشرب بالكلور؟", "ar"]]) {
    const text = buildExtractiveAnswer({ passages: searchMemoryIndex(index, q, { lang }), question: q, lang, disclaimer: "D" });
    assert.match(text, lang === "en" ? /bleach/ : /الكلور/, q);
    assert.doesNotMatch(text, /breastfeed|الرضاعة|الإرضاع/i, q);
  }
});

test("insects in stored food are answered only from the passage about them, never from storage advice", async () => {
  const { loadCuratedDocuments, KNOWLEDGE_DIR } = await import("../lib/rag/sources.ts");
  const { curatedToChunks } = await import("../lib/rag/chunking.ts");
  const { buildMemoryIndex, searchMemoryIndex } = await import("../lib/rag/memoryIndex.ts");
  const { documents } = await loadCuratedDocuments(KNOWLEDGE_DIR);
  const index = buildMemoryIndex(documents.flatMap(curatedToChunks).map((c, i) => ({ id: i + 1, ...c })));
  for (const [question, lang] of [["there are weevils in my flour, can I eat it?", "en"], ["الطحين فيه سوس، بنفع آكله؟", "ar"]]) {
    const found = searchMemoryIndex(index, question, { lang });
    assert.ok(found.length > 0 && found.every((c) => c.sourceKey.startsWith("doc:flour-grain-insects-usda:")), question);
    assert.match(found[0].content, lang === "en" ? /does not say whether/ : /لا يقول/, question);
  }
});

test("a sentence shared by several kitchens is written once", async () => {
  const { buildExtractiveAnswer } = await import("../lib/rag/extractive.ts");
  const shared = "Today's meal and the places left are on the kitchens page of the app.";
  const passages = ["North", "South", "East"].map((name, i) => ({
    id: i + 1, sourceKey: `kitchen:${i + 1}:en`, kind: "KITCHEN", lang: "en", title: name,
    content: `${name}\n${shared}`, sourceName: null, sourceUrl: null, sourceDate: null, score: 0.8,
  }));
  const text = buildExtractiveAnswer({ passages, question: "today's meal kitchens", lang: "en", disclaimer: "D" });
  assert.equal(text.split(shared).length - 1, 1, text);
});
