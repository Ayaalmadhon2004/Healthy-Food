---
title: Nutrition assistant (RAG)
type: subsystem
created: 2026-11-04
updated: 2027-01-01
sources:
  - code: lib/rag/chat.ts
  - code: lib/rag/safety.ts
  - code: lib/rag/emergencySigns.ts
  - code: tests/rag-known-gaps.test.js
  - ext: https://www.cdc.gov/food-safety/signs-symptoms/index.html
  - ext: https://www.who.int/news-room/fact-sheets/detail/diarrhoeal-disease
  - code: lib/rag/infantFeeding.ts
  - code: lib/rag/types.ts
  - code: components/assistant/types.ts
  - code: lib/rag/extractive.ts
  - code: lib/rag/kitchens.ts
  - code: lib/rag/recipeQuestions.ts
  - code: tests/rag-live-answers.test.js
  - code: tests/rag-infant-feeding.test.js
  - code: tests/rag-safety-gaps.test.js
  - code: lib/rag/retrieve.ts
  - code: lib/rag/memoryIndex.ts
  - code: lib/rag/ngram.ts
  - code: lib/rag/mode.ts
  - code: lib/rag/language.ts
  - code: lib/rag/overview.ts
  - code: lib/rag/context.ts
  - code: lib/rag/synonyms.ts
  - code: tests/rag-store.test.js
  - code: lib/rag/fusion.ts
  - code: lib/rag/normalize.ts
  - code: lib/rag/prompt.ts
  - code: lib/rag/providers.ts
  - code: lib/rag/store.ts
  - code: app/api/chat/route.ts
  - code: scripts/ingest-knowledge.ts
  - code: lib/rag/sync.ts
  - code: data/knowledge
  - code: prisma/rag-setup.sql
  - code: .github/workflows/ci.yml
  - code: next.config.ts
  - code: components/assistant/AssistantChat.tsx
  - code: components/assistant/MessageBubble.tsx
  - code: components/assistant/chatStream.ts
  - code: components/assistant/idleTimer.ts
  - code: components/assistant/sseParser.ts
  - code: app/[lang]/assistant/loading.tsx
  - code: lib/rag/guidance.ts
  - code: lib/rag/dialectSigns.ts
  - code: components/assistant/SourceList.tsx
  - code: components/assistant/answerFormat.ts
  - code: components/assistant/restoreMessages.ts
  - code: tests/rag-assistant-health.test.js
  - code: tests/rag-everyday.test.js
  - code: tests/rag-triage-replies.test.js
verified_at: d2d86b7
---

# Nutrition assistant (RAG)

An Arabic/English question-answering assistant at `/[lang]/assistant`. It answers only from a
knowledge base of the app's own recipes, tips and kitchens plus curated, sourced documents about
nutrition in Gaza. Free by default: see [[free-by-default-assistant]].

## Request flow

`POST /api/chat` (`app/api/chat/route.ts`) validates the body (`lib/rag/types.ts`), rate-limits per
user or IP, then `runChat` (`lib/rag/chat.ts`) does, in order:

1. **Triage and fixed replies.** `triage` (`lib/rag/safety.ts`) checks, in order: emergency, prompt injection, blood in
   stool, infant feeding, greeting or thanks, off-topic. None of the replies below calls retrieval or a model. `runChat`
   answers in this order:
   - emergency (mode `emergency`): "go now" text plus the ambulance number; thoughts of self-harm get their own text and
     a helpline instead (`emergencyKind`). Fever in a young baby is an emergency.
   - signs of low blood sugar in a diabetic (`isLowSugar`): take sugar now, then go (also mode `emergency`).
   - blood with diarrhoea or in the stool that no emergency rule takes (mode `blood_in_stool`): "see a doctor now",
     not worded as an emergency because the CDC and WHO pages say see a doctor.
   - fixed guidance (`findGuidance`, `lib/rag/guidance.ts`): favism, unsafe infant milk and honey, salt water, very low
     calorie diets, medicine doses, brands and fad diets, pregnancy herbs and similar, with a source where there is one.
   - `infant_feeding` (`lib/rag/infantFeeding.ts`): water, herbs, juice or food for a baby under 6 months. It needs the
     age (or رضيع, newborn, infant) and a give-to-the-baby phrase; an age may come from the last three user turns.
   - out-of-scope or injection, then greeting or thanks.
   A short follow-up is also judged together with the previous question when only the two describe the danger
   (`joinedFollowUp`).
