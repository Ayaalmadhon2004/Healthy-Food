import { test } from "node:test";
import assert from "node:assert/strict";
import { seedRefusal } from "../prisma/seedGuard.js";

test("an empty database may be seeded", () => {
  assert.equal(seedRefusal({ users: 0, appointments: 0 }), null);
});

test("a database with users or appointments is refused", () => {
  assert.match(seedRefusal({ users: 3, appointments: 0 }), /Refusing to seed/);
  assert.match(seedRefusal({ users: 0, appointments: 1 }), /Refusing to seed/);
});

test("seeding can be forced explicitly", () => {
  const real = { users: 3, appointments: 2 };
  assert.equal(seedRefusal(real, { env: { SEED_FORCE: "1" } }), null);
  assert.equal(seedRefusal(real, { argv: ["node", "seed.js", "--force"] }), null);
  assert.notEqual(seedRefusal(real, { env: { SEED_FORCE: "0" } }), null);
});
