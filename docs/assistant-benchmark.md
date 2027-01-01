---
title: Assistant benchmark log
type: operation
created: 2027-01-01
updated: 2027-01-01
sources:
  - code: tests/eval/run-benchmark.mjs
  - code: tests/eval/score.mjs
  - code: tests/eval/questions.json
---

# Nutrition assistant: benchmark log

Where the free assistant (`extractive` provider, default retriever, local database) stands on the questions in
`tests/eval/questions.json`. Append-only, newest at the bottom; entries are written by `npm run benchmark`. How the
questions are scored is described in [[assistant-evaluation]]. Every `allergy_ingredients` question is required to pass.

```
npm run ingest                                   # knowledge base from the local database
npm run benchmark -- --note "what changed"       # appends an entry below
npm run benchmark -- --dry-run                   # prints only
```
