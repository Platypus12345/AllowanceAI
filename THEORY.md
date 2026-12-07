# THEORY.md — File Map + Viva Answers

Quick revision sheet. **Part 1** = which file holds what. **Part 2** = short answers
to likely questions. Every number here was read from the actual source.

---

# PART 1 — WHERE THINGS ARE

## The 4 services

| Service | Folder | Tech | Deployed on |
|---|---|---|---|
| Web app | `client/` | React 19 + Vite + Tailwind (PWA) | Vercel |
| API | `server/` | Node + Express 5 + Prisma | Render |
| AI service | `ai-service/` | Python + FastAPI + LangGraph | Render |
| Mobile | `mobile/` | Expo SDK 54 / React Native 0.81 | EAS Build (APK) |

```
Android SMS ─┐
             ├─> server/ ──> PostgreSQL ──> ai-service/ ──> LLM (OpenRouter)
Setu AA ─────┤      │          ▲   │
Web form ────┘      │          │   └─ documents (vectors + full-text)
                    └─ websocket push ─> client/
```

## RAG — all in `ai-service/rag/`

| What | File |
|---|---|
| Hybrid retrieval + RRF SQL | [retrieval.py](ai-service/rag/retrieval.py) |
| Embedding model | [embeddings.py](ai-service/rag/embeddings.py) |
| LangGraph (3 nodes) + grounding check | [graph.py](ai-service/rag/graph.py) |
| Exact numbers from SQL | [facts.py](ai-service/rag/facts.py) |
| Row → sentence to embed | [render.py](ai-service/rag/render.py) |
| Writes `documents` rows | [indexer.py](ai-service/rag/indexer.py) |
| LLM adapter | [llm.py](ai-service/rag/llm.py) |
| Model names, RRF k | [settings.py](ai-service/rag/settings.py) |
| HTTP routes | [api.py](ai-service/rag/api.py) |

Server calls it via [assistantClient.js](server/services/assistantClient.js).
UI: [AssistantPanel.jsx](client/src/components/AssistantPanel.jsx) (web),
[ai.tsx](mobile/app/(tabs)/ai.tsx) (mobile).

## SMS parsing

| What | File |
|---|---|
| **Phone parser (TS)** | [mobile/src/services/smsParser.ts](mobile/src/services/smsParser.ts) |
| **Server parser (JS)** | [server/services/smsParser.js](server/services/smsParser.js) |
| **Parity test (they must agree)** | [server/tests/smsParser.parity.test.js](server/tests/smsParser.parity.test.js) |
| Reads inbox + background task | [smsListener.android.ts](mobile/src/services/smsListener.android.ts) |
| Permission request | [smsPermissions.android.ts](mobile/src/services/smsPermissions.android.ts) |
| Scan orchestration | [SMSContext.tsx](mobile/src/context/SMSContext.tsx) |
| Confirm sheet UI | [SMSConfirmSheet.tsx](mobile/src/components/SMSConfirmSheet.tsx) |
| Save + duplicate detection | [ingestService.js](server/services/ingestService.js) |
| Offline retry queue | [offlineSync.ts](mobile/src/services/offlineSync.ts) |

## Money maths

| What | File |
|---|---|
| Safe-to-spend, plan rate, score | [spendingHealth.js](server/services/spendingHealth.js) |
| Subscription detection | [recurringDetector.js](server/services/recurringDetector.js) |
| Dashboard + Redis cache | [dashboardService.js](server/services/dashboardService.js) |
| Calendar heatmap | [calendarService.js](server/services/calendarService.js) |
| Public share links | [shareService.js](server/services/shareService.js) |
| Websocket push | [realtime.js](server/services/realtime.js) |
| Setu bank linking (sandbox) | [setuAdapter.js](server/services/setuAdapter.js) |

## Auth + config

