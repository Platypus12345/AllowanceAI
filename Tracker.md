# AllowanceAI — Tracker.md

> **Instruction to the coding agent (Cursor/Antigravity):** update this file every time you start or finish a task. Move the card to the correct column. Never delete a card from Done — it's the project history. When you start a task, move it to "In Progress" *before* writing code, not after. If you discover a new task mid-work, add it to Backlog rather than doing unplanned work silently.

## Backlog
- [ ] Gmail email-parsing fallback ingestion (Phase 2, optional)
- [ ] Add a partial unique index on `categories(name) WHERE is_default AND user_id IS NULL` so the default seed is race-proof at the database level, not only in application logic.
- [ ] **Real password reset.** The screen no longer lies (it states the feature is
      unavailable and points at Google sign-in), but reset itself still does not exist.
      Needs reset-token columns on `users` — a migration, its own commit per Rules.md,
      applied to production by hand — plus SMTP credentials. `ResetPasswordPage` posts to
      `/auth/reset-password`, also absent; it is unreachable rather than broken, since the
      email that linked to it is no longer sent. Both are fixed by that one migration.
- [ ] **Port the retired v1 screens to Prisma** (jars, wishlist, wrapped, request-money, AI
      personality). The web routes no longer 500 — they serve `V1RetiredPage` — so this is
      now a feature gap rather than a breakage. The page components are kept in the tree as
      the reference for the port.
- [ ] **Mobile v1 screens still call Mongoose routes.** Only the SMS ingestion path was
      rebuilt against v2 (`/api/ingest/sms`). The rest of the Expo app is untouched and
      will fail the same way the web screens did.
- [ ] Prisma 6 -> 7 upgrade: v7 moves the direct/migration URL out of `schema.prisma` into `prisma.config.ts`. Deliberately NOT done the night before the mid-term demo.
- [ ] Live Setu AA sandbox consent click-through in the web client (Phase 2 leftover — server consent + fixture ingest passed; browser OAuth not built)
- [ ] RabbitMQ async ingest (Phase 2 leftover — ingest is synchronous; DoD only required a durable `transactions` row)
- [ ] Minikube demo folder (Phase 8, optional, resume-signal only)
- [ ] Multi-currency support (explicitly out of scope per PRD — do not build unless asked)

## To Do
- [ ] **Phase 5: eval & guardrails.** The DoD was rewritten by approved P3: a deterministic
      numpy Recall@K / MRR / NDCG gate in CI that needs no API key, plus Ragas nightly for
      faithfulness, plus a real Langfuse trace. `ai-service/eval/` exists but is empty.
      Phase 4's `answer_is_grounded` is the hand-rolled placeholder the Guardrails AI node
      replaces at the same boundary.
- [ ] **Streaming the assistant reply.** Phase 4's DoD said "chat endpoint + websocket
      streaming"; the endpoint is delivered and streaming is not. The answer arrives in one
      piece, which is honest but slower-feeling than it needs to be. The websocket
      infrastructure from Phase 3 (`/ws`) is already there to carry it.
- [ ] **Index-on-write is best-effort only.** `indexTransactionInBackground` is
      fire-and-forget by design, so a transaction written while ai-service is asleep is on
      the dashboard but not yet retrievable. `POST /api/assistant/reindex` repairs it and
      the UI offers that button, but a durable queue (the RabbitMQ in Rules.md) is the
      proper fix.

## In Progress

### Mobile (Expo) — SMS auto-ingestion, port to v2. Started 2026-12-06.

Option A: port the real app, demo on a physical Android device.

Done so far:
- **Real authentication.** login.tsx was a mockup — `handleGoogleLogin` navigated to
  the tabs and nothing stored a token, so every request 401'd and SMS ingestion could
  never have worked. AuthContext + a gated root layout + a working login screen.
- **Parser parity.** The phone read the closing BALANCE as the spend on the two
  commonest Indian SMS formats (₹12,345.67 for a ₹500 debit) while the server stored
  the right figure. Mobile parser now mirrors the server; a parity test compiles the
  real mobile TypeScript and runs one corpus through both.
- **Home screen + SMS top-up on v2.** Were on v1 Mongoose routes backed by a
  different user record, so phone and web were two separate sets of books.