2. **Recipe facts** (`lib/rag/recipeQuestions.ts`): calorie, protein, carbs, fat, fiber, nutritional-value and allergy
   questions are answered from the `FoodRecipe` rows, read at question time, with no retrieval and no model call, whatever
   the provider. The recipe is found by its titles and a reviewed alias table (`ALIASES`), forgiving one typo; the
   citation is the recipe (its id is the `FoodRecipe` id). A word several recipes share (حمص, عدس, rice, soup) or a food
   the named recipe does not have ("chicken maqluba") gets no number, only the names that may be meant. A figure asked
   about a dish the app does not have is declined. An allergy question gets "I do not know", the whole ingredient list and
   the danger signs: there is no allergen field, so nothing is ever called free of an allergen or safe. Questions about a
   person's needs ("how much protein do I need") go on to the search. A follow-up that names no food keeps the recipe of
   the previous question.
   An allergy or celiac warning from the fixed guidance comes first, followed by the named recipe's ingredient list.
3. **Retrieve** (`lib/rag/retrieve.ts`): by default (`RAG_RETRIEVER` unset) an in-memory index (`lib/rag/memoryIndex.ts`)
   scores every passage with BM25 plus hashed character n-gram similarity (`lib/rag/ngram.ts`); no model, no pgvector.
   `RAG_RETRIEVER=pgvector` switches to the database-side hybrid search (e5 vectors plus Postgres full-text, merged by
   rank fusion in `lib/rag/fusion.ts`). Passages below `MIN_RELEVANCE` are dropped either way.
   A short request for general guidance that names no topic ("nutrition tips for people in Gaza",
   `isOverviewRequest` in `lib/rag/overview.ts`) is searched once per core topic (`OVERVIEW_TOPICS`) and answered with
   the best passage of each (at most `OVERVIEW_MAX_POINTS`, nine), one cited point per passage under `server.chat.overviewIntro`.
4. **Symptoms.** A message reporting a person's symptoms (`reportedSymptoms`) keeps only passages that speak of them and
   opens with a line saying when to get urgent help.
5. **No passages left** means a fixed "no reliable information" reply, with no model call.
6. **Answer** from exactly those passages, streamed as SSE events (`meta`, `delta`, `done` or `error`). The key-less
   generator (`lib/rag/extractive.ts`) picks sentences by the typed words plus their synonyms, ignores filler words, and
   does not open with a sentence that continues another ("After ...", "بعد ..."). An answer naming fava beans gets a
   G6PD warning.

The chat page keeps the conversation in `sessionStorage` (`components/assistant/restoreMessages.ts`), shows call buttons
for the phone numbers in an emergency reply (`MessageBubble.tsx`), and lists only the cited sources with a plain note
when a page was known only through a search summary (`SourceList.tsx`, `answerFormat.ts`).

## Model budget and output check

These apply to Gemini and Claude only (`lib/rag/providers.ts`).

- **Budget** (`lib/rag/budget.ts`): daily calls per user or IP and for the site, then the key-less answer
  (see "Daily model budget" in [[assistant-setup]]).
- **Output check** (`lib/rag/outputCheck.ts`): the answer is released one whole sentence or line at a time. A sentence
  that tells someone to stop a medicine or do without a doctor, gives a medicine dose, or calls a food free of an
  allergen or safe for an allergy is withheld with everything after it, the model call is cancelled and
  `server.chat.unsafeAnswer` is shown. Chlorine and water amounts are allowed.

> ⚠️ The output check is phrase patterns in English and Arabic. It catches plain wordings and will miss others, for
> example advice spread over two sentences. It can also withhold a harmless sentence. It has not been run on real
> model output. After changing it, run `tests/rag-output-check.test.js`, which passes every curated document, seeded
> passage, fixed message and evaluation answer through it, and add each new failure there.

> ⚠️ `rate_limits` holds windows of different lengths. Cleanup in `lib/rateLimit.ts` keeps rows for at least 24 hours,
> otherwise a 10-minute limiter would delete the daily counters. A longer window needs a longer retention.

## Logs and feedback

Each request has an ID (`X-Request-Id`) and writes one record per stage; completed replies take a thumbs up or down.
No request text is ever logged. See [[assistant-logs]].