| What | File |
|---|---|
| Login / register / Google OAuth | [auth.js](server/routes/auth.js) |
| JWT check | [verifyJWT.js](server/middleware/verifyJWT.js) |
| Database schema | [schema.prisma](server/prisma/schema.prisma) |
| Migrations | `server/prisma/migrations/` |
| Deploy config | [render.yaml](render.yaml), [mobile/eas.json](mobile/eas.json) |

---

# PART 2 — DATABASE

## What we use

**PostgreSQL** (Supabase free tier) with the **pgvector** extension.
**Redis** for caching only — if it's down, everything still works.
There's also a legacy v1 MongoDB, now optional; the server boots fine without it.

## The 12 tables

| Table | Holds |
|---|---|
| `users` | account, password hash, monthly allowance |
| `transactions` | every spend/credit — the core table |
| `categories` | food, travel, etc. |
| `budgets` | per-category limits |
| `goals` | savings targets |
| `documents` | **embeddings + text for the AI assistant** |
| `linked_accounts` | Setu bank connections |
| `notifications` | in-app alerts |
| `badges` / `user_badges` | gamification |
| `share_links` | public month links |
| `audit_log` | who did what |

## Key design points

**Sign convention:** `amount > 0` = money out (spend), `amount < 0` = money in.
One rule, used identically by the SMS parser, Setu adapter, dashboard and the AI
service. Everything else follows from it.

**Duplicate handling:** `is_duplicate_flag` is a **flag, not a delete**. If the same
amount + merchant appears within ±48 hours, it gets flagged but kept — so the user
can see the evidence. Every total filters `is_duplicate_flag = false`.

**Indexes that matter:**
- `transactions(user_id, occurred_at)` — every dashboard query
- `documents` HNSW on `embedding` — vector search
- `documents` GIN on `chunk_tsv` — keyword search
- `documents(user_id, source_type, source_id)` — re-indexing one transaction

**The clever bit:** `documents.chunk_tsv` is a `GENERATED ALWAYS ... STORED` column.
Postgres computes the keyword index from `chunk_text` automatically, so application
code *cannot* forget to update it. No trigger, no drift possible.

**Q: Why one database for two services (Node + Python)?**
Because they share the data. Splitting it would mean syncing it. Prisma owns the
schema; Python only reads `transactions` and read/writes `documents` with raw SQL.
Ownership is one-directional, which is what keeps it safe.

**Q: Why pgvector instead of Pinecone/Chroma?**
The vectors sit in the same database as the transactions they describe — one backup,
one consistency model, and hybrid search is **one SQL query** instead of joining two
systems. A separate vector DB could silently drift out of sync with the rows.

---

# PART 3 — DEPLOYMENT

## Where each piece runs

| Piece | Host | Notes |
|---|---|---|
| `client/` | **Vercel** | auto-deploys on push to `main` |
| `server/` | **Render** (Node) | `npm install` → `npm start` |
| `ai-service/` | **Render** (Python) | `pip install -r requirements.txt` → `uvicorn` |
| Database | **Supabase** | PostgreSQL + pgvector |
| Mobile | **EAS Build** | `preview` profile → installable APK |

Config: [render.yaml](render.yaml) (both Render services), [mobile/eas.json](mobile/eas.json).

## Two database URLs, and why

- `DATABASE_URL` → **transaction pooler**, port 6543, ends `?pgbouncer=true` — normal app queries
- `DIRECT_URL` → **session pooler**, port 5432 — migrations only

Prisma migrations need a direct connection because pooled connections can't hold the
advisory locks migrations use. Python's `psycopg` chokes on `?pgbouncer=true` (libpq
rejects unknown params), so `normalise_dsn()` in `settings.py` strips it — that's why
both services share one env var instead of drifting apart on two.

## Secrets

Every secret in `render.yaml` is `sync: false` — Render never reads a value from the
file, so **no secret is ever in the repo**. `.env` is gitignored; only `.env.example`
with placeholders is committed. `JWT_SECRET` uses `generateValue: true` and must stay
stable — regenerating it logs every user out.

## Migrations are manual

`render.yaml` deliberately does **not** run `prisma migrate deploy` on deploy. It's a
separate reviewed step, so a bad push can never silently alter the production database.