- **The app could not bundle at all.** Three unresolvable imports of
  `@/src/api/axios` / `../api/axios` (the WEB client's module) plus a missing
  netinfo install. expo-router bundles every file under `app/` via require.context,
  so one bad import fails the whole app.

- **The new feature round, ported to the phone (2026-12-06).** Three of the six web
  features now exist on mobile, picked on whether the phone is a better place for them
  than the browser rather than for parity's own sake:
  - **Savings goals with contributions** (`components/SavingsGoals.tsx`, on the Goals
    tab). Mobile had NO savings-goal surface at all — the "Goals" tab is per-category
    monthly limits (`budget` rows), so there was nowhere to put money aside. Create,
    add money, take out (clamped at zero server-side), delete. A contribution is not a
    transaction, so the budget meters do not move for money the user still has.
  - **Repeating charges** (`components/RecurringCharges.tsx`, home screen). Detected
    server-side; an empty list distinguishes "nothing repeats" from "not enough
    history yet" using `transactionsConsidered`.
  - **Share a month** (`components/ShareMonth.tsx`, Profile tab). Straight into the
    system share sheet, which is the one genuinely mobile-first version of this
    feature — the student-shows-a-parent case ends in WhatsApp. Needs the new
    `EXPO_PUBLIC_WEB_URL`: the link must carry the WEB origin, not the API's.
  - Deliberately NOT ported: CSV/print export (little use on a phone), dark mode (the
    mobile theme is already dark), weekly digest (it is a push notification problem on
    mobile, not a panel).
- **Two real bugs found while porting, both pre-existing:**
  - `V2Goal.targetDate` was typed `deadline`, a name the server never returns. Nothing
    read it yet, so it had not surfaced; it would have read `undefined` the first time
    a screen showed the date.
  - `justifyContent: 'end'` in `goals.tsx` (not a valid React Native value; `flex-end`
    is). The invalid value poisoned the inferred type of the whole `StyleSheet.create`
    object, making every `styles.x` a `ViewStyle | TextStyle | ImageStyle` union —
    **36 of the repo's 52 TypeScript errors came from that one word.** Now 15, none in
    any file touched here. The sheet was also laying out at the top of the overlay
    instead of rising from the bottom.

- **Google sign-in on mobile, and the login error that lied (2026-12-07).**
  - The login route answered "Invalid email or password" to anyone whose account has
    no password — which is true of EVERY Google-created account. Both real Google
    users in production have `passwordHash = null`, so email+password could never work
    for them, and the error said the password was wrong. Now returns a distinct
    message plus `code: 'oauth_only'`. Trade-off accepted and documented in the route:
    this reveals that an email is registered, which the generic message hid. It leaks
    only for accounts with NO password, so it cannot confirm a password guess, and the
    negative controls assert a wrong password on a real password account stays generic.
  - Google sign-in now works on the phone, via a one-time code rather than a token in
    the redirect. `/api/auth/google?client=mobile` records the client against an OAuth
    `state` nonce; the callback redirects to `allowanceai://auth-callback?code=...`;
    the app exchanges the code at `POST /api/auth/google/exchange` over HTTPS. A
    30-day JWT must not travel in a custom-scheme redirect, because on Android a
    custom scheme is not an exclusive claim and a second app registering
    `allowanceai` would receive it. The code is single-use and expires in 2 minutes.
  - The flow also gained the CSRF protection it never had: the previous callback
    accepted any request, since passport's own `state: true` needs a session and this
    API is stateless. `client` is read from the SERVER's record of the state, never
    back off the callback URL — reading it from the query string would be an open
    redirect that hands a fresh credential to any address an attacker can inject.
  - `services/authCodeStore.js` keeps codes and states in process memory, which
    assumes a single API instance (true on Render today). Behind more than one, these
    move to Redis — `redeemCode`'s delete-before-expiry-check invariant is the one
    thing a replacement must preserve, or concurrent requests can both redeem.
  - 21 new tests (174 total, all green), including the replay and forged-state cases.
  - Also purged 6 `@allowanceai-test.invalid` accounts from production, leaving the 3
    real ones.

- **Mobile redesigned to the web's design system (2026-12-07).** The phone was still
  wearing the pre-v2 dark glassmorphic skin and showing v1 features that cannot work.
  Now light neo-brutalist, using the same token values as client/src/index.css.
  - `constants/theme.ts` rewritten against the web's @theme block, keeping the export
    names the screens already import. The contrast-corrected values are carried over
    deliberately: `secondary` #1a8f85, `tertiary` #b45309, `error` #c62828 are AS TEXT
    (4.5:1 on paper); their `*Container` siblings hold the bright accent, AS FILL.
    Using the bright value as a text colour is the easiest way to undo that.
  - `components/ui/Block.tsx` is the card primitive. The hard offset shadow is a real
    ink-filled View, not a shadow: `box-shadow: 4px 4px 0` has no React Native
    equivalent — iOS `shadowRadius: 0` is close but Android has only `elevation`,
    which is always a grey blur, so setting both gives two different results.
  - `AmbientBackground` now returns null, mirroring the web's, which says it for both:
    "neo-brutalism has no soft light... nothing floats, nothing glows". The root
    background moved to app/_layout.tsx, which is now the only place that decides it.
  - Navigation chrome pinned to the light theme. It followed the DEVICE scheme, so a
    phone in dark mode got react-navigation's DarkTheme painted behind a paper app,
    and `StatusBar style="auto"` drew light icons onto a cream background.
- **Bugs the screenshot exposed, all real, all fixed:**
  - THREE TABS RENDERED AS "?". MaterialIcons names are kebab-case; the tab bar asked
    for `auto_awesome`, `track_changes` and `account_circle`, so the icon font fell
    back to its missing-glyph box. `dashboard` and `payments` are valid, which is why
    Home and Spend looked fine and the other three did not. The icon map is now typed
    `keyof typeof MaterialIcons.glyphMap`, so a wrong name is a compile error.
  - An "explore" tab from the Expo starter template. Never declared as a Tabs.Screen,
    but expo-router routes every file in the folder regardless, so it appeared and
    fell through to the `|| 'circle'` default. Deleted; the bar now renders nothing
    for a route with no icon mapped rather than inventing a placeholder.
  - "Loading survival status..." forever. That string was the fallback for
    `stats.survival.message`, and `survival` is absent until an allowance is set — a
    permanent state worded as a transient one. Now says what is true, with a button.
  - TopAppBar defaulted to `userName = 'Aditya'` and no caller ever passed the prop,
    so every user saw Aditya's initial. Also carried a fake level badge and a
    notification bell with a permanent unread dot and no onPress.
- **Fake and dead content removed:** the Daily Challenge card (its text and 33% bar
  were literals; no Exp system exists), the Monthly Wrapped banner, and seven profile
  menu entries into v1 Mongoose screens that production cannot serve. Also deleted the
  Expo template cluster (modal, themed-text, themed-view, parallax-scroll-view,
  collapsible, use-theme-color).
- **TypeScript: 52 errors → 0.** 36 of the original 52 came from one invalid
  `justifyContent: 'end'`; the rest were the template files and ToastContext's
  untyped `showToast` parameter. The 5 remaining lint errors are unescaped quotes in
  three dead v1 screens, untouched here.

- **The SMS confirm sheet had no styling at all (2026-12-07).** Reported as text
  clipped against the left edge of the screen. Not a layout bug and not the
  screenshot: `tailwind.config.js` listed `./app/**` and `./components/**` but not
  `./src/**`, and the sheet lives in `src/components/`. NativeWind v2 only generates
  the classes it finds through those globs, so every `className` on that file resolved
  to nothing — no padding, no colours, no border. The cream background was the root
  view showing through.
  - The sheet is now plain `StyleSheet` on the theme tokens, like the rest of the app.
    It was one of only three files using `className`, and the one on the critical SMS
    path; a styling mechanism that can fail silently and completely does not belong
    there. `./src/**` was added to the globs as well, so the next file put there is not
    silently unstyled.
  - Two things that fix exposed: the badge labels used `error`/`secondary`/`tertiary`
    as text ON their own bright `*Container` fill (about 2:1), and the icons were still
    dark-theme blues `#38bdf8`/`#94a3b8`. Both are ink now.
- **The SMS parser dropped two common formats (2026-12-07).** Found by running a
  corpus of real Indian bank formats through it rather than assuming. No false
  positives — OTP, promotional and personal messages were all correctly ignored — but:
  - **SBI, the largest bank in the country, was missed entirely.** It writes
    "A/C X8901 debited by 85.0 on date 04Dec25" with no Rs, no INR and no rupee sign
    anywhere. Every amount pattern required a currency token, so the whole format
    parsed to null: no confirm sheet, no ingest, no error. There is now a last-resort
    "<verb> by <number>" pattern, tried only after every currency-marked pattern has
    failed.
  - **"refunded" was not read as a refund.** `detectType` tested `/\brefund\b/`, and
    the word boundary does not match "refunded" — so the commonest spelling scored as
    no transaction at all. Now `refund(?:ed)?`.
  - Making SBI parse exposed a third bug: `MERCHANT_REGEX` keys off "at|to|from|via|by"
    and "by" also introduces the amount, so the merchant came out as the number 85 with
    "trf to ZOMATO" sitting right behind it. It now walks the matches and skips any
    capture with no letter in it.
  - **Both parsers changed identically**, because `tests/smsParser.parity.test.js`
    compiles the real mobile TypeScript and runs one corpus through both — the phone
    shows the sheet, the server stores the row, and they must read the same number.
    Three cases added to that corpus, including a negative control asserting the new
    bare-amount pattern does not read a reference number as an amount.
  - Verified: 177 server tests pass, 0 fail.
- **A manual sync now looks back further than the background scan.** `listInbox(25)`
  was the only window: on a phone with normal OTP and promo traffic the 25 newest
  messages can contain no bank SMS at all, which makes a working parser look broken.
  Background stays at 50 (it runs every 45s and on foreground, so it only has to catch
  what is new); tapping "Sync now" reads 300. Widening cannot duplicate anything —
  every row is checked against processedIds/pendingIds before it is parsed.
- **Help is real content, not a skeleton.** The 8 topics from
  `client/src/pages/HelpPage.jsx` now live in `mobile/src/data/helpTopics.ts`, each
  with what it does, numbered steps, an explicit "WHAT IT DOES NOT DO" box and where
  the number comes from. Replaced the placeholder rows and the invented "EMAIL US",
  "AI Financial Counselor NEW" and "v2.4.0 (Stable Release)".
- **The version string was invented.** Profile read "AllowanceAI v2.4.0"; app.json
  says 1.0.0. It now reads `Constants.expoConfig?.version`.
- **Lint is clean.** The 5 unescaped-quote errors in the dead v1 screens are fixed with
  typographic quotes.
- Verified before handing back for a rebuild: mobile tsc 0 errors, eslint 0 errors,
  `expo export --platform android` bundles (7.23 MB Hermes), server 177/177.

Still to do:
- Expenses and ai tabs are on v2Client after all (checked, not assumed). Profile is
  mixed on purpose: `v2.me()` is the part that must work, and the v1 gamification/UPI
  calls sit in `Promise.allSettled` so they degrade to a toast instead of taking the
  screen down.
- Merchant extraction still falls back to the bank name on the two card-spend formats
  that name the payee with no preposition ("...INR 599 05-12-25 BLINKIT Avl Lmt..."),
  so the suggested category lands on Other. Left alone deliberately: a general
  uppercase-token heuristic invents merchants out of SMS/BLOCK/UPI/AVL, and the
  category and description are both editable in the confirm sheet before saving.
- Not yet run on a physical device — needs an EAS development build, because
  `react-native-get-sms-android` is a native module Expo Go cannot load.

## Review
_(empty)_

## Done

### Honest pace: plan rate + overage DELIVERED 2026-12-07. 12 Phase 3 tests green.

- **The moving goalpost.** `safeToSpendPerDay` is `remaining / daysLeft`, recomputed
  every day, so overspending silently *lowers* it and the smaller figure is then shown
  as though it had always been the plan. The user never saw what a heavy day cost —
  the target just moved and still read as achievable. Reported from a real card:
  ₹10,000 allowance, ₹5,000 spent in a day, and the app calmly said ₹192/day.
- **`planRatePerDay`** (`budget / daysInMonth`) is now returned beside it and never
  moves. The gap between the two *is* the feedback, and it is arithmetic the user
  already has rather than a new invented number. Symmetrical: an underspent week
  pushes the adjusted rate above the plan rate, which is earned slack.
- **`overToday`** — `safeToSpendToday` is clamped at 0, which rendered "spent exactly
  today's share" and "spent ₹4,808 past it" identically. The clamp is right as an
  instruction (you cannot spend a negative amount) but it discarded the magnitude, so
  the overage is carried separately and both cards now lead with it when non-zero.
- Rejected alternatives, recorded so they are not re-litigated: **weekly envelopes**
  need a rollover answer that is wrong either way (no rollover burns money, rollover
  is a monthly pool with extra steps), and **smoothed recovery** implies more money
  than exists, which contradicts the product's stated refusal to invent numbers.
- `Type.caption` added to the mobile scale — it jumped 15 → 11, and `labelCaps`
  carries uppercase letter-spacing that reads wrong on a sentence.

### Calendar heatmap + allowance editing DELIVERED 2026-12-06. 84 server tests green.

- **`GET /api/dashboard/calendar`** (`server/services/calendarService.js`) — per-day
  spend for one month, same spend convention and duplicate exclusion as the summary,
  bucketed in UTC so the grid and the month total cannot disagree. Deliberately
  uncached: the calendar is what a user looks at straight after recording a spend.
  9 persistence tests, each with its negative control.
- **`SpendCalendar.jsx`** — the month grid, a day-detail panel, a legend and a table
  view. Sequential yellow ramp with coral reserved as a status; scale measured, not
  eyeballed, and written up in Design.md §6.
- **Allowance can now be changed.** It could only ever be *set*, and only while no
  basis existed at all — so a typo'd figure was permanent from the browser. The set
  and change paths are one component, so their validation cannot drift.
- **Bug found by rendering, not reading:** `spend.today` counted every row dated from
  this morning to *month end*, so one future-dated transaction drove safe-to-spend to
  zero with an unearned "slow down". Invisible from the web form (it sends no date),
  but the SMS path takes its timestamp from the phone. Fixed, with a regression test
  confirmed to fail against the old window.

### UI direction — neo-brutalism DELIVERED 2026-12-04. Client lint + build clean.

- **docs/Design.md rewritten** (`010837e`). Replaced the Flux light theme with
  neo-brutalism on a Notion information architecture. Three semantic accents with
  computed contrast ratios, border/shadow/type as explicit tokens, Archivo Black +
  DM Sans + JetBrains Mono. Reverses the old donut-chart-first rule: tables are the
  default and a chart has to earn its place.
- **Implemented across every routed screen** (`2b6ac5b`). Login, dashboard,
  assistant, add-spend, v1 holding page; plus HelpPage, SMSSyncPage,
  ResetPasswordPage, Toast and the PWA banner converted off dark-only utilities.
- The previous theme was dark-navy glassmorphism — matching *neither* the old
  Design.md nor the new one. Every ambient blur-blob and glow is removed;
  `AmbientBackground` renders null.
- **Verified by rendering the built app in headless Chromium**, not by reading the
  diff. That found two defects the markup did not show:
  - the budget meter filled entirely coral once over budget (126% read as a solid
    red bar, hiding that most of the budget was spent legitimately);
  - the Amount column fell off a 390px viewport — the column people open the screen
    for.
  Both fixed and re-rendered to confirm.
- Accessibility: all three accents fail contrast against white and pass against ink,
  so accent fills always take ink text; structure is carried by `border` and never
  `box-shadow` alone, since forced-colors mode drops shadows.
- **Not restyled, deliberately:** the unrouted v1 screens (Jars, Wishlist, Wrapped,
  Request-money, AI-personality). They are dead code kept as the porting reference
  and are tree-shaken out of the bundle. They get the new look when they are ported.

### Phase 4 — RAG assistant DELIVERED 2026-11-25. ai-service 76 pytest, server 65 tests, 0 fail.

- [x] **Hybrid retrieval (P1).** `rag/retrieval.py` — dense cosine over `documents.embedding`
      plus Postgres FTS over the generated `chunk_tsv`, fused with RRF (k=60). RRF consumes
      *ranks*, not scores, which is why it was chosen: there is no principled way to
      normalise `ts_rank_cd` against a cosine distance, and RRF makes the question vanish.
      - **Real bug found by a failing test, not by reading docs.** `websearch_to_tsquery`
        joins terms with **AND**. Right for a search box, wrong for retrieval: "how much
        did I spend at ZORVEX PANTRY" parses to `'much' & 'spend' & 'zorvex' & 'pantri'`,
        and a transaction sentence has the merchant but none of the filler — so the match
        fails. **Nothing errors.** The lexical arm contributed nothing to every
        natural-language question and "hybrid" silently degraded to dense-only. Verified
        directly on the container: AND returns `false` on the row it should rank first, OR
        returns `true`. The test asserting the target was found by *both* arms caught it.
        **Negative control:** restoring the AND form fails 3 tests.
      - **Honest negative result, recorded not buried.** P1 was adopted citing 73% to 100%
        Recall@1. **On our data the gap is much narrower.** For a distinctive merchant name
        or a UPI handle, dense alone already ranks the target #1 — subword tokenisation
        handles invented brand tokens well. The measured win is specifically on
        numeric/reference identifiers: "transaction with reference 884421" gives dense
        **#2**, lexical #1, hybrid **#1**. There is also a measured **cost**: a
        semantic-only match carries one RRF term against two and can be demoted a place or
        two. All three are pinned by tests, and the headline test has a **guard assertion
        that fails if the corpus stops exercising the hybrid case**, so the claim cannot rot
        into passing for the wrong reason.
      - Three silent-failure details handled and tested: `hnsw.iterative_scan =
        'relaxed_order'` (a user-filtered HNSW scan otherwise returns fewer than `LIMIT k`
        rows), the `id ASC` tiebreaker (byte-identical ordering across 4 runs), and the
        `user_id` filter inside both CTEs rather than only on the outer query.
- [x] **Embeddings (P2).** `bge-small-en-v1.5`, 384 dims, local, loaded once behind a
      double-checked lock. **Deviation recorded in TechSpec 3.1:** fastembed/onnxruntime
      instead of sentence-transformers — same model, same dimension, only the runtime
      differs. torch is ~1 GB installed and does not fit the free tier that P2's own
      rationale is written around; measured 203 MB of site-packages plus a 65 MB model.
      Caveat stated: fastembed resolves to Qdrant's int8-quantized ONNX export, so vectors
      are not bit-identical to fp32.
- [x] **One row, one sentence (P4).** `rag/render.py`, no chunking. Deterministic, UTC-
      normalised so the text is filed under the same day the dashboard counts it in, and
      duplicate-flagged rows are labelled rather than hidden so the model cannot silently
      contradict the dashboard.
- [x] **LangGraph graph.** retrieve, rules, generate — linear not agentic (P5). The
      retrieval/rules split is the point: retrieved sentences are evidence a transaction
      exists, never the authority on a total, and the prompt explicitly forbids summing
      HISTORY (retrieval returns at most 8 rows, so adding them up would understate any
      month). `rag/facts.py` repeats the Phase 2 conventions in SQL.
      - **A design conflict a test forced.** `generate_node` originally caught every
        exception and degraded gracefully; a test expecting 503 for a missing API key got
        200, because the graph had swallowed it. Those are different failures — a provider
        timeout is a hiccup, a missing key is an operator error, and swallowing it makes a
        misconfigured deployment look like a permanently flaky model nobody ever fixes.
        `LLMNotConfigured` now propagates; everything else still degrades. Both pinned.
      - `answer_is_grounded` checks every number >= 10 in the answer appears in the facts or
        retrieved text, normalised so "1,249.00" and "1249" match. Deterministic, no judge,
        no second model call. Ungrounded answers are **flagged, not rewritten**.
- [x] **Trust boundary.** `/assistant/*` takes a `user_id` and returns that user's
      financial history, so it must never be browser-reachable: browser, then `server/`
      (verifyJWT establishes *who*), then ai-service (`X-Internal-Token`, `compare_digest`).
      ai-service **fails closed** — with `INTERNAL_API_TOKEN` unset every endpoint answers
      503, even when a token is presented. No development default, because a default is a
      hardcoded credential in a public repo. `routes/assistant.js` always uses `req.userId`
      and never reads a body `user_id`; the test fires `user_id`, `userId` and `user` at it
      in one request and asserts the attacker's own id is what goes out.
- [x] **Verified end to end against live local services with the real LLM** (OpenRouter,
      `openai/gpt-4o-mini`): register, allowance, 4 spends, dashboard, backfill, retrieve in
      all 3 modes, 3 real questions. "How much did I spend at ZORVEX PANTRY?" returned "You
      spent Rs1,249.00 at ZORVEX PANTRY. This transaction is part of your total food
      spending this month, which is Rs1,684.00 across three transactions."
      `grounded=True`, 4 citations. The 1,684 is correct and came from SQL, not from the
      model adding up retrieved rows. Cross-user injection confirmed blocked.
- [x] **UX fix found by that run.** The card showed safety score **82** beside status
      **"Slow down"** in a red ring. Both figures were right — 82% of the month survives
      while today's Rs2,144 is 152% of the Rs1,408 safe daily rate — but side by side they
      read as a contradiction. The ring is now coloured by the score it displays, today's
      pace has its own labelled badge ("today: ..."), and the card says in words that most
      of the month is intact when the two disagree.

### Phase 3 — DELIVERED 2026-11-25. Suite 53 pass / 0 fail.

- [x] **Phase 3 remainder: safety score + safe-to-spend.** `services/spendingHealth.js`
      (pure, takes `now` as an argument, no Prisma) plus a `health` block on
      `GET /api/dashboard/summary` and `SpendingHealthCard` on the dashboard. A port of
      v1's `utils/financialHealth.js`, not a copy: v1's arithmetic is wrapped in a
      Mongo-shaped loader, computes month bounds in local time while the rest of the v2
      dashboard is UTC, and carries the defect below.
      - **Real bug found by porting it.** v1 did
        `usageRatio = recommendedDailyLimit > 0 ? spentToday / recommendedDailyLimit : 0`.
        The daily limit is `remaining / daysLeft`, so it goes non-positive exactly when the
        user has spent their whole allowance — at which point the ternary forces the ratio
        to 0, `getSpendingStatus(0)` returns `SAFE` and `savingsScore` is 100. **v1 told a
        user who had spent every rupee that they were "✅ Safe Spending" with a perfect
        score**, and contradicted itself in the same payload since `monthHealthScore` was
        correctly 0. Running out is now its own state and is never `safe`.
        **Negative control:** restoring the v1 ternary fails exactly one test — the one
        that targets it — and nothing else.
      - **Second v1 problem fixed: no basis.** v1 read `user.allowance` and, when unset,
        computed `0 - spent`: a negative remaining, a negative daily limit and a score of 0.
        A new account logging one ₹349 coffee rendered as a financial emergency. Now the
        basis is the allowance, else the sum of **monthly** budgets, else `basis: null`
        with every derived figure null and the card asking for an allowance. Weekly
        budgets are deliberately excluded from the fallback — a weekly 4000 is not 4000 of
        monthly headroom and counting it would overstate safe-to-spend roughly fourfold.
      - Proven by `phase3.spendingHealth.test.js`, **10 tests**: 6 pure (day maths incl.
        leap February and the last-day divide-by-zero clamp, the exhausted case, all seven
        status-band edges, budget fallback, no-basis refusal) and 4 against live Postgres
        through the real API (fresh user, allowance set then a spend moves it, credits and
        duplicate-flagged rows not inflating the score, monthly-vs-weekly basis).
      - Honours the Phase 2 conventions, asserted rather than assumed: a credit is not
        spend and is not extra allowance, and an `is_duplicate_flag` row is not counted.
- [x] **Phase 3: v1 Mongoose-backed screens retired** (supersedes the two v1-breakage
      Backlog cards). Six routes — `/v1`, `/jars`, `/wishlist`, `/wrapped`,
      `/request-money`, `/profile/ai-personality` — pointed at pages that fetch v1 Mongo
      endpoints and so 500 in production. They now serve `V1RetiredPage`, which names the
      screen, what it did and what it is waiting on. `/help` and `/profile/sms-sync` stay
      routed: both contain no API calls at all. The page components are kept as the port
      reference, unrouted rather than deleted. Side effect: Vite tree-shakes them out and
      the bundle drops **1,134 KB → 318 KB**.
- [x] **Reset-password screen stopped lying.** It posted to
      `POST /api/auth/forgot-password`, absent from the Prisma auth router, so it 404ed and
      rendered "Failed to send reset email. Please try again later." — retrying never
      works, and it sent a locked-out user to their inbox to wait for mail nobody sent. Now
      states the feature is unavailable and points at Google sign-in, which does link by
      email and does work. Not implemented for real because `users` has no reset-token
      columns: that needs a migration applied to production by hand plus SMTP credentials.

- [x] **Phase 3: v2 dashboard on the Prisma API.** Discovered 2026-11-10: the client calls
  **zero** v2 endpoints — no `/budgets`, `/goals`, `/transactions`, `/categories`. Every one of
  its ~50 calls is a v1 Mongoose route, and `DashboardPage` fetches `/budget/stats`, which does
  `User.findById` through Mongoose. With `MONGO_URI` deleted (Task.md step 3) the landing page
  after login returns 500. So the documented demo path "login → budgets → goals → transactions"
  is real in the API and tested, but has **no UI at all**. This card builds it.
  - [x] **`POST /api/transactions` — manual entry (`source='manual'`).** Transactions could only
        arrive via `/api/ingest/sms` or `/api/ingest/setu`, so there was no way to add one from a
        browser and the Phase 3 DoD had nothing to trigger. Reuses `ensureLinkedAccount` +
        `findDuplicate` rather than a bare create, so a hand-keyed spend that repeats an already
        ingested SMS is flagged instead of double-counted. Proven against live Postgres
        (`phase3.manualtx.persistence.test.js`, 5 tests): debit stored positive / credit negative
        matching the parsers, SMS-then-manual duplicate flagged with the non-flagged spend SUM
        unchanged at 469, another user's `categoryId` rejected 400 writing no row, and five
        invalid payloads rejected writing no row. **Negative control:** flipping the sign
        convention fails 3 of the 5 tests. Suite now **33 pass / 0 fail**, up from 28.
  - [x] **`GET /api/dashboard/summary` — Redis-cached aggregation.** One read paints the whole
        landing page: month spend, per-budget progress, goal progress, 10 most recent
        transactions. Aggregation honours the Phase 2 conventions — credits (negative) and
        `is_duplicate_flag` rows are excluded, so the dashboard cannot undo duplicate detection.
        Invalidated on every transaction / budget / goal write, with a 60s TTL as backstop.
        **The cache is fail-open on purpose:** `render.yaml` provisions no Redis, so
        `config/redis.js` degrades to a direct PostgreSQL read when `REDIS_URL` is unset or
        Redis is down. A required cache here would repeat the live-login bug exactly.
        Proven (`phase3.dashboard.persistence.test.js`, 5 tests) **both with Redis and without**:
        same numbers, no 500. Cache-hit is asserted only when `REDIS_URL` is set, else a dead
        cache would pass silently. **Negative controls:** disabling invalidation fails the
        staleness test; keys confirmed present in Redis via `redis-cli KEYS`.
  - [x] Fixed a real defect found while doing this: an open Redis client kept `node --test`
        alive forever, hanging the suite. Every persistence test now closes it in `after`,
        exactly as it already closed Prisma. Suite **38 pass / 0 fail** with Redis AND without.
  - [x] **v2 dashboard UI (`DashboardV2Page` + `AddTransactionForm`).** The first screen in
        this client that talks to PostgreSQL. Reads `GET /api/dashboard/summary` and
        `/categories`; writes through `POST /api/transactions`. Shows month/today spend,
        per-budget progress bars, goal progress, and the 10 latest transactions tagged by
        source (SMS / Bank / Manual). Surfaces the duplicate flag in the UI, so a flagged
        row does not look like a missing number. Routed at `/` and `/dashboard`, so login
        now lands on a page that works; the v1 Mongoose dashboard moved to `/v1`.
        Verified: `vite build` passes, eslint clean, and a booted server driven end-to-end
        (register -> category -> budget -> goal -> transaction -> summary) returns exactly
        the shape the page reads. Cache confirmed live: miss -> hit -> busted by a write.
  - [x] **Websocket push (Phase 3 DoD).** `ws` on `/ws`, JWT in the query string because the
        browser WebSocket API cannot set an Authorization header. A transaction created from
        anywhere — mobile SMS parser, Setu AA pull, another tab — pushes to every open socket
        of *that* user only. Fail-open: `attach` is wrapped so a websocket failure cannot stop
        the HTTP API, and the client hook degrades silently to action-driven refresh.
        Chose `ws` over socket.io: this is one-way "something changed, refetch", so the
        protocol, rooms and client bundle buy nothing; reconnect lives in the client hook,
        with backoff and a stop on 4401 so a bad token cannot cause a tight reconnect loop.
        Proven (`phase3.realtime.test.js`, 5 tests) with real sockets against a real server:
        push arrives unprompted, a second user receives **nothing** (asserted by timeout, the
        only honest way to show an absent message), both of one user's devices are notified,
        no/junk/wrong-secret tokens are all closed, and a closed socket is forgotten so dead
        connections cannot accumulate. **Negative control:** disabling the push fails 3 of 5.
        Suite **43 pass / 0 fail**, with Redis and without.

### Earlier (Phases 0-2)

- [x] Reorganize planning docs into docs/ and root working files (Tracker.md, Rules.md)
- [x] Create AGENTS.md with persistent project instructions
- [x] Commit + push to github.com/Platypus12345/AllowanceAI (commit 79161e7)
- [x] Restructure repo into client/server/ai-service/mobile (Phase 0) — layout confirmed correct from v1
- [x] Write docker-compose.yml (postgres/pgvector:pg16, redis:7, rabbitmq:3 with healthchecks) (Phase 0) — compose file present; full `docker-compose up` of all three services not re-verified this session
- [x] GitHub Actions lint+test CI stub — server/ai-service/client parallel jobs (Phase 0)
- [x] .env.example per service — server, ai-service, mobile all v2-aligned (Phase 0)
- [x] **Phase 0 (CI portion)** — previously green on `1cb9f89` (run 37354584805) with **no** Postgres service. This commit adds a `pgvector/pgvector:pg16` service on CI **5432** so `npm test` (including persistence) can hit a real DB. Local compose stays on host **5433**.
- [x] Automated **shallow** unit tests for auth & CRUD validation / JWT reject paths (Phase 1) — `server/tests/phase1.test.js` only; does not write to Postgres
- [x] Implement PostgreSQL schema via migrations with Prisma & pgvector (Phase 1) — `prisma migrate deploy` ran against compose `pgvector/pgvector:pg16` (host **5433**)
- [x] JWT + Google OAuth auth backed by PostgreSQL users table (Phase 1) — register/login persist a `users` row (Google OAuth still from v1; not exercised by this DoD test)
- [x] Basic CRUD for categories/budgets/goals (Phase 1) — budget create + GET list verified against Postgres (categories/goals routes exist; DoD path was budgets)
- [x] Persistence DoD test: register → login → create budget → row present in Postgres via Prisma (no mocks) — `npm run test:persistence` **pass 1 / fail 0** against healthy `allowance_postgres` on `5433:5432`
- [x] Phase 2: SMS parser + authenticated ingest into Postgres `transactions` (source=`sms`) — synthetic fixtures; parser unit tests + live Postgres write/read-back
- [x] Phase 2: Setu AA sandbox adapter — `consent_handle` persist + recorded sandbox-shaped FI JSON → `transactions` (source=`setu_aa`); CI/local tests do not need `SETU_*` secrets
- [x] Phase 2: Duplicate detection — second SMS and SMS-then-AA same spend set `is_duplicate_flag`; `SUM` of non-flagged spend does not increase. Fixtures are synthetic only.
- [x] Phase 0 leftover: Redis + RabbitMQ proven healthy, not just declared — `docker compose ps` shows all three `(healthy)`; `redis-cli ping` -> `PONG`; `rabbitmq-diagnostics ping` -> `Ping succeeded` and `check_running` -> `fully booted and running`. Postgres reports `pgvector 0.8.7` in schema `public`.
- [x] **Production login unblocked** — `/api/health` now reports PostgreSQL via a real `SELECT 1`, not `mongoose.readyState`. The client `wakeApiServer` gates Google login on `dbReady`, so a dead/absent Mongo was blocking a login path that never touches Mongo. Live before: `{"dbReady":false}`. Local after, with `MONGO_URI` unset: `{"status":"ok","dbReady":true,"db":"postgres","legacyMongoReady":false}`.
- [x] `render.yaml` / `.env.example` / `schema.prisma` document `DATABASE_URL` + `DIRECT_URL` for the Supabase pooler. Verified on Prisma 6.19.3: `migrate deploy` without `DIRECT_URL` fails `P1012`, `generate` does not — so CI got `DIRECT_URL` and the Render build is unaffected. No secrets in the repo.
- [x] Phase 1 leftover: **Google OAuth persistence proven** — drives the real `config/passport.js` verify callback against live Postgres. Covers first sign-in (writes `google_id`, no password hash), linking onto an existing email/password row without duplicating it or wiping the hash, a returning user matched by `google_id`, and a no-email profile rejected leaving no row. Negative control: removing `googleId` from `create()` makes it fail on the raw SELECT.
- [x] Phase 1 leftover: **categories + goals read-back tests** — the original DoD only covered budgets. Create/rename/delete and goal progress each read back via API **and** literal SQL. Also pins per-user isolation (cross-user GET returns nothing; cross-user PUT/DELETE 404).
- [x] **Security fix: `is_default` privilege escalation** — `POST /api/categories` trusted a client-supplied `isDefault`, and `GET` returns every `is_default = true` row regardless of owner, so any user could publish a category into every other user’s list. Route now always writes `isDefault: false`. Caught by the new test, which failed `true !== false` before the fix.
- [x] Phase 1 leftover: **default categories seeded** — `npm run seed:categories` (idempotent, supports `--dry-run`) creates Food/Transport/Shopping/Entertainment/Health/Other as system rows (`user_id IS NULL`). Proven: rows land, a second run adds nothing and leaves no duplicate name, and a brand-new registered user sees all six via the API without creating anything.
- [x] Phase 0 tidy: removed the obsolete `version:` key from `docker-compose.yml` — `docker compose config` now validates with no warnings, so real warnings stop being buried.

### Phase 1 leftovers closed (2026-11-09)

Full server suite against live compose Postgres (host **5433**, `(healthy)`), no mocks:

```
ℹ tests 28
ℹ suites 10
ℹ pass 28
ℹ fail 0
```

Up from 14 tests. The four new suites are `phase1.oauth.persistence`,
`phase1.crud.persistence`, `phase1.seed.persistence` and the existing Phase 1/2 ones.
Three Phase 1 leftovers and one Phase 0 tidy moved to Done, and one real security bug
was found and fixed in the process (`is_default` escalation) — the kind of thing the
original budgets-only DoD could not have surfaced.

---

### Phase 2 DoD evidence (2026-11-09)

Run against the live compose Postgres (`allowance_postgres`, host **5433**, `(healthy)`),
`pgvector/pgvector:pg16`, no mocks and no stubbed Prisma:

```
> server@1.0.0 test
> node --test

▶ Phase 1 — persistence against live Postgres
  ✔ register, login, create budget, and read the row back from Postgres
▶ Phase 2 — ingestion persistence against live Postgres
  ✔ SMS and Setu AA ingest persist, read back, and flag duplicates
▶ Phase 2 — SMS parser (no Expo, synthetic fixtures)
  ✔ parses a debit bank SMS and a UPI SMS
  ✔ parses credit vs debit
ℹ tests 14
ℹ pass 14
ℹ fail 0
```

Mapped to the DoD in ImplementationPlan.md:

| DoD | Status | Proof |
|---|---|---|
| 1. Two SMS fixtures -> amount/merchant/occurred_at/direction, Expo-free parser | met | `phase2.smsParser.test.js` asserts all four on the debit and UPI fixtures, plus a credit fixture; parser is plain CommonJS |
| 2. Authenticated POST -> `transactions` (`source='sms'`, `raw_text`) + `linked_accounts` (`source='sms'`) | met | asserted on the API response, via Prisma, and via raw SQL joining `linked_accounts` |
| 3. Read back twice (API + separate Prisma/SELECT) | met | `GET /api/transactions` **and** a second `PrismaClient` doing a literal `$queryRaw SELECT` |
| 4. Setu sandbox-shaped FI JSON -> `source='setu_aa'` + `consent_handle`, read back twice | met | ReBIT deposit fixture with `decryptedFI`; `consent_handle` now verified via Prisma **and** raw SQL, not only the API echo |
| 5. Duplicate does not increase non-flagged `SUM`; cross-source SMS->AA flags | met | raw SQL `SUM` = 469 with two rows at `is_duplicate_flag = true`; AA debit carries `duplicateOf` = the SMS row id |
| 6. Both sources in the same `transactions` table | met | raw `GROUP BY source` -> `setu_aa: 2`, `sms: 1` for one user |
| 7. Fixtures synthetic | met | invented merchants, amounts, UPI handles, masked account numbers; reviewed by hand |

Strengthened during this review: the Phase 2 test originally read back only through
a second `PrismaClient` model API. It now also does literal `$queryRaw` SELECTs for
the SMS row, the AA row, the `consent_handle`, the per-source counts and the spend SUM —
matching the convention `phase1.persistence.test.js` already used.

Still open and deliberately **not** claimed as done: live browser Setu consent
click-through, and RabbitMQ async ingest (ingest is synchronous). Both are in Backlog,
and ImplementationPlan.md explicitly allows them to stay partial after Phase 2.

---

### Correction (2026-10-06)
Phase 1 cards were marked Done because CI went green after adding Prisma + validation tests. That conflated lint/validation with persistence. They were moved back to In Progress until a real Postgres write/read test passed. Re-verified the same day: Docker Desktop + WSL2, compose Postgres remapped off native PG17's 5432 onto **5433**, container **healthy**, `npm run test:persistence` passed.

---

## How to use this file
- **Backlog:** known but not scheduled yet.
- **To Do:** scheduled, ready to start, in priority order top to bottom.
- **In Progress:** actively being worked (should almost always be 1 item, not many in parallel).
- **Review:** code written, needs a check against the phase's Definition of Done (see ImplementationPlan.md) before moving to Done.
- **Done:** DoD met.

As each Implementation Plan phase is broken down into tasks, add them here under To Do in the order they should be tackled.

---

## 2026-12-06 — Feature round (post-Phase 4)

Six features, one commit each, all on `main`. 153 server tests pass; client builds
and lints clean.

| Feature | Server | Client | Tests |
|---|---|---|---|
| Edit budgets; pay into / withdraw from goals | `POST /api/goals/:id/contribute` (atomic `UPDATE`, clamped at zero) | `BudgetListItem`, `GoalListItem` | 7 |
| Recurring-charge detection | `services/recurringDetector.js`, `GET /api/transactions/recurring` | `DetectedSubscriptions` | 15 |
| CSV export + printable statement | `services/exportService.js`, `routes/export.js` | `ExportPanel`, `MonthReportPage`, print stylesheet | 8 |
| Shareable read-only report | `share_links` table, `routes/share.js`, `routes/publicReport.js` | `SharePanel`, `SharedReportPage` | 14 |
| Dark theme | — | token inversion in `index.css`, `ThemeToggle`, pre-paint script | — |
| Weekly digest | `services/digestService.js` + `digestDelivery.js`, Monday 09:00 cron | `WeeklyDigest` | 13 |

**Migration:** `20261206000000_share_links` — purely additive (one table, two indexes,
one FK). Nothing dropped or renamed, so it is safe against production data.

**New optional env vars** (`server/.env.example`): `SMTP_URL`, `DIGEST_FROM`. Both
blank is a supported configuration — the weekly digest then writes an in-app
notification only, and `GET /api/digest` reports `emailConfigured: false` so the UI
says so rather than promising an email that never arrives.

**Deliberately not done:**
- No PDF library. The printable statement uses the browser's print dialog.
- No email provider SDK. SMTP only, so no provider is baked into the repo.
- Mobile app not updated for any of these — web only, per the hold on mobile work.

**Still on v1 (unported):** jars, splits, wishlist, analytics, report, prediction,
request-money, saving-tips, ai-personality.