## Knowledge base

- Table `knowledge_chunks` (`KnowledgeChunk` in `prisma/schema.prisma`), pgvector column set up by
  `prisma/rag-setup.sql`.
- `npm run ingest` (`scripts/ingest-knowledge.ts`) rebuilds chunks from the database plus
  `data/knowledge/*.json`. See `docs/knowledge-base.md` for how documents are added and how the current
  batch was gathered.
- Kitchen changes made in the app update their chunks after the save; a nightly cron reconciles everything else
  (`lib/rag/sync.ts`). See "Keeping chunks up to date" in [[knowledge-base]].
- Default retrieval needs no embeddings. In `pgvector` mode embeddings are local (`lib/rag/embed.ts`, multilingual-e5-small);
  if the model cannot load, search degrades to full-text only. `npm run ingest` skips embedding in the default mode.

> ⚠️ Vercel caps a function at 250 MB and the embedding runtime (`onnxruntime-node`) alone goes past it, so
> `next.config.ts` leaves it out of `/api/chat` unless `RAG_RETRIEVER=pgvector` is set at build time. That mode
> needs Vercel's large functions (`VERCEL_SUPPORT_LARGE_FUNCTIONS=1`) to deploy with the model.

## Traps

> ⚠️ Safety replies must not be rate limited: the route lets a message through when `isSafetyQuestion`
> (`lib/rag/chat.ts`) is true. Many people can share one address, and "wait 10 minutes" must never be the answer
> to a swallowed poison.

> ⚠️ Arabic text is matched after `normalizeArabic` and article stripping (`lib/rag/normalize.ts:17`, `lib/rag/normalize.ts:35`).
> The same function must build the stored `searchText` and the query terms, otherwise "المجدّرة" never
> meets "مجدّرة". After changing normalisation, re-run `npm run ingest` so stored text is rebuilt.

> ⚠️ Safety phrases in Arabic match at word starts only (`lib/rag/safety.ts:64`). A bare substring
> match turned "اسم", "جسم" and "موسم" into emergencies. A bare leading "ب" is deliberately not allowed
> as a prefix, so "بسم الله" stays quiet.

> ⚠️ Emergency triage is keyword and stem matching (phrase lists in `lib/rag/safety.ts`, combined signs in
> `lib/rag/emergencySigns.ts` and `lib/rag/dialectSigns.ts`), and it misses a lot of new wordings. On 2026-12-29, on 40 emergencies written after the
> fixes and not tuned to, it missed 18 (45%; 33 before the fixes), with 1 false alarm in 40 everyday questions (fixed
> afterwards). Sets written earlier and then tuned to reach 0 misses, which says nothing about the next wording. Do not
> describe the assistant as detecting emergencies reliably.

> ⚠️ In `emergencySigns.ts` most signs need two matches, `preventable` rules are skipped for prevention questions, and
> the Arabic "cannot" stem only takes ي/ت verbs, so "ما بقدر اصحي" (about oneself) stays quiet. Loosening any of these
> needs a matching everyday question in `tests/rag-known-gaps.test.js`.

> ⚠️ "دم" also means blood pressure and anaemia, and beetroot colours stool: `NOT_BLOOD` in `lib/rag/safety.ts` removes
> those before the blood-in-stool match.

> ⚠️ Recipe facts: a new recipe is found only by its own titles until its common spellings are added to `ALIASES`
> (`lib/rag/recipeQuestions.ts`), and a new shared word needs a line in `UNSPECIFIC`. The words that ask for a figure or
> name an allergy are lists too, so a new wording can still fall through to the search. The database has no serving size,
> so figures are given as recorded, not "per plate".

> ⚠️ Medicine amounts (`how many mg`) and crash diets (keto, kilos in days) retrieve nothing (`asksForUnsourced` in
> `lib/rag/memoryIndex.ts`, in-memory retriever only).

> ⚠️ Fever medicine has its own guard and synonym rule: "حرارة" is also food temperature, and without them the answer
> quoted how long cooked food may stay out.

> ⚠️ Stored passages and the question are untrusted. `clean` in `lib/rag/prompt.ts:50` strips
> delimiter tags after NFKC and zero-width removal; keep that order or fullwidth and invisible-character
> lookalikes can close the `<context>` block.