## Knowing what's live

`GET /api/health` returns:
```json
{"status":"ok","dbReady":true,"commit":"a8d5480"}
```
The `commit` field exists because of a real incident: the phone parsed an SMS fine,
the server rejected it, and there was no way to tell if the fix had deployed.

## Free-tier reality

Render free instances **sleep**. First request after idle takes ~23 seconds (measured);
warm requests ~0.5s. The client timeout is 30s to survive that. This is why the
assistant has an explicit "unreachable" state instead of just failing.

---

# PART 4 — VIVA ANSWERS

## Architecture

**Q: Why 4 services?**
Web and mobile are different runtimes — given. The AI service is Python because the
embedding model and LangGraph have no good Node equivalent. The API is Node because
Prisma and the business rules live there. The split follows **language boundaries**,
not microservice fashion.

**Q: How do services authenticate to each other?**
Users carry a JWT. The API→AI-service hop uses a shared `INTERNAL_API_TOKEN`. The AI
service is never exposed to browsers, and the user's JWT is deliberately not
forwarded — so a compromised AI service can't mint sessions.

**Q: What breaks if something goes down?**
Nothing fatal. Redis down → recompute from Postgres. Websocket down → refetch
manually. AI service down → assistant says unreachable, rest works. Phone offline →
queue and upload later. Only Postgres is non-negotiable.

## End-to-end flow

**Q: Walk me through one transaction.**
1. Bank SMS arrives → app reads inbox
2. Phone parses it locally (amount, merchant, date)
3. Confirm sheet shows it — **nothing saved until the user taps Add**
4. App uploads the **raw SMS text**, not the parsed result
5. Server re-parses it and checks for duplicates
6. Row saved to PostgreSQL
7. Websocket tells open dashboards to refetch
8. Row is embedded into `documents` so the AI can find it

**Q: Why re-parse on the server instead of trusting the phone?**
Security — a client-supplied amount is user input. Correctness — the server holds the
authoritative copy. The cost is the two parsers could disagree, which is exactly what
the parity test prevents.

---

## RAG pipeline

**Q: Describe it.**
Ingest: transaction row → one sentence → 384-dim vector → `documents` table.
Query: `retrieve → rules → generate` (LangGraph, 3 nodes).

**Q: Why no chunking?**
The source is structured rows, not prose. Sliding-window chunking gave 80–94% token
overlap, which stuffs near-duplicate text into the prompt and causes hallucinated
numbers. **One row = one sentence = one vector.**

**Q: Which embedding model?**
`BAAI/bge-small-en-v1.5`, 384 dimensions, run via **fastembed (ONNX)** instead of
sentence-transformers. Same model, but ONNX is ~203 MB vs torch's ~1 GB — torch
doesn't fit Render's free tier. Loaded once per process behind a lock.

**Q: What is hybrid retrieval?**
Two searches over the same table:
- **Dense** — pgvector cosine distance (HNSW index) → catches meaning
- **Keyword** — Postgres full-text `ts_rank_cd` (GIN index) → catches exact names

Vectors are bad at rare proper nouns. "ZORVEX PANTRY" or a UPI handle needs keyword
matching; "food delivery" matching "Zomato" needs vectors. You need both.

**Q: How are they combined?**
**Reciprocal Rank Fusion:** `score = Σ 1/(k + rank)`, `k = 60`.

The key idea: RRF uses **ranks, not scores**. There's no sensible way to compare a
`ts_rank_cd` value to a cosine distance — different scales, different units. Ranking
sidesteps the problem entirely.

**Q: Any tricky bugs in that query?**
Yes — four silent ones:
1. HNSW + a `user_id` filter can return **fewer than k rows** (index searched first,
   filter applied after). Fixed with `hnsw.iterative_scan = 'relaxed_order'`.
