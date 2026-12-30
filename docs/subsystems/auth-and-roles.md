---
title: Auth and roles
type: subsystem
created: 2026-11-04
updated: 2026-12-30
sources:
  - code: app/api/auth/signup/route.ts
  - code: app/api/auth/login/route.ts
  - code: app/api/auth/logout/route.ts
  - code: app/api/auth/me/route.ts
  - code: app/actions/authActions.ts
  - code: lib/auth.ts
  - code: lib/supabase/server.ts
  - code: lib/validations/auth.ts
  - code: proxy.ts
  - code: prisma/schema.prisma
  - code: app/[lang]/dashboard/reports/page.tsx
  - code: app/[lang]/dashboard/doctors/page.tsx
  - code: app/[lang]/dashboard/organization/[id]/edit/page.tsx
  - code: hooks/useUserData.tsx
  - code: lib/protectedRoutes.ts
  - code: lib/nextPath.ts
  - code: lib/signOut.ts
  - code: hooks/useRedirectSignedIn.ts
  - code: components/PasswordInput.tsx
verified_at: d2d86b7
---

# Auth and roles

Sign-in is Supabase Auth with session cookies; the app's own `User` table (same id as the Supabase user) holds the profile and the `role`.

## Routes

- `POST /api/auth/signup`: rate limited (30 requests, and 5 valid forms, per 10 minutes per IP), validates with a Zod schema built from the request's messages (`lib/validations/auth.ts`: name 2-50 chars, password at least 8 characters and at most 72 bytes, with an upper-case letter, a digit and a symbol), rejects a registered email with 409, creates the Supabase user with the service-role client (email pre-confirmed), then inserts the `User` row. A provider error is logged and answered with a localized generic message.
- `POST /api/auth/login`: rate limited (10 per minute per IP), `signInWithPassword`, then returns the profile and the user's favourite recipes (`favorites: null` if they could not be read). Login also caps the email at 254 and the password at 128 characters.
- `POST /api/auth/logout` signs out of Supabase; `GET /api/auth/me` returns `{ user }` or `null`.
- Rate limiting is explained in [[reports-and-support]].

> ⚠️ Login and signup refuse a body that is not `application/json` (415). A form on another site can post `text/plain` but not JSON, so this stops signing a visitor into someone else's account.

## Sign-in pages

The proxy adds `?next=<path>` when it sends a visitor to `/login`; `lib/nextPath.ts` accepts only paths inside the site and picks the line that explains why sign-in is needed. Signed-in visitors are sent on (`hooks/useRedirectSignedIn.ts`, which asks `/api/auth/me` rather than trusting the stored user, and does a full page load for protected targets because the router may remember the sign-in redirect). `hooks/useUserData.tsx` shares one `/api/auth/me` request between callers and does not refetch when Supabase repeats `SIGNED_IN` for the same user. `components/PasswordInput.tsx` is the password field with show/hide.

> ⚠️ Sign-out goes through `lib/signOut.ts`. `supabase.auth.signOut()` keeps the session when the request fails, so the session cookies are removed by hand; do not call it alone.

## Roles

`Role` is `USER` (default), `ORG`, `ADMIN`, `DOCTOR`. `isOrgRole` in `lib/auth.ts` is true for `ORG` and `ADMIN`; that is the gate for kitchen management ([[community-kitchens]]) and area-report review ([[reports-and-support]]). `ADMIN` alone manages support tickets and links doctor accounts; `DOCTOR` runs appointments ([[doctors-and-appointments]]). Signup always creates a `USER`. No code path makes an account `ORG` or `ADMIN`: the README says to change `role` in SQL.

## Where checks happen

`proxy.ts` only answers "is anyone signed in" for the pages in `lib/protectedRoutes.ts` (see [[overview]]). Role checks live in the Server Actions and in the server pages (reports, patients, doctors admin, kitchen list and edit).

> ⚠️ Authorization must be repeated inside every Server Action and route. Server Actions are callable without visiting the page, and the proxy checks only that someone is signed in, never the role. Always derive the user from `getSessionUser()`; actions ignore any user id passed by the browser (several keep an unused `_userId` argument only for compatibility).

> ⚠️ Signup creates the Supabase user first and the `User` row second. If the row insert fails the route deletes the Supabase user again; keep that compensation, otherwise a login succeeds with no profile.

> ⚠️ `getSessionUser()` returns `null` when the Supabase user has no `User` row, so a session without a profile is treated as signed out. Tests rely on this (`tests/mealActions.test.js`).

> ⚠️ `getSupabaseAdmin()` throws without `SUPABASE_SERVICE_ROLE_KEY`; that key is server-only and is read only in `lib/supabase/server.ts`. See [[environment-variables]].