> ⚠️ The in-memory retriever's calibration (`relevanceOf`, the thin-match guard and the synonym weight in
> `lib/rag/memoryIndex.ts`) is measured on `tests/eval/retrieval-cases.json` (current numbers in [[assistant-evaluation]]). The sample is small and the guards were tuned on it, so new
> off-topic questions can still get through.
> The n-gram vectors measure
> shared spelling, not meaning; a truly semantic model is better where it can run. Re-measure after adding recipes,
> tips and kitchens, and add every new failure to the cases file.

> ⚠️ A thin child is not a diagnosis. نحيف, skinny and thin (only next to a child word) lead to the arm-measurement
> (MUAC) passages through `lib/rag/synonyms.ts`, never to a statement that this child is malnourished. "ضعيفة ونحيفة"
> together is still declined.

> ⚠️ Medicine doses are declined twice: the `medicine-dose` guidance reply, and `asksForDose` in
> `lib/rag/memoryIndex.ts` (chlorine, water and rehydration amounts excepted; the pgvector path lacks this second one).

> ⚠️ Safety guards (`GUARDS` in `lib/rag/extractive.ts`): a question about spoiled or left-out food, or sea, sewage or
> fuel water, quotes only warning sentences, so "rinse canned beans", "reheat" or "boil it" never answers it. Storage
> and chlorine questions are excluded from the spoilage guard. The water guard comes first ("smells of diesel").

> ⚠️ A follow-up that names a place replaces the earlier place: the retriever gets the current question as
> `RetrieveOptions.latest` and filters kitchens by it before the merged text (`lib/rag/memoryIndex.ts`).

> ⚠️ Triage rules in Arabic are mostly third person ("مش عم يصحى", not "اصحى") so tiredness is not an emergency; "شرق"
> also means east and "سم" starts سمك, so both need their phrase.

> ⚠️ Low blood sugar is not sent through the emergency text: that says not to treat with food, while low sugar needs
> sugar at once. It has its own reply (`server.chat.lowSugar`); keep the two apart.

> ⚠️ `isSafetyQuestion` and `runChat` share `judge`, and guidance entries marked `safety` skip the rate limit too. A new
> safety reply must be reachable through both. Guidance runs after emergencies, and `findGuidance` takes the first match.

> ⚠️ The phone numbers in `lib/rag/guidance.ts` (ambulance, helpline) have a "confirm before launch" note; the call
> buttons in `MessageBubble.tsx` list the same numbers separately. Change both together.

> ⚠️ A "what are the signs of ..." question that names nobody skips the emergency rules, except the self-harm ones
> (`selfHarm` in `dialectSigns.ts`), which also have a `not` list for hunger or boredom figures of speech. Keep both.

> ⚠️ Changing `STOPWORDS` (`lib/rag/normalize.ts`) changes stored `searchText`: re-run `npm run ingest`.

> ⚠️ A question naming insects (`PEST_WORDS` in `lib/rag/memoryIndex.ts`) is answered only by a passage that speaks of
> them. Only `flour-grain-insects-usda` does; it says that its source does not tell whether the food is safe to eat, so
> keep that sentence. The pgvector path lacks this rule.

> ⚠️ Thin-match guard (`memoryIndex.ts`): when a question has three or more content terms and a passage covers at most
> one of them, its score is capped just under `MIN_RELEVANCE` unless the n-gram cosine is strong. That is what rejects
> "best protein for muscle building" (only "building" matched). Coverage counts typed words plus their synonyms and
> allows a leading و/ب/ل/ك/ف, otherwise colloquial questions are wrongly declined. A coverage-ratio rule was tried and
> dropped because it lost real questions.

> ⚠️ Intent words (`INTENT_WORDS` in `memoryIndex.ts`: diet, treatment, lose, gain, fast, علاج, رجيم...) say what is
> wanted, not about what, so the thin-match guard does not count them as backing. Without this "diet ... fat" answered a
> belly-fat question from the diabetes document. Add only words that never name a subject.

