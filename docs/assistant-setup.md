---
title: Assistant: free setup
type: operation
created: 2026-11-04
updated: 2026-12-29
sources:
  - code: lib/rag/providers.ts
  - code: lib/rag/budget.ts
  - code: prisma/rag-setup.sql
  - code: lib/rag/chat.ts
verified_at: d2d86b7
---

# Nutrition assistant: free setup

Everything runs at no cost by default.

| Piece | Cost | How |
| --- | --- | --- |
| Retrieval | free | default: in-memory BM25 plus n-gram similarity, no model and no extension. Optional `RAG_RETRIEVER=pgvector`: local e5 model (~100 MB download) with pgvector |
| Database | free tier | Postgres + pgvector on Supabase |
| Answers | free | assembled from the knowledge base itself (no model, nothing can be invented) |
| Smoother answers (optional) | free tier | add `GEMINI_API_KEY` from Google AI Studio |
| Claude (optional) | **paid** | only with `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` |

## Environment variables

- `LLM_PROVIDER`: `extractive` (default) | `gemini` | `anthropic`. If unset, `gemini` is used when `GEMINI_API_KEY` exists, otherwise `extractive`. Anthropic is never chosen automatically.
- `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`; free-tier model names change, set it to a current one).
- `LLM_DAILY_LIMIT_PER_USER` (default 20), `LLM_DAILY_LIMIT_TOTAL` (default 200): see "Daily model budget" below.
- `RAG_RETRIEVER`: `memory` (default) or `pgvector`. Switching to `pgvector` needs `npm run ingest` again so vectors are stored.
- `RAG_MODEL_CACHE_DIR`, `RAG_DISABLE_EMBEDDINGS=1`: only used in `pgvector` mode.

Local development and CI need a Postgres with the `vector` extension (for example the `pgvector/pgvector:pg16` image); with plain `postgres:16`, `prisma db push` fails with `type "vector" does not exist`.

## Daily model budget

Gemini and Claude calls are counted per user or IP and for the whole site, each in a 24-hour window that starts with
its first call (rows `llm:day:...` in `rate_limits`). A warning is logged at 80% ([[assistant-logs]]). Once either
budget is spent the visitor still gets an answer, assembled from the knowledge base. The key-less provider is not
counted, and emergency and other fixed replies never call a model. If the database cannot count the call, no model
call is made and the key-less answer is given, so an outage cannot make paid calls unlimited.

The defaults are a guess at a safe size, not a measured one: set the total to what your Gemini quota or Claude budget
allows. Visitors who share an address share its 20.

## What the setup commands create

`npx prisma db push` creates the `knowledge_chunks` table from `prisma/schema.prisma` (a `vector(384)` column, a unique `sourceKey`, an index on `kind, lang`). It needs the `vector` extension to exist first. The two index statements at the end of `prisma/rag-setup.sql` are only used by `RAG_RETRIEVER=pgvector`; skip them in the default mode. Prisma does not know about them, so a later `db push` may offer to drop them.

## First run

1. Run `prisma/rag-setup.sql` in the Supabase SQL editor (its `vector` extension is still required by the table definition, even when the default retriever never uses it).
2. `npx prisma db push`, then run the two index statements at the end of `prisma/rag-setup.sql`.
3. `npm run ingest` (recipes, tips, kitchens and `data/knowledge/*.json`).
4. Start the app and open `/ar/assistant` or `/en/assistant`.

See `docs/knowledge-base.md` for adding documents and `docs/assistant-evaluation.md` for the tests.

## Troubleshooting: "The assistant is not available right now"

That message usually means retrieval failed, not that the question was refused. Find the server log line `chat: retrieval failed:` (Vercel: Logs, filter on `/api/chat`). It holds only error names, kinds and codes, for example `KnowledgeStoreUnavailableError <- PrismaClientKnownRequestError P2010 42P01 TableDoesNotExist`. `P2010` alone only says that a query failed; read what follows it. Prisma's own `prisma:error` lines next to it carry the full database message.

| Log line contains | Meaning | Fix |
| --- | --- | --- |
| `42P01 TableDoesNotExist` | table `knowledge_chunks` does not exist | run `prisma/rag-setup.sql`, then `npx prisma db push` |
| `DatabaseNotReachable` | `DATABASE_URL` is missing or its host or port is wrong or unreachable | set `DATABASE_URL` (and `DIRECT_URL`) in the host's environment variables, then redeploy |
| `28P01`, `28000` or `3D000` | wrong password, user or database name | correct `DATABASE_URL`, then redeploy |
| `42704` (`pgvector` mode) | the `vector` extension is missing | `CREATE EXTENSION vector;` (rag-setup.sql) |
| `Error` and nothing else | usually the retrieval timeout (`RETRIEVE_TIMEOUT_MS`): database too slow to answer | check the connection string (use the pooled one on serverless) |

If there is no log line and every question gets "no reliable information", the table may exist but be empty: run `npm run ingest` against that database.

A preview deployment needs its own environment variables; a production-only variable is not visible to previews.
