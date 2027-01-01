---
title: Assistant logs and feedback
type: operation
created: 2027-01-01
updated: 2027-01-01
sources:
  - code: lib/rag/log.ts
  - code: app/api/chat/route.ts
  - code: app/api/chat/feedback/route.ts
  - code: lib/rag/chat.ts
  - code: lib/rag/budget.ts
  - code: lib/rag/outputCheck.ts
  - code: components/assistant/FeedbackButtons.tsx
  - code: tests/assistant-logging.test.js
verified_at: 1a0d623
---

# Assistant logs and feedback

Every assistant request writes one-line JSON records to the server output. Nothing else is stored: there is no log
table and no outside logging service.

## Where to read them

- On Vercel: the project's **Logs** view. Search for a request ID, or for text such as `"stage":"feedback"` or
  `"outcome":"error"`. How long lines are kept depends on the Vercel plan.
- Locally: the terminal running `npm run dev` or `npm start`.

A chat response carries its ID in the `X-Request-Id` header (browser developer tools, Network tab). Records with
`"outcome":"error"` are written to stderr, so they show as errors; `warning` and `exhausted` show as warnings.

## Records

```json
{"log":"assistant","requestId":"…","stage":"retrieval","ms":12,"outcome":"ok","chunks":6}
{"log":"assistant","requestId":"…","stage":"request","ms":31,"outcome":"ok","status":200,"mode":"answer"}
```

| `stage` | written | extra fields |
|---|---|---|
| `triage` | when the message has been screened | |
| `recipe_lookup` | for calorie, nutrition and allergy questions | `outcome` |
| `retrieval` | when passages were searched | `outcome`, `chunks` (passages used) |
| `budget` | at 80% of a daily model budget, when it is spent, or when it cannot be counted | `outcome` (`warning`, `exhausted`, `error`), `scope` (`user` or `system`), `used`, `limit` |
| `output_check` | when part of a model answer was withheld | `outcome` (`blocked`), `rule` (`medicine`, `dose`, `allergy`) |
| `generation` | when an answer was generated | `outcome`, `provider`, `inputTokens`, `outputTokens` (Gemini and Claude only) |
| `request` | once for every chat request, last | `outcome`, `status`, `mode` |
| `feedback` | for a thumbs up or down | `rating`, `mode` |

- `ms` is the duration of that stage. On `request` it runs until the last byte of the stream.
- `outcome`: `ok`, `error`, `aborted` (the visitor left or pressed Stop), `rate_limited`, `invalid_request`, and for the two records above `warning`, `exhausted`, `blocked`.
- `mode`: the reply mode. Emergency and declined replies have no `retrieval` or `generation` record; their `mode`
  (`emergency`, `out_of_scope`, `no_context`, ...) says why.
- `error`: an error name, database code or HTTP status. Never a message.

A few older lines have no request ID (rate limiter or session lookup failing, Gemini or Anthropic failures). They
hold error names, codes and statuses only.

## Privacy

The question, the answer, the history, keys, passwords, addresses, user ids and health details are never written.
`lib/rag/log.ts` copies only the fields above, and `tests/assistant-logging.test.js` checks the console output for
marked text. When adding a field, add it there too, and never add free text. `mode` is a coarse category
(`emergency`, `infant_feeding`, ...); it is not linked to a person here. What Vercel records about a request on its
own is outside these records.

## Feedback

Completed replies (except greetings) have thumbs up and down. `POST /api/chat/feedback` accepts exactly
`requestId`, `rating` (`up` or `down`) and `mode`, is rate limited (`FEEDBACK_RATE_LIMIT`) and only logs. The values
come from the browser and are not checked against an earlier request, so treat them as a signal, not as a count to
rely on. A changed vote writes a second record: the later one is the current vote.

## What is not computed

p50 and p95 latency, error rates and feedback ratios are not computed here. They need a log tool that can read
these lines (for example by exporting them from Vercel).
