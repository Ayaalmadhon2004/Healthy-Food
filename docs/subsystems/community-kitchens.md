---
title: Community kitchens and meal reservations
type: subsystem
created: 2026-11-04
updated: 2026-12-30
sources:
  - code: app/actions/kitchenActions.ts
  - code: app/actions/mealActions.ts
  - code: app/actions/statsActions.ts
  - code: lib/capacity.ts
  - code: lib/dashboardStats.ts
  - code: lib/dates.ts
  - code: lib/imageUrl.ts
  - code: app/[lang]/gaza-kitchen/page.tsx
  - code: app/[lang]/dashboard/organization/page.tsx
  - code: app/[lang]/dashboard/organization/OrganizationClient.tsx
  - code: app/api/kitchens/route.ts
  - code: components/kitchen/MealRegistration.tsx
  - code: prisma/schema.prisma
  - code: tests/kitchenActions.test.js
  - code: tests/capacity.test.js
  - code: lib/kitchens.ts
  - code: lib/validations/kitchen.ts
  - code: app/[lang]/gaza-kitchen/KitchensFilterClient.tsx
verified_at: d2d86b7
---

# Community kitchens and meal reservations

Kitchens are rows of `Kitchen` (localized name, region, distribution time, today's meal, `capacity`, contact, optional image). Residents reserve tomorrow's meal; organisations manage kitchens.

## Public page

`/[lang]/gaza-kitchen` loads every kitchen through `loadAllKitchens` (`lib/kitchens.ts`), which pages through `getKitchensAction` (newest first, then id; `GET /api/kitchens` uses the same order; the action is public, so page and page size are clamped, at most 50 a page). The chosen region is kept in `?region=`. If loading fails while the page is being rebuilt, the page throws so the last good copy stays online. Each `KitchenView` carries `capacityLimit` and `reservedTomorrow` (sum of `MealOrder.quantity` for tomorrow), so the UI shows the same remaining places the server enforces. The page is rebuilt at most once a minute (`revalidate = 60`) and immediately after reservation or kitchen changes. `GET /api/kitchens` returns the raw kitchen list.

## Reservations

`reserveMealAction` (`app/actions/mealActions.ts`) accepts a quantity of 1 to 20, for tomorrow in Gaza time ([[gaza-time-and-reservation-day]]). Inside one transaction it refuses a second booking by the same user for the same kitchen and day (`ALREADY_RESERVED`), sums existing quantities, and returns `NOT_ENOUGH_LEFT` with `remaining` if the total would pass the capacity; otherwise it creates the `MealOrder`. `MealOrder` is unique on user, kitchen and target date. `cancelMealAction` deletes the user's order for tomorrow; `getMyReservationsAction` lists the user's orders for today and tomorrow, shown at the top of the public page (`checkUserReservation` is no longer used by the UI). Error codes are plain strings (`LOGIN_REQUIRED`, `INVALID_QUANTITY`, `BUSY`, `GENERIC`) that `components/kitchen/MealRegistration.tsx` translates.

> ⚠️ The check-then-insert must stay inside the `Serializable` transaction (`app/actions/mealActions.ts:241`). Outside it, concurrent users all read the same total and overbook. A serialization failure (Prisma `P2034`) is retried up to five times with jitter, and a leftover failure becomes `BUSY`. `tests/kitchenActions.test.js` fires 12 parallel reservations at a 5-meal kitchen and asserts the total never exceeds capacity.

> ⚠️ Capacity is a `Json` column holding messy legacy values (`500`, `"350-500 families"`, `{ en, ar }`). Always read it with `getCapacityLimit` from `lib/capacity.ts` (largest number found, Arabic digits accepted, default 500, cap 100000), never as a raw number. Form input is validated strictly by `validateCapacityInput`.

> ⚠️ An empty contact is stored as the sentinel `NO_CONTACT` ("No Contact", `lib/validations/kitchen.ts`). It is not a phone number; anything that renders `contact` must not offer to call it.

## Organisation dashboard

`/[lang]/dashboard/organization` (server wrapper around `OrganizationClient`) lists kitchens in a table with add, edit (`.../[id]/edit`, which checks the role on the server) and delete. `addKitchenAction`, `updateKitchenAction` and `deleteKitchenAction` all require `ORG` or `ADMIN` ([[auth-and-roles]]), validate names, capacity and image (`parseImageUrl`: https URL or `/assets/` path) and revalidate both kitchen pages. Adding a kitchen whose Arabic name equals an existing one appends a number to both names. Field length limits are in `lib/validations/kitchen.ts`. An address left empty is stored as the region name and follows later region changes; saving an unchanged capacity keeps a legacy label such as "350-500 families". `getDashboardStatsAction` (`app/actions/statsActions.ts`) returns tomorrow's reserved meals, the percent of combined capacity used (`buildDashboardStats`, capped at 100), kitchen count and area-report count for the dashboard cards.

> ⚠️ The organisation list page is `force-dynamic` and redirects anyone but ORG and ADMIN; the real guard is still the actions. Do not add a kitchen mutation that skips `getIsAuthorized`.
