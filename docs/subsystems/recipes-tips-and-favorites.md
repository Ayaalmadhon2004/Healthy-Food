---
title: Recipes, tips and favorites
type: subsystem
created: 2026-11-04
updated: 2026-12-30
sources:
  - code: lib/data.ts
  - code: app/api/favorites/route.ts
  - code: store/useFavStore.ts
  - code: components/recipes/AddToFavButton.tsx
  - code: app/[lang]/recipes/[id]/page.tsx
  - code: app/[lang]/tips/[id]/page.tsx
  - code: app/[lang]/favorites/page.tsx
  - code: prisma/schema.prisma
  - code: prisma/seed.js
  - code: app/api/doctors/route.ts
  - code: lib/favorites.ts
  - code: lib/recipeFilter.ts
  - code: components/recipes/FilterButtons.tsx
verified_at: d2d86b7
---

# Recipes, tips and favorites

Recipes (`FoodRecipe`) and health tips (`HealthTip`) are read-only content seeded by `prisma/seed.js`; their text fields are `{ ar, en }` JSON.

## Reading content

`lib/data.ts` exposes `getRecipes`, `getRecipe(id)`, `getTips`, `getTip(id)`, `getDoctors`, `getNutritionGuide` and `getContentIds` (for the sitemap). Each is cached with `unstable_cache` for one hour under a tag (`recipes`, `tips`, `doctors`, `nutrition`) and selects only the columns the UI needs; list queries leave out the large ingredient and instruction JSON. `parseId` accepts only 1 to 9 digits, so a route segment like `1.5` or `abc` is not an id. The recipe list keeps its meal filter in `?type=`, and "Back to recipes" returns to it (`lib/recipeFilter.ts`). The detail pages (`recipes/[id]`, `tips/[id]`) use `revalidate = 3600`.

> ⚠️ Re-seeding does not show up at once: cached lists live up to an hour. Nothing in the repo calls `revalidateTag` for these tags, so wait or redeploy after changing content (unverified for any manual purge outside the code).

## Favorites

`/api/favorites` works only for the signed-in user taken from the session ([[auth-and-roles]]):

- `GET` returns the user's favourites (an empty list when signed out) merged from the stored `recipeData` snapshot plus the recipe id.
- `POST { recipeId, favorite }` sets the state and is safe to repeat (without `favorite` it toggles), and answers `Removed` or `Added`. Unknown recipe ids get 404, and `toRecipeId` (`lib/favorites.ts`) rejects values the database column cannot hold.
- A failed `GET` answers 500, never an empty list.

The client side is `store/useFavStore.ts` (Zustand, persisted): it updates the UI first and then calls the endpoint, one request at a time per recipe. Signed-out visitors save on the device only. `/favorites` offers undo after a removal. `Favorite` is unique on user and recipe, and its `recipeData` snapshot is copied from the database row, never from the request body.

> ⚠️ Send `favorite` from the client: a plain toggle flips back when a request is repeated. The store undoes its optimistic change when saving fails.

> ⚠️ Only `guestIds` (saved while signed out) are uploaded at sign-in. Uploading the whole local list would bring back favourites removed on another device, or leak one account's list into another.

> ⚠️ `recipeData` is JSON but older rows may hold it as a JSON string; `parseRecipeData` in `lib/favorites.ts` (shared with the login route) tolerates both. Do not simplify it to a plain object cast.

The public `/api/doctors` list deliberately omits phone and email; see [[doctors-and-appointments]].