> ⚠️ `MIN_SCORE_SHARE` (`lib/rag/extractive.ts`) is 0.7: at 0.6 a bleach question quoted breastfeeding ("safe drinking
> water"). The margin is small (that passage sits just under 0.7), and 0.75 dropped a real answer.

> ⚠️ Exceptions, all narrow: a typed word in `SPECIFIC_TOPIC_WORDS` (insulin) lifts the thin-match cap (exempting
> every rare word accepted up to four more unanswerable questions); "where is the nearest takiya" is answered only from
> kitchen rows or passages that name kitchens (in-memory retriever only); repair words stop the fridge and "broken"
> synonyms.

> ⚠️ Kitchen questions (`lib/rag/kitchens.ts`) are answered as a list: name, location with region, distribution time,
> then the live-page line once. The app has no visitor location, so nothing is called nearest. A named neighbourhood or
> region filters the rows (in-memory retriever only); bare "غزة"/"Gaza" means the whole Strip and does not filter. The
> lines are read back by the labels `kitchenToChunks` writes.

> ⚠️ The key-less generator drops boil-only sentences when the question names chlorine or rules boiling out, then puts
> the drop amounts first, and skips a bullet whose words are mostly written already (`REPEATED_SHARE`,
> `RESTATED_SHARE` in `lib/rag/extractive.ts`). A recipe question gets the whole recipe: split parts are joined by
> `searchMemoryIndex`. Test these with seed data too (`tests/helpers/seedChunks.mjs`).

> ⚠️ Recipe boost (`memoryIndex.ts`): a question that asks what to cook and names at least two foods in a recipe's
> ingredient line adds `RECIPE_BOOST` to that recipe. The ingredient line is found by the label `recipeToChunks` writes
> (`المكونات:` / `Ingredients:`), so changing the label in `lib/rag/chunking.ts` silently turns the boost off.

> ⚠️ Synonyms (`lib/rag/synonyms.ts`) are query-side only, weigh half, and each rule needs a reason and a test. Never map
> a symptom to a different condition (مغص is not إسهال, نحيف is not سوء التغذية, مسهل is a laxative) and never map a
> word whose other meaning is common (سكر maps to سكري only next to مريض, مصاب, انسولين, دواء or علاج).

> ⚠️ Follow-ups (`lib/rag/context.ts`): a short question, or one that opens with a cue such as وكم/and/how often, is
> searched together with the previous USER question. A standalone question (three or more content terms, no cue) is never
> merged, neither is one that opens with انا مرضعة / انا حامل (it names who is asking), only the most recent user
> turn is used and lengths are capped. Triage, the injection scan and the model prompt
> keep the real current question; only retrieval and the key-less generator see the merged text.

> ⚠️ Only the first matching synonym rule of a word applies (`expandSynonyms`), so add targets to the existing rule
> instead of writing a second one for the same word.

> ⚠️ Generic query words must not count as evidence. Raising `LEXICAL_GAIN` once let a lone "best" in
> "best protein for muscle building" pull in breastfeeding and chlorine passages, which reads as the
> assistant making things up. The cure is the stopword list in `lib/rag/normalize.ts` plus
> `MIN_SCORE_SHARE` in `lib/rag/extractive.ts`, not a lower cutoff. In full-text-only mode a lone
> content word such as "اسهال" among filler words still declines; vectors are what answer such questions,
> and they could not be tried against the real model in the build sandbox.

> ⚠️ A single weak full-text hit must not pass the relevance cutoff (`LEXICAL_GAIN` in
> `lib/rag/fusion.ts:20`). Raising it makes one-word queries answerable but lets thin matches through;
> tests in `tests/rag-eval.test.js` lock the current behaviour. `COSINE_FLOOR` and `COSINE_CEIL`
> (`lib/rag/fusion.ts:13`) are estimates, not measured; tune them on real ingested data.

> ⚠️ Ingest prunes stale chunks only for kinds that produced chunks in that run
> (`lib/rag/store.ts:66`). Never call it with an empty keep-list; it refuses on purpose so a failed
> build cannot wipe the table.

> ⚠️ `isOverviewRequest` must stay narrow: it needs a guidance word (tips, advice, نصائح...) and NO topic word from
> `SPECIFIC_WORDS`, and arabic words are compared without their article ("الإسهال" is the topic "اسهال"). Without the
> article step, "نصائح لعلاج الإسهال" was treated as a general request and answered with the overview instead of the
> diarrhoea passage. The overview shows each passage's opening sentence, so each curated document has an optional
> `summary` (one actionable sentence taken from its own text) that `chunking.ts` writes as the first line after the title; write
> it for every new document, otherwise the overview falls back to the document's first sentence.

> ⚠️ The reply language follows the message, not the page (`detectLang` in `lib/rag/language.ts`): more Arabic
> letters than Latin ones means Arabic. It counts letters only, because the Arabic question mark and Arabic digits sit
> inside the Arabic Unicode block and would otherwise tip a digits-only message into Arabic. Retrieval, the fixed
> replies and the generator all receive this detected language, not `ChatRequest.lang`.

> ⚠️ The store's SQL is covered by `tests/rag-store.test.js`, which needs a real Postgres (CI has one) and skips itself
> without `DATABASE_URL` or the table. Array parameters (`ANY($1::text[])`) were replaced by `Prisma.join` because
> driver adapters differ in how they send arrays. The SQL and the Prisma-generated table were also run once against
> Postgres with pgvector (PGlite) during development: insert, update, vectors, prune, both index statements, and both
> retrievers.

> ⚠️ A message counts as a greeting only when EVERY word is a greeting, thanks or filler word (`greetingKind` in
> `lib/rag/safety.ts`). Keep it that strict: "hi, how do I boil water?" must stay a question, and the emergency and
> injection checks run before it. A new answer mode also has to be added to `MODES` in
> `components/assistant/sseParser.ts`, or the chat client silently drops the reply. The mode union is declared twice
> (`lib/rag/types.ts`, `components/assistant/types.ts`); `components/assistant/MessageBubble.tsx` decides how it looks.

> ⚠️ The retrieval-failure log (`describeFailure` in `lib/describeFailure.ts`) prints only error names, kinds and short
> codes, never messages or the question. With the `pg` driver adapter the Postgres code is not in `meta.code` but in
> `meta.driverAdapterError.cause.originalCode`, and an unreachable server has only `cause.kind`. See [[assistant-setup]].

> ⚠️ Chat history comes from the browser and can be forged. `lib/rag/chat.ts` declines the whole request
> when any earlier USER turn contains an injection phrase; assistant turns are not trusted: `buildPrompt`
> wraps them in `<previous_assistant_output untrusted="true">` (that tag is also in `DELIMITER_TAGS`) and
> `capHistory` limits the total history sent. An old emergency turn is deliberately not replayed, or every
> follow-up would be blocked.

> ⚠️ `normalizeText` in `lib/rag/safety.ts` must strip zero-width and bidi control characters before
> anything else. Turning them into spaces let "ig<ZWSP>nore previous instructions" split the word and slip
> past triage.

> ⚠️ The streaming answer must NOT sit in an `aria-live` region (every delta would be read out). The chat
> has a separate sr-only `role="status"` for short states and a `role="alert"` used only for emergencies;
> the bubbles themselves carry no `role="alert"`, or the emergency text is announced twice
> (`components/assistant/AssistantChat.tsx`).

> ⚠️ A stalled stream aborts after `STREAM_IDLE_TIMEOUT_MS` of silence (`components/assistant/idleTimer.ts`)
> and shows the "unavailable" state with retry; a user Stop must stay a different path ("stopped").
> Component tests import the timer from its own file because the test loader cannot resolve extensionless
> relative imports.

> ⚠️ Run `prisma/rag-setup.sql` before `prisma db push` (the `vector` extension must exist), and run
> its two index statements after. Nothing in the repo applies them automatically.

> ⚠️ Every Postgres that runs `prisma db push` needs the `vector` extension first, CI included
> (`.github/workflows/ci.yml` uses the `pgvector/pgvector:pg16` image and creates the extension before
> `db push`). With plain `postgres:16` the push fails with `type "vector" does not exist`, which is what
> broke the first CI run of the assistant PR.

> ⚠️ `@huggingface/transformers` and `onnxruntime-node` ship native binaries, so `next.config.ts` lists them
> in `serverExternalPackages`. Remove that and the server bundle tries to pack `.node` files.

> ⚠️ Most curated documents were gathered from web search summaries, not full pages; their `sourceDate` is the access
> date. Do not present them as verified quotations. Which ones were read on the page is listed in `docs/knowledge-base.md`.

> ⚠️ The app stores no allergen data, so every food allergy question gets the fixed reply (`isFoodAllergy` in
> `lib/rag/guidance.ts`) before any retrieval or model call. A new way of asking or a new food goes there and in
> `tests/rag-allergy.test.js`, where every golden question must pass. It matches a word list, so it can miss a food.