2. Equal scores came back in random order → flaky tests. Fixed with an `id ASC` tiebreak.
3. The user filter had to go **inside both CTEs**, not just the outer query.
4. `websearch_to_tsquery` joins terms with **AND**, so "how much did I spend at ZORVEX
   PANTRY" needed every word present — matched nothing. **The keyword arm was silently
   dead.** Rewritten to OR. Found by a test, never by a crash.

**Q: Why LangGraph if the graph is linear?**
It is linear on purpose — no loops, no tools, no planner. For "answer a question about
my own spending" there is nothing to plan. An agentic loop would add latency, cost and
randomness for nothing. LangGraph's value here is that each node is a plain testable
function and the LLM is injected, so everything except `generate` tests with no API key.

**Q: Where do the numbers in an answer come from?**
**Not from RAG.** `facts.py` runs direct SQL for totals. RAG supplies *context*;
SQL supplies *arithmetic*. A retrieved sentence proves a transaction exists — it isn't
the authority on the month's total.

**Q: How do you stop hallucination?**
`answer_is_grounded()` pulls every number out of the model's answer and checks it
appears in the facts or retrieved text. Unsourced numbers are returned as
`ungrounded_numbers` and **shown, not hidden**. Citations carry `found_by` so you can
see which search arm found each source.

**Q: Which LLM?**
`openai/gpt-4o-mini` via OpenRouter. The code speaks the OpenAI chat format, which
OpenRouter, Groq, Together and local llama.cpp all accept — so swapping provider is an
env var, not a rewrite.

---

## SMS parsing

**Q: Why regex, not ML?**
Bank SMS is machine-generated from a handful of templates — a format, not natural
language. Regex is deterministic, debuggable, runs offline in microseconds, and costs
nothing. ML would need labelled Indian bank SMS, run slower, fail unpredictably, and
would mean **sending the user's bank messages to a server** to classify them.

**Q: Walk through the parse.**
1. Is the sender a bank? (allowlist: `HDFCBK`, `CANBNK`, `SBIINB`…)
2. **Strip the balance tail** ← most important step
3. Debit, credit or refund? (verbs + `Dr.`/`Cr.`)
4. Extract the amount
5. Extract the merchant
6. Guess a category

**Q: What's the balance-tail bug?**
Indian SMS ends with your balance: *"debited by Rs 500.00 … Avl Bal Rs 12,345.67"*.
The balance is **bigger** than the spend, so naive amount-matching reads ₹12,345 as
the payment. It's the worst kind of bug — silently plausible. So the balance is cut
off *before* any amount is extracted.

**Q: A bug real data revealed?**
One Canara SMS failed four ways at once: `Dr.` wasn't recognised, the tail said bare
`Bal` not `Avl Bal`, the merchant regex didn't stop at `;`, and `CANBNK` was missing
from the sender list. **Any single fix would have changed nothing** — the message would
still have been dropped. Only found by running the real SMS.

**Q: How do you avoid catching OTPs and promos?**
Three filters: bank sender allowlist, required transaction verb, required amount. The
test corpus includes OTPs and promos as **negative controls** that must return `null`.

**Q: Why isn't it instant?**
`expo-background-fetch`'s interval is a *request*, not a guarantee. Android Doze
stretches it past 15 minutes and OEM battery managers (Realme, Xiaomi) kill it
outright. So the UI honestly says "checks every few minutes". Truly instant needs a
native `SMS_RECEIVED` receiver — **known limitation, deliberately deferred.**

**Q: What if the bank sends no SMS?**
If the payment only triggered an app push notification, there's nothing to parse.
Reading other apps' notifications needs `NotificationListenerService` — a much more
invasive permission. Not implemented.

---

## The maths

**Q: Explain safe-to-spend.**
`remaining ÷ days left` (today included, floored at 1 day so the last day isn't a
divide-by-zero).

**Q: Isn't that a moving goalpost?**
Yes — that was a real flaw. Overspending **lowers** the daily figure, and the smaller
number is then shown as if it were always the plan. So `planRatePerDay`
(`budget ÷ days in month`) is shown alongside and **never moves**. The gap between
them is the feedback: *"planned ₹323/day, now ₹192/day."* It works both ways — an
underspent week pushes the rate above plan, which is earned slack.

