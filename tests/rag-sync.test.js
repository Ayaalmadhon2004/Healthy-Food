import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import "./helpers/register.mjs";

// Real Postgres, like rag-store.test.js. Reconcile tests use their own made-up kinds, so the app's chunks are never
// touched; the kitchen tests go through the real server actions and remove what they create.
const { asUser, cleanup, createKitchen, createUser, hasDatabase, prisma, runAfterTasks, signInAs, trackKitchen } = await import("./helpers/db.js");
const { appSources, reconcileKnowledge, syncKitchen } = await import("../lib/rag/sync.ts");
const { addKitchenAction, deleteKitchenAction, updateKitchenAction } = await import("../app/actions/kitchenActions.ts");
const { GET } = await import("../app/api/cron/sync-knowledge/route.ts");
const { hashEmbed } = await import("../lib/rag/ngram.ts");

let tableReady = false;
if (hasDatabase) {
  try {
    const rows = await prisma.$queryRaw`SELECT to_regclass('knowledge_chunks')::text AS t`;
    tableReady = Boolean(rows[0]?.t);
  } catch {
    tableReady = false;
  }
}
const skip = !hasDatabase || !tableReady ? "needs DATABASE_URL and the knowledge_chunks table (prisma db push)" : false;

after(cleanup);

const chunk = (kind, n, content = `Content number ${n} about boiling water safely.`) => ({ sourceKey: `${kind.toLowerCase()}:${n}:en`, kind, lang: "en", title: `Title ${n}`, content });
const source = (kind, chunks) => ({ kind, load: async () => chunks });
const stored = (kind) => prisma.$queryRaw`SELECT "sourceKey", content, embedding IS NOT NULL AS embedded FROM knowledge_chunks WHERE kind = ${kind} ORDER BY "sourceKey"`;
const drop = (kind) => prisma.$executeRaw`DELETE FROM knowledge_chunks WHERE kind = ${kind}`;
const embedder = () => {
  const seen = [];
  const embed = async (texts) => {
    seen.push(...texts);
    return texts.map(hashEmbed);
  };
  return { seen, embed };
};

async function withKind(fn) {
  const kind = `TEST_${randomUUID().slice(0, 8)}`;
  try {
    await fn(kind);
  } finally {
    await drop(kind);
  }
}

test("reconcile adds, updates and removes chunks", { skip }, () =>
  withKind(async (kind) => {
    await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1), chunk(kind, 2)])] });
    const report = await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1, "New text"), chunk(kind, 3)])] });
    assert.deepEqual(report.failed, []);
    assert.equal(report.removed, 1);
    const rows = await stored(kind);
    assert.deepEqual(rows.map((r) => r.sourceKey), [chunk(kind, 1).sourceKey, chunk(kind, 3).sourceKey]);
    assert.equal(rows[0].content, "New text");
  }));

test("an unreadable or empty source never removes stored chunks, and other sources still sync", { skip }, () =>
  withKind(async (kind) => {
    await withKind(async (other) => {
      await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1)])] });
      const broken = { kind, load: async () => { throw new Error("cannot read"); } };
      const report = await reconcileKnowledge({ sources: [broken, source(other, [chunk(other, 1)])] });
      assert.deepEqual(report.failed.map((f) => f.kind), [kind]);
      assert.equal((await stored(other)).length, 1);
      await reconcileKnowledge({ sources: [source(kind, [])] });
      assert.equal((await stored(kind)).length, 1);
    });
  }));

test("a chunk written while a run is in progress is not removed by it", { skip }, () =>
  withKind(async (kind) => {
    const during = {
      kind,
      load: async () => {
        await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 2)])] });
        return [chunk(kind, 1)];
      },
    };
    await reconcileKnowledge({ sources: [during] });
    assert.equal((await stored(kind)).length, 2);
  }));

test("vectors are only computed for new or changed text and never dropped for unchanged text", { skip }, () =>
  withKind(async (kind) => {
    const first = embedder();
    await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1), chunk(kind, 2)])], embed: first.embed });
    assert.equal(first.seen.length, 2);

    const second = embedder();
    await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1), chunk(kind, 2, "Changed")])], embed: second.embed });
    assert.deepEqual(second.seen, ["Changed"]);

    const unavailable = async (texts) => texts.map(() => null);
    const report = await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1), chunk(kind, 2, "Changed")])], embed: unavailable, reembedAll: true });
    assert.equal(report.notEmbedded, 2);
    await reconcileKnowledge({ sources: [source(kind, [chunk(kind, 1), chunk(kind, 2, "Changed")])] });
    assert.deepEqual((await stored(kind)).map((r) => r.embedded), [true, true]);
  }));

