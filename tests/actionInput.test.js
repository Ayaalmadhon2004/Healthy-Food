import { after, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanup, createKitchen, createUser, hasDatabase, prisma, signInAs } from "./helpers/db.js";
import { addMealAction, cancelMealAction, checkUserReservation, deleteMealAction } from "../app/actions/mealActions.ts";
import { getKitchensAction } from "../app/actions/kitchenActions.ts";
import { submitAreaReportAction } from "../app/actions/reportActions.ts";

after(cleanup);
afterEach(() => signInAs(null));

// Server Actions are public HTTP endpoints: the arguments can be anything, whatever the UI sends.
describe("server action input (real Postgres)", { skip: !hasDatabase && "DATABASE_URL is not set" }, () => {
  it("deleting without a meal id deletes nothing", async () => {
    const user = await createUser();
    signInAs(user);
    await addMealAction({ mealType: "lunch", foodName: "a", calories: 100 });
    await addMealAction({ mealType: "dinner", foodName: "b", calories: 100 });

    for (const id of [undefined, null, "", { not: "x" }]) {
      assert.equal((await deleteMealAction(id)).success, false, JSON.stringify(id) ?? "undefined");
    }
    assert.equal(await prisma.meal.count({ where: { userId: user.id } }), 2);
  });

  it("rejects a meal whose text is missing, not text or oversized", async () => {
    const user = await createUser();
    signInAs(user);
    for (const bad of [
      { mealType: "lunch", foodName: "x".repeat(201), calories: 1 },
      { mealType: "x".repeat(51), foodName: "a", calories: 1 },
      { mealType: "lunch", foodName: "   ", calories: 1 },
      { mealType: "lunch", foodName: 5, calories: 1 },
      null,
    ]) {
      assert.equal((await addMealAction(bad)).success, false, JSON.stringify(bad)?.slice(0, 60));
    }
    assert.equal(await prisma.meal.count({ where: { userId: user.id } }), 0);
  });

  it("answers a malformed kitchen id without throwing", async () => {
    signInAs(await createUser());
    assert.equal(await checkUserReservation(null, "abc"), false);
    assert.equal((await cancelMealAction(null, "abc")).success, false);
  });

  it("bounds the kitchen list page size and tolerates a bad page number", async () => {
    for (let i = 0; i < 2; i++) await createKitchen();
    const huge = await getKitchensAction(1, 1_000_000_000);
    assert.equal(huge.success, true);
    assert.ok(huge.kitchens.length <= 50);
    assert.equal((await getKitchensAction(-3, 5)).success, true);
    assert.equal((await getKitchensAction("x", "y")).success, true);
  });
});

describe("per-account write limits (real Postgres)", { skip: !hasDatabase && "DATABASE_URL is not set" }, () => {
  it("stops one account from flooding area reports", async () => {
    const user = await createUser();
    signInAs(user);
    const send = () => {
      const fd = new FormData();
      fd.set("areaName", "a");
      fd.set("description", "b");
      return submitAreaReportAction(fd);
    };
    for (let i = 0; i < 5; i++) assert.deepEqual(await send(), { success: true });
    assert.ok((await send()).error);
    assert.equal(await prisma.areaReport.count({ where: { userId: user.id } }), 5);
  });
});
