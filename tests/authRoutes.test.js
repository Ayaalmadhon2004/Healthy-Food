// Route handlers against a real database: favorites (explicit set, parallel requests) and signup limits.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, hasDatabase, createUser, asUser, cleanup, silenceConsoleError } from "./helpers/db.js";
import { POST as favorite, GET as favorites } from "../app/api/favorites/route.ts";
import { POST as signup } from "../app/api/auth/signup/route.ts";

const skip = hasDatabase ? false : "DATABASE_URL is not set";
const ip = `test-${Date.now()}`;
let recipeId;

after(async () => {
  if (!hasDatabase) return;
  if (recipeId) await prisma.foodRecipe.delete({ where: { id: recipeId } });
  await prisma.rateLimit.deleteMany({ where: { key: { endsWith: ip } } });
  await cleanup();
});

const json = (body, headers = {}) =>
  new Request("http://test/api", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": ip, ...headers },
    body: JSON.stringify(body),
  });

test("favorites: repeated and parallel requests do not fail, bad ids are refused", { skip }, async () => {
  const text = { ar: "", en: "" };
  recipeId = (await prisma.foodRecipe.create({
    data: { id: 1_000_000_000 + Math.floor(Math.random() * 1e8), img: "", type: text, title: text, time: text, cal: text, nutrition: {}, ingredients: {}, instructions: {} },
  })).id;
  const user = await createUser();
  await asUser(user, async () => {
    const adds = await Promise.all(Array.from({ length: 6 }, () => favorite(json({ recipeId, favorite: true }))));
    assert.deepEqual(adds.map((r) => r.status), Array(6).fill(200));
    assert.equal(await prisma.favorite.count({ where: { userId: user.id } }), 1);
    const toggles = await Promise.all(Array.from({ length: 6 }, () => favorite(json({ recipeId }))));
    assert.ok(toggles.every((r) => r.status === 200));
    for (const bad of [99999999999, true]) assert.equal((await favorite(json({ recipeId: bad }))).status, 400);
    await favorite(json({ recipeId, favorite: true }));
    assert.equal((await (await favorites()).json()).favorites[0].id, recipeId);
  });
});

test("signup: form mistakes do not use up the attempts, non-JSON is refused", { skip }, async (t) => {
  silenceConsoleError(t);
  const bad = { name: "Ali", email: "a@b.co", password: "short" };
  for (let i = 0; i < 8; i++) assert.equal((await signup(json(bad))).status, 400);
  assert.equal((await signup(json(bad, { "content-type": "text/plain" }))).status, 415);
  const taken = await createUser();
  const valid = { name: "Ali", email: taken.email, password: "Passw0rd!" };
  for (let i = 0; i < 5; i++) assert.equal((await signup(json(valid))).status, 409);
  assert.equal((await signup(json(valid))).status, 429);
});
