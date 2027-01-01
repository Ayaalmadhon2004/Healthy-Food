<div align="center">

<img src="docs/banner.svg" alt="NutriFlow: eating well in Gaza, with what you have" width="100%">

<br>

![Next.js](https://img.shields.io/badge/Next.js_16-2b261f?style=flat-square&logo=nextdotjs&logoColor=f6f0e3)
![React](https://img.shields.io/badge/React_19-4d5a2c?style=flat-square&logo=react&logoColor=f6f0e3)
![Tailwind](https://img.shields.io/badge/Tailwind_4-6f7e44?style=flat-square&logo=tailwindcss&logoColor=f6f0e3)
![Prisma](https://img.shields.io/badge/Prisma_7-b5613c?style=flat-square&logo=prisma&logoColor=f6f0e3)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-934b2f?style=flat-square&logo=postgresql&logoColor=f6f0e3)
![Arabic + English](https://img.shields.io/badge/عربي_|_English-b68b35?style=flat-square)
[![CI](https://github.com/Ayaalmadhon2004/Healthy-Food/actions/workflows/ci.yml/badge.svg)](https://github.com/Ayaalmadhon2004/Healthy-Food/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-4d5a2c?style=flat-square)

**[What it does](#what-it-does)** ·
**[A look around](#a-look-around)** ·
**[Run it locally](#run-it-locally)** ·
**[How it's built](#how-its-built)** ·
**[Roadmap](#roadmap)** ·
**[Contributing](#contributing)**

[العربية](README.ar.md) · **English**

</div>

<br>

## Why this exists

Finding a hot meal in Gaza shouldn't depend on luck, and cooking with what's in the cupboard shouldn't depend on guesswork.

I built NutriFlow to put a few small, useful things in one calm place: where the community kitchens are serving today (and how much room is left), recipes that stretch short supplies, plain-language health advice, and a simple tracker for people who want to keep an eye on their calories, and an assistant that answers food and nutrition questions from sourced material instead of guessing.

It's written in **Arabic and English**, works on a phone, and keeps the interface quiet on purpose: white surfaces, olive-leaf green, embroidery red, very little noise.

<br>

## What it does

<table>
<tr>
<td width="50%" valign="top">

### 🍲 Community kitchens
See what each kitchen is serving today, at what time, and how much of the capacity the organiser entered is left. Filter by region (North, Gaza, Middle, Khan Younis, Rafah) and **reserve tomorrow's meal** so the kitchen knows how much to cook. Reservations run in a serializable transaction, so a kitchen can't be over-booked by two people at once.

</td>
<td width="50%" valign="top">

### 🥘 Recipes for short supplies
Fifteen Palestinian dishes (foul medames, mujaddara, cauliflower maqluba, musakhan and more) with cooking time, calories, a nutrition breakdown, ingredients and steps. Filter by meal type, then save the ones you like to your favourites.

</td>
</tr>
<tr>
<td valign="top">

### 📊 Meal tracker
Log what you eat, set your own daily calorie goal (800 to 6,000), and watch the bar fill. A monthly view shows your average intake and how many days you stayed on track.

</td>
<td valign="top">

### 🩺 Doctors and appointments
Browse physicians and dietitians, check where they work and when they're available, then request a visit. Doctors confirm or complete requests from their own dashboard, and patients get a notification when the status changes.

</td>
</tr>
<tr>
<td valign="top">

### 💧 Health tips
Eighteen short pieces on safe water, handwashing, oral rehydration, breastfeeding and feeding babies, spotting malnutrition, pregnancy, diabetes and blood pressure with limited food, food safety without a fridge, sleep and stress, and safe cooking fuel.

</td>
<td valign="top">

### 📍 Area reports
Residents can report a neighbourhood or camp that distribution isn't reaching. Kitchen organisers review each report and mark it *pending*, *seen* or *investigated*.

</td>
</tr>
<tr>
<td colspan="2" valign="top">

### 🤖 Nutrition assistant
Ask a question in Arabic or English ("my child has diarrhoea, what do I do?", "how do I make water safe to drink?") and get a short answer built **only from the knowledge base**: the app's own recipes, tips and kitchens plus 33 curated documents on nutrition and food safety in Gaza (WHO, UNICEF, the Nutrition Cluster, IPC, CDC), each with its source. Every sentence carries a `[1]`-style citation. If the sources do not cover a question it says so instead of guessing, urgent signs ("my baby is not breathing") get a fixed "go to the nearest clinic now" reply, and it never gives medication doses. **Free to run**: no API key is needed. See [docs/assistant-setup.md](docs/assistant-setup.md).

</td>
</tr>
</table>

**Also in the box:** installable PWA with an offline page · full RTL layout for Arabic · support tickets · SEO (sitemap, robots, Open Graph, JSON-LD) · gentle motion that switches off when the visitor asks for reduced motion.

<br>

## A look around

> The screenshots below were taken from the running app before the current colour theme.

### The home page

<p align="center">
  <img src="docs/screenshots/home.png" alt="NutriFlow home page" width="760">
</p>

### Arabic, right to left

<p align="center">
  <img src="docs/screenshots/home-ar.png" alt="NutriFlow home page in Arabic, laid out right to left" width="760">
</p>

### Kitchens, recipes, tips and doctors

<table>
<tr>
<td width="50%"><img src="docs/screenshots/kitchens.png" alt="Community kitchens with reservation cards"><br><sub><b>Community kitchens.</b> Today's menu, serving time, meals left and a reserve button.</sub></td>
<td width="50%"><img src="docs/screenshots/recipes.png" alt="Recipe list with meal-type filters"><br><sub><b>Recipes.</b> Filter by breakfast, lunch, dinner or snack. Tap the heart to save one.</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/recipe-detail.png" alt="A single recipe with nutrition and steps"><br><sub><b>Recipe detail.</b> Time, calories, nutrition, ingredients and instructions.</sub></td>
<td><img src="docs/screenshots/tips.png" alt="Health tips"><br><sub><b>Health tips.</b> Short, practical and written to be read quickly.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/screenshots/doctors.png" alt="Doctors list with specialties and availability"><br><sub><b>Doctors.</b> Specialty, workplace, availability, and a button to request an appointment.</sub></td>
</tr>
</table>

### Signed in

<table>
<tr>
<td width="50%"><img src="docs/screenshots/tracker.png" alt="Meal tracker with a calorie progress bar"><br><sub><b>Meal tracker.</b> Today's goal, a progress bar and the day's meals.</sub></td>
<td width="50%"><img src="docs/screenshots/dashboard.png" alt="Personal dashboard"><br><sub><b>Dashboard.</b> A small menu that changes with your role.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/screenshots/org-dashboard.png" alt="Kitchen management table for organisations"><br><sub><b>Kitchen management.</b> Organisers add, edit and remove their kitchens and see capacity at a glance.</sub></td>
</tr>
</table>

<br>

## Run it locally

You'll need **Node.js 22.18 or newer** (the unit tests import TypeScript directly), a **PostgreSQL** database with the **`vector` extension** (Supabase has it; locally the `pgvector/pgvector:pg16` Docker image does) and a **Supabase** project for sign-in.

```bash
git clone https://github.com/Ayaalmadhon2004/Healthy-Food.git
cd Healthy-Food

cp .env.example .env     # then fill in the values below
npm install              # also runs prisma generate

# One statement, in the Supabase SQL editor or psql (the schema has a vector column):
#   CREATE EXTENSION IF NOT EXISTS vector;
npx prisma db push       # create the tables
npx prisma db seed       # sample data. It wipes content tables, so it refuses a database with users
npm run ingest           # build the assistant's knowledge base from the database and data/knowledge
npm run dev              # http://localhost:3000
```

> **The seed is destructive.** It deletes kitchens, reservations, appointments, doctors, recipes, tips and favourites before writing the sample data, so never point it at your live database. It stops if the database already has users or appointments; `SEED_FORCE=1 npx prisma db seed` overrides that.

**Roles.** Everyone who signs up is a `USER`. To make the first administrator, or a kitchen organiser, change the role in SQL after signing up:

```sql
UPDATE "User" SET role = 'ADMIN' WHERE email = 'you@example.com';  -- or 'ORG'
```

An administrator can then connect a doctor's profile to their account from **Dashboard → Doctor accounts**.

Without the last two setup steps everything except the assistant works; the assistant still greets you but answers real questions with "not available right now". If it does, see the troubleshooting table in [docs/assistant-setup.md](docs/assistant-setup.md): the server log line `chat: retrieval failed:` ends with a database error code that tells you which step is missing. Kitchens saved in the app update the assistant by themselves; recipes, tips and the documents in `data/knowledge/` are picked up by a nightly job on Vercel, or run `npm run ingest`.

<details>
<summary><b>Environment variables</b></summary>

<br>

| Variable | What it's for |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string, used by the app, the seed and the Prisma CLI. Prisma's `db push` reads this one too, so point it at a direct or session-mode connection while you run it |
| `DIRECT_URL` | Only read by the live assistant evaluation (`tests/eval/run-live.mjs`) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase client |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only. Used by sign-up to create users |
| `CRON_SECRET` | Required in production for `/api/cron/keep-alive` and the nightly `/api/cron/sync-knowledge` (`Authorization: Bearer <secret>`) |
| `NEXT_PUBLIC_SITE_URL` | Public origin, used for canonical URLs, Open Graph, sitemap and robots |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional. A free Google AI Studio key makes the assistant's wording smoother; without it answers are assembled from the sources |
| `LLM_PROVIDER` | Optional. `extractive` (default), `gemini` or `anthropic`. `anthropic` is paid and is never chosen unless set |
| `LLM_DAILY_LIMIT_PER_USER`, `LLM_DAILY_LIMIT_TOTAL` | Optional. Daily Gemini and Claude calls per user or IP (default 20) and for the site (default 200). After that, answers are assembled from the sources |
| `RAG_RETRIEVER` | Optional. `memory` (default, needs no model) or `pgvector` (database-side search with a local embedding model) |

</details>

<details>
<summary><b>Scripts</b></summary>

<br>

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (webpack) |
| `npm run build` · `npm start` | Production build, and server on port 3001. The build reads the seeded database |
| `npm run ingest` | Rebuild the assistant's knowledge base (recipes, tips, kitchens and `data/knowledge/*.json`). Add `-- --dry-run` to validate the documents without a database |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` for the app and the service worker |
| `npm test` | Unit tests with the Node test runner: dates, capacity, rate limiting, appointments, meals, kitchens, reports, locales, and the assistant (safety, retrieval quality, prompt, streaming, chunking) and more |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and a build against a throwaway PostgreSQL (the `pgvector/pgvector:pg16` image, with the `vector` extension created before `db push`) on every pull request.

</details>

<br>

## How it's built

| | |
| --- | --- |
| **Framework** | Next.js 16 (App Router), React 19, Server Actions and Route Handlers |
| **Styling** | Tailwind CSS 4 with a small set of design tokens (see below) |
| **Data** | PostgreSQL through Prisma 7 |
| **Auth** | Supabase Auth with session cookies. Roles: `USER`, `ORG`, `ADMIN`, `DOCTOR` |
| **Assistant** | Retrieval-augmented answers: BM25 plus character n-gram similarity over a Postgres knowledge base, safety triage before any retrieval, fixed replies for emergencies, greetings and out-of-scope questions, streamed over Server-Sent Events. No model required (`lib/rag/`) |
| **State and validation** | Zustand, Zod |
| **Icons and fonts** | Lucide, Alexandria and IBM Plex Sans Arabic (all bundled, no network at build time) |
| **PWA** | Serwist service worker (`app/sw.ts`), generated at build time and disabled in dev |

### A few decisions worth knowing about

- **Identity comes from the session.** Server Actions and API routes read the user from the Supabase session in `lib/auth.ts` and never trust a user id sent by the browser. Kitchen management and area reports are limited to `ORG` and `ADMIN`.
- **Language lives in the URL.** Every page is under `/en/...` or `/ar/...`. A bare path like `/recipes` redirects using the `lang` cookie, then `Accept-Language`, then English. The decision is made in `proxy.ts`.
- **Gaza time.** "Today", "tomorrow" and monthly statistics use the `Asia/Gaza` timezone (`lib/dates.ts`), whatever the server's clock says.
- **No double-booking.** Reservations run in a serializable transaction with retry. Doctors accept at most 10 appointment requests per day, and bookings are limited to the next 60 days.
- **Messy data is welcome.** Kitchen capacity is stored as a number, but older values such as `"350-500 families"` or `{ en, ar }` are still read correctly (`lib/capacity.ts`).
- **Rate limiting** protects login, sign-up and the assistant (`lib/rateLimit.ts`).
- **The assistant answers only from its sources.** A question is checked for emergencies, prompt injection and off-topic requests first; then passages are retrieved, and anything below a relevance cutoff is declined with "I could not find reliable information". Stored text and chat history are treated as untrusted. Answers are free by default and follow the language of the message, not the page.
- **The curated documents were gathered through web search summaries**, not the original pages, so each one is dated with its access date. Check a document against its `sourceUrl` before relying on it for anything important (see [docs/knowledge-base.md](docs/knowledge-base.md)).

### The look

The palette is white and near-white surfaces with a deep olive-leaf green as the working colour, embroidery red for emphasis, lentil yellow for underlines and sea blue for information. Surfaces are flat and separated by thin lines rather than shadows, cards are rounded, buttons are pills, and headings never go heavier than semibold. The tokens live in `app/globals.css`.

| Paper | Paper deep | Ink | Olive | Olive light | Red | Yellow | Sea |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| ![#fbfbf8](https://img.shields.io/badge/%20%20%20%20%20%20-fbfbf8-fbfbf8?style=flat-square) | ![#f1f4ee](https://img.shields.io/badge/%20%20%20%20%20%20-f1f4ee-f1f4ee?style=flat-square) | ![#15211b](https://img.shields.io/badge/%20%20%20%20%20%20-15211b-15211b?style=flat-square) | ![#1e5b43](https://img.shields.io/badge/%20%20%20%20%20%20-1e5b43-1e5b43?style=flat-square) | ![#6ba287](https://img.shields.io/badge/%20%20%20%20%20%20-6ba287-6ba287?style=flat-square) | ![#b0302a](https://img.shields.io/badge/%20%20%20%20%20%20-b0302a-b0302a?style=flat-square) | ![#f2b33d](https://img.shields.io/badge/%20%20%20%20%20%20-f2b33d-f2b33d?style=flat-square) | ![#2a6f8f](https://img.shields.io/badge/%20%20%20%20%20%20-2a6f8f-2a6f8f?style=flat-square) |

Motion is kept light: content fades in as you scroll, numbers count up, progress bars fill, hearts pop when you save a recipe. All of it is skipped when the browser asks for reduced motion.

### Project layout

```text
Healthy-Food/
├─ app/                 pages under [lang]/, API routes, Server Actions (app/actions)
├─ components/          shared UI, plus dashboard, kitchen, recipes and tracker pieces
├─ context/ hooks/ store/   language, user and favourites state
├─ lib/                 prisma, supabase, auth, dates, capacity, rate limiting, validation
├─ lib/rag/             the assistant: safety, retrieval, prompt, answer generation, chunking
├─ data/knowledge/      curated, sourced documents the assistant reads (JSON, Arabic and English)
├─ scripts/             ingest-knowledge.ts, which builds the knowledge base
├─ locales/             en.json and ar.json
├─ prisma/              schema, seed and rag-setup.sql
├─ tests/               unit tests and the assistant's evaluation set (tests/eval)
├─ docs/                documentation wiki (start at docs/index.md), banner and screenshots
├─ .github/             CI workflow, issue and pull request templates
├─ public/              images, illustrations, icons, manifest
└─ proxy.ts             language routing, session refresh and route protection
```

<br>

## Roadmap

- [ ] Check every curated document against its original page and add the topics still missing (formula with limited water, feeding children 6-24 months, storing flour and lentils without a fridge)
- [ ] An assistant screenshot taken from a running, populated instance
- [ ] Nutrition plans tailored to a person's health data
- [ ] A space for neighbours to share local health tips
- [ ] Better reports for aid organisations on how distribution is going

<br>

## Contributing

Fixes, translations, recipes and tips are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Aya Almadhon

<br>

<div align="center">

Made with care by **[Aya Almadhon](https://github.com/Ayaalmadhon2004)**

<sub>NutriFlow shares general nutrition guidance. It does not replace a doctor.</sub>

</div>
