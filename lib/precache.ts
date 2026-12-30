// Service worker precache options (next.config.ts). Kept apart so the tests can check the total size.
export const PRECACHE = {
  // Relative to public/.
  globPublicPatterns: [
    "offline.html",
    "manifest.json",
    "icons/icon-192x192.png",
    "assets/art/*.svg",
    "assets/placeholders/*.svg",
  ],
  // None of the build output (/_next/static): the worker caches each file the first time it is used.
  exclude: [() => true],
};
