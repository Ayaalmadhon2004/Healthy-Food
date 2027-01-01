# Work log

Append-only. Newest entries at the bottom.

---

## [2026-11-04] setup | docs/ wiki scaffolded

- Categories: concepts - architecture - subsystems - decisions - reference - operations - history
- Baseline commit: `d4776e2`
- Created: `docs/{CLAUDE,index,log}.md`, `raw/`, 4 `.claude/commands/docs-*`,
  and `.claude/scripts/docs-lint.py`

## [2026-11-04] seed | started in grow mode

- Wrote from code: `subsystems/nutrition-assistant` (the RAG assistant added this session) and
  `decisions/free-by-default-assistant`. Covered only `lib/rag/`, `app/api/chat`, `scripts/ingest-knowledge.ts`
  and `data/knowledge`. The rest of the app is not documented yet.
- Pre-existing notes `docs/knowledge-base.md`, `assistant-setup.md`, `assistant-evaluation.md` were left in place.

## [2026-11-04] grow | documented the rest of the app

- Added 11 pages from code at `8b565be`: `architecture/overview`, `concepts/gaza-time-and-reservation-day`,
  `subsystems/{auth-and-roles,community-kitchens,recipes-tips-and-favorites,meal-tracker,doctors-and-appointments,reports-and-support}`,
  `reference/{environment-variables,npm-scripts-and-ci}`, `operations/local-setup-and-deploy`.
- Updated `index.md` (reading order, categories). Assistant pages untouched.
- Unverified in pages: how ORG/ADMIN roles are assigned, who calls the keep-alive cron, Vercel config, build behaviour on an empty database.

## [2026-12-27] sync | new colors, fonts and home page

- `architecture/overview`: added a "Look and fonts" section.

## [2026-12-29] sync | retrieval failure log, dialect words, infant feeding reply

- Updated `nutrition-assistant`, `free-by-default-assistant`, `overview`, `assistant-evaluation`, `assistant-setup`.
- The `describeFailure` change was uncommitted when these pages were checked against `edd4a71`.

## [2026-12-29] sync | iron and water chlorination documents

- Updated `knowledge-base`, `nutrition-assistant`, `assistant-evaluation`. Code changes were uncommitted, so `verified_at` is unchanged.

## [2026-12-29] sync | pantry pests document, amount and no-gas questions

- Updated `knowledge-base`, `nutrition-assistant`. Code changes were uncommitted, so `verified_at` is unchanged.

## [2026-12-29] sync | stale pages brought to 76a6dfe

- Corrected `nutrition-assistant`, `knowledge-base` (ingest does prune), `assistant-evaluation`, `environment-variables`, `npm-scripts-and-ci`, `local-setup-and-deploy`.
- `assistant-setup`, `free-by-default-assistant`, `overview`: checked, no body change.

## [2026-12-29] sync | pantry pests removed, intent words, bullet share

- Updated `knowledge-base`, `nutrition-assistant`, `assistant-evaluation`. Code changes were uncommitted, so `verified_at` is unchanged.

## [2026-12-29] sync | dialect emergencies, spoiled food and water guards, doses, follow-up places

- Updated `nutrition-assistant`, `assistant-evaluation`. Code changes are uncommitted, so `verified_at` is the parent commit b4befc6.
- Weevils in flour stays declined: the ars.usda.gov, medlineplus, cdc and who search found no page saying whether infested flour can be eaten.

## 2026-12-29 known gaps: blood in stool, low milk, fever, fuel, weevils, emergency wording
- Added the `blood_in_stool` fixed reply, `lib/rag/emergencySigns.ts` and five curated documents.
- Updated [[nutrition-assistant]] and [[knowledge-base]]; verified against c5cad4f plus the uncommitted working tree.

## [2026-12-29] sync | visitor, signed-in and security pass

- Updated `meal-tracker`, `community-kitchens`, `doctors-and-appointments`, `auth-and-roles`, `reports-and-support`, `overview`, `gaza-time-and-reservation-day` (sha only).
- Added one trap to `nutrition-assistant` without moving `verified_at`: that page, `knowledge-base`, `assistant-evaluation`, `assistant-setup` and `free-by-default-assistant` still need a full check.

## [2026-12-30] sync | pages brought to d2d86b7

- Updated `overview`, `gaza-time-and-reservation-day`, `auth-and-roles`, `community-kitchens`, `doctors-and-appointments`, `meal-tracker`, `recipes-tips-and-favorites`, `reports-and-support`, `nutrition-assistant`, `free-by-default-assistant`, `environment-variables`, `npm-scripts-and-ci`, `local-setup-and-deploy`, `assistant-evaluation`.
- `assistant-setup`, `knowledge-base`: checked, no body change.

## [2027-01-01] grow | assistant benchmark

- Added allergy and numeric-fact questions, `tests/eval/score.mjs` (shared with the live run), `npm run benchmark` and
  [[assistant-benchmark]]. No assistant behaviour changed.

## [2027-01-01] grow | knowledge sync

- Kitchen saves now update their chunks, and a nightly cron (`vercel.json`) reconciles all chunks with the database.
- Updated [[knowledge-base]], [[nutrition-assistant]], [[environment-variables]] and [[local-setup-and-deploy]].
- Not verified on Vercel: the schedule itself and the embedding model inside a function.

## [2027-01-01] grow | recipe facts and allergy answers

- Calorie, nutrition and allergy questions are answered from the recipe rows (`lib/rag/recipeQuestions.ts`); medicine
  amounts and crash diets are declined; a face or mouth swelling or hard breathing "after eating" is an emergency.
- Updated [[nutrition-assistant]], [[assistant-evaluation]] and [[assistant-benchmark]]. The first two pages were not
  re-checked in full, so their `verified_at` is unchanged.

## [2027-01-01] grow | request logs and feedback

- Chat requests have an ID and log each stage with its duration (`lib/rag/log.ts`); replies take a thumbs up or down
  that is only logged. Rate limiter and session errors are now logged by name and code, not by message.
- Added [[assistant-logs]]; updated [[nutrition-assistant]]. Not verified on Vercel.

## [2027-01-01] grow | model budget and output check

- Gemini and Claude calls have a daily cap per user or IP and for the site; model answers are checked sentence by
  sentence before release. The rate limit cleanup now keeps rows for at least 24 hours.
- Updated [[nutrition-assistant]], [[assistant-setup]], [[assistant-logs]] and [[environment-variables]]. Not run
  against a real model or on Vercel.
