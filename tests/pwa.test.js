import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { PRECACHE } = await import("../lib/precache.ts");
const { socialMetadata, localizedMetadata } = await import("../lib/seo.ts");

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));

test("the first visit precaches only a few small files", () => {
  const files = [...new Set(globSync(PRECACHE.globPublicPatterns, { cwd: publicDir }))];
  assert.ok(files.includes("offline.html"));
  const bytes = files.reduce((sum, f) => sum + statSync(publicDir + f).size, 0);
  assert.ok(bytes < 100 * 1024, `precache is ${bytes} bytes`);
  assert.ok(PRECACHE.exclude.every((skip) => skip({ asset: { name: "static/chunks/main.js" } })));
});

test("the offline page speaks both languages and can retry", () => {
  const html = readFileSync(publicDir + "offline.html", "utf8");
  assert.match(html, /lang="ar" dir="rtl"/);
  assert.match(html, /You are offline/);
  assert.match(html, /location\.reload\(\)/);
});

test("sub-pages carry a share picture and their own Twitter title", () => {
  const meta = localizedMetadata("ar", "/tips", {
    ar: { title: "نصائح صحية", description: "وصف" },
    en: { title: "Health tips", description: "About" },
  });
  assert.equal(meta.twitter.title, "نصائح صحية");
  assert.equal(meta.openGraph.images[0].url, "/opengraph-image.png");
  assert.equal(meta.openGraph.siteName, "NutriFlow");
});

test("share pictures skip SVG, which chat apps do not draw", () => {
  const base = { lang: "en", path: "/recipes/1", title: "t", description: "d" };
  assert.equal(socialMetadata({ ...base, image: "/assets/recipes/hummus.svg" }).openGraph.images[0].url, "/opengraph-image.png");
  assert.equal(socialMetadata({ ...base, image: "/assets/Lentil Soup.jpg" }).openGraph.images[0].url, "/assets/Lentil Soup.jpg");
});