test("the curated source rejects an unreadable folder and invalid files", async () => {
  const documents = (dir) => appSources(dir).find((s) => s.kind === "DOCUMENT").load();
  const dir = await mkdtemp(path.join(tmpdir(), "knowledge-"));
  try {
    assert.deepEqual(await documents(dir), [], "an empty folder yields nothing, so nothing is pruned");
    await assert.rejects(documents(path.join(dir, "missing")));
    await writeFile(path.join(dir, "bad.json"), "not json");
    await assert.rejects(documents(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const form = (token, contact) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ nameAr: `مطبخ-${token}`, nameEn: `Kitchen-${token}`, regionId: "Rafah", capacity: "20", contact, mealAr: "عدس", mealEn: "Lentils", timeAr: "12:00", timeEn: "12:00" })) fd.set(k, v);
  return fd;
};
const kitchenChunksOf = (id) => prisma.$queryRaw`SELECT content FROM knowledge_chunks WHERE "sourceKey" LIKE ${`kitchen:${id}:%`}`;
const contents = async (id) => (await kitchenChunksOf(id)).map((r) => r.content).join("\n");

test("adding, editing and deleting a kitchen updates its chunks after the response", { skip }, async () => {
  await runAfterTasks();
  await asUser(await createUser("ORG"), async () => {
    const token = randomUUID();
    const { kitchen } = await addKitchenAction(form(token, "0591111111"));
    trackKitchen(kitchen.id);
    assert.equal((await kitchenChunksOf(kitchen.id)).length, 0, "the save does not wait for the sync");
    await runAfterTasks();
    assert.equal((await kitchenChunksOf(kitchen.id)).length, 2);

    await updateKitchenAction(kitchen.id, form(token, "0592222222"));
    await runAfterTasks();
    assert.match(await contents(kitchen.id), /0592222222/);
    assert.doesNotMatch(await contents(kitchen.id), /0591111111/);

    await deleteKitchenAction(kitchen.id);
    await runAfterTasks();
    assert.equal((await kitchenChunksOf(kitchen.id)).length, 0);
  });
});

test("a failing sync does not fail the save", { skip }, async (t) => {
  await runAfterTasks();
  const logged = t.mock.method(console, "error", () => {});
  await asUser(await createUser("ORG"), async () => {
    const { success, kitchen } = await addKitchenAction(form(randomUUID(), "0593333333"));
    trackKitchen(kitchen.id);
    assert.equal(success, true);
    const original = prisma.$executeRaw;
    prisma.$executeRaw = async () => {
      throw new Error("database down");
    };
    try {
      await runAfterTasks();
    } finally {
      prisma.$executeRaw = original;
    }
    assert.equal(logged.mock.callCount(), 1);
  });
});

test("syncKitchen leaves other kitchens alone, including ids that share a prefix", { skip }, async () => {
  const kitchen = await createKitchen();
  const neighbour = `kitchen:${kitchen.id}0:en`;
  try {
    await prisma.$executeRaw`INSERT INTO knowledge_chunks ("sourceKey", kind, lang, title, content, "searchText", "updatedAt") VALUES (${neighbour}, 'TEST', 'en', 't', 'c', 'c', NOW())`;
    await syncKitchen(kitchen.id);
    await prisma.kitchen.delete({ where: { id: kitchen.id } });
    await syncKitchen(kitchen.id);
    assert.equal((await kitchenChunksOf(kitchen.id)).length, 0);
    const kept = await prisma.$queryRaw`SELECT 1 FROM knowledge_chunks WHERE "sourceKey" = ${neighbour}`;
    assert.equal(kept.length, 1);
  } finally {
    await prisma.$executeRaw`DELETE FROM knowledge_chunks WHERE "sourceKey" = ${neighbour}`;
  }
});

test("the cron route refuses a request without the secret", async () => {
  signInAs(null);
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "secret";
  try {
    for (const headers of [{}, { authorization: "Bearer wrong" }]) {
      const response = await GET(new Request("http://localhost/api/cron/sync-knowledge", { headers }));
      assert.equal(response.status, 401);
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
