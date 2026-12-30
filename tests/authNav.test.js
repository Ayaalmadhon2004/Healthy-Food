import { test, after } from "node:test";
import assert from "node:assert/strict";
import { safeNextPath, withNext, loginReason } from "../lib/nextPath.ts";
import { signOutThisDevice, authCookieNames } from "../lib/signOut.ts";
import { toRecipeId, formatFavorite } from "../lib/favorites.ts";
import { createSignupSchema } from "../lib/validations/auth.ts";
import { useFavStore } from "../store/useFavStore.ts";
import en from "../locales/en.json" with { type: "json" };

test("next accepts paths inside the site only", () => {
  assert.equal(safeNextPath("/tracker?meal=a&cal=1"), "/tracker?meal=a&cal=1");
  assert.equal(safeNextPath("/ar/recipes/3"), "/recipes/3");
  for (const bad of [null, "", "https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/..//evil.com",
    "/en//evil.com", "javascript:alert(1)", "/login", "/en/signup", "/api/auth/logout"]) {
    assert.equal(safeNextPath(bad), null, String(bad));
  }
  assert.equal(withNext("/login", "/"), "/login");
  assert.equal(withNext("/login", "/favorites"), "/login?next=%2Ffavorites");
  assert.equal(loginReason("/doctors/book?doctor=1"), "booking");
  assert.equal(loginReason("/recipes"), null);
});

function jar(initial) {
  const cookies = new Set(initial);
  return {
    cookies,
    read: () => [...cookies].map((n) => `${n}=x`).join("; "),
    expire: (name) => cookies.delete(name),
  };
}

test("sign-out removes the session cookies when the request fails or hangs", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const signOut of [
    async () => ({ error: new Error("offline") }),
    async () => { throw new Error("offline"); },
    () => new Promise(() => {}),
  ]) {
    const j = jar(["sb-abc-auth-token.0", "sb-abc-auth-token.1", "lang"]);
    assert.equal(await signOutThisDevice(signOut, j, 20), true);
    assert.deepEqual([...j.cookies], ["lang"]);
  }
});

test("sign-out reports failure when a session cookie cannot be removed", async () => {
  const j = jar(["sb-abc-auth-token"]);
  j.expire = () => {};
  assert.equal(await signOutThisDevice(async () => ({ error: null }), j), false);
  assert.deepEqual(authCookieNames("a=1; sb-x-auth-token-code-verifier=2"), ["sb-x-auth-token-code-verifier"]);
});

test("recipe ids and favorite shape", () => {
  assert.equal(toRecipeId(3), 3);
  assert.equal(toRecipeId("3"), 3);
  for (const bad of [true, 0, -1, 1.5, 99999999999, "abc", null]) assert.equal(toRecipeId(bad), null, String(bad));
  assert.equal(formatFavorite({ recipeId: 7, recipeData: '{"img":"a"}' }).id, 7);
});

test("signup limits: spaces are not a name, password at most 72 bytes", () => {
  const schema = createSignupSchema(en.server);
  const ok = { name: "Ali", email: "a@b.co", password: "Passw0rd!" };
  assert.equal(schema.safeParse(ok).success, true);
  assert.equal(schema.safeParse({ ...ok, name: "    " }).success, false);
  assert.equal(schema.safeParse({ ...ok, password: `Aa1!${"x".repeat(69)}` }).success, false);
  assert.equal(schema.safeParse({ ...ok, password: `Aa1!${"ع".repeat(35)}` }).success, false);
});

const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });
const calls = [];
let status = 200;
globalThis.fetch = async (_url, init) => {
  calls.push(JSON.parse(init.body));
  return { status, ok: status < 300 };
};
const reset = () => { useFavStore.getState().clearAllFavorites(); calls.length = 0; status = 200; };
const ids = () => useFavStore.getState().favItems.map((i) => i.id);

test("guest favorites are merged into the account at sign-in", async () => {
  reset();
  await useFavStore.getState().toggleFavorite({ id: 1 }, null);
  await useFavStore.getState().syncWithAccount([{ id: 2 }]);
  assert.deepEqual(ids(), [2, 1]);
  assert.deepEqual(calls, [{ recipeId: 1, favorite: true }]);
  assert.deepEqual(useFavStore.getState().guestIds, []);
});

test("an account's own list is never uploaded back", async () => {
  reset();
  await useFavStore.getState().syncWithAccount([{ id: 2 }, { id: 3 }]);
  await useFavStore.getState().syncWithAccount([{ id: 3 }]);
  assert.deepEqual(ids(), [3]);
  assert.equal(calls.length, 0);
});

test("a double tap reaches the server in order", async () => {
  reset();
  await Promise.all([
    useFavStore.getState().toggleFavorite({ id: 9 }, "u"),
    useFavStore.getState().toggleFavorite({ id: 9 }, "u"),
  ]);
  assert.deepEqual(calls.map((c) => c.favorite), [true, false]);
  assert.deepEqual(ids(), []);
});

test("a change the server did not save is undone", async (t) => {
  reset();
  t.mock.method(console, "error", () => {});
  status = 500;
  assert.equal(await useFavStore.getState().toggleFavorite({ id: 4 }, "u"), false);
  assert.deepEqual(ids(), []);
  status = 401;
  assert.equal(await useFavStore.getState().toggleFavorite({ id: 4 }, "u"), true);
  assert.deepEqual(useFavStore.getState().guestIds, [4]);
});