Rejected: **weekly envelopes** (the rollover question is wrong either way) and
**smoothed recovery** (implies more money than exists).

**Q: What if no allowance is set?**
Everything returns `null` and the app asks for one. There is no safe daily spend when
nobody has said what there is to spend. v1 computed `0 - spent`, so one ₹349 coffee on
a fresh account looked like a financial emergency.

**Q: Explain subscription detection.**
Group by merchant, then require all four:
1. **≥3 charges** — two points fit any pattern, three can disagree
2. Gaps cluster around one period, judged by the **median** (one missed month doubles
   a gap and would drag a mean)
3. Every gap within **±7 days** (billing dates drift — weekends, short February)
4. Amounts agree within **20%**

Rule 4 does the real work: without it, the feature becomes "shops you visit" instead
of "things you pay for".

**Q: A bug you inherited?**
v1 computed `spentToday / dailyLimit` behind a `> 0` guard. The limit hits ≤0 *exactly
when you've spent your whole allowance*, so the guard forced the ratio to 0 → status
"SAFE" → score 100. **Blow your entire budget and v1 congratulated you.** Now running
out is its own state, pinned by a test.

---

## Testing

**Q: Test strategy?**
22 server test files using Node's built-in `node --test` (no Jest). Files ending
`.persistence.test.js` run against **live Postgres**, not mocks. Python side uses
pytest. Every bug fix ships with a regression test **confirmed to fail on the old
code** — a test that passes before the fix proves nothing.

**Q: Most interesting test?**
The parity test. It compiles the mobile TypeScript and runs one corpus through **both**
parsers, failing if they disagree on amount, direction or merchant. It tests a property
("the phone and server must agree"), not a value. Without it the confirm sheet and the
dashboard could show different numbers for the same payment.

---

## Curveballs

**Q: Isn't reading SMS a privacy problem?**
It's the most sensitive thing the app does, so: permission is requested at runtime with
a reason, **parsing happens on the device**, only bank senders are considered, nothing
uploads until you confirm, and there's a log of every message the app looked at. What
*is* uploaded on confirm is the raw SMS body — a deliberate trade for server-side
correctness, worth stating plainly.

**Q: How would it scale to 100k users?**
What breaks first: (1) embedding on the request path — move to a queue; (2) HNSW index
memory as `documents` grows — partition by user or switch to IVFFlat; (3) one Node
process holding all websockets — needs shared pub/sub. None matter at this scale, and
building for them early would have been the wrong call.

**Q: What would you do differently?**
Write the parity test first. Both parsers existed and diverged before anything checked
they matched. **When the same rule is written twice in two languages, the test that
they agree is the only thing making the duplication safe.**

**Q: What are you proudest of?**
The failures are visible. Unsourced AI numbers are flagged, not hidden. No allowance
means no score instead of a fake verdict. Duplicates are flagged, not silently deleted.
`/api/health` reports the deployed commit. "It won't guess" is enforced by code in
specific files, not by a slogan.

---

# CHEAT SHEET

| Thing | Value |
|---|---|
| Embedding model | `BAAI/bge-small-en-v1.5`, 384 dims, fastembed/ONNX |
| Vector index | HNSW, cosine |
| Keyword index | GIN over generated `tsvector` |
| Fusion | RRF, `k = 60` |
| LLM | `openai/gpt-4o-mini` via OpenRouter |
| Graph | LangGraph, 3 linear nodes |
| Passwords | bcrypt, 10 rounds |
| Sessions | JWT, 30-day expiry |
| Share links | 32 random bytes, SHA-256 hash stored |
| Duplicate window | ±48 hours |
| Subscriptions | ≥3 charges, ±7 day gap, ±20% amount |
| Cache | Redis, 60s TTL, fail-open |
| DB | PostgreSQL + pgvector (Supabase) |
| Hosting | Vercel (web), Render (API + AI), EAS (APK) |
