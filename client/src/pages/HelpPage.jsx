// How the app works — the actual arithmetic and the actual stack.
//
// Every figure, threshold and model name below was read out of the code it describes,
// not written from memory. Where a section would be tempted to overclaim, it states the
// limitation instead: "your SMS never leaves your phone" would be a comfortable thing to
// write here and it is not true, so the SMS section says exactly what is uploaded and
// when. A help page that flatters the product is worse than none, because it is the one
// place a user goes when they have decided to trust a number.
//
// If any of this stops matching the code, the code is right and this file is a bug.

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Topic content.
 *
 * `what` — what the user sees on screen.
 * `how`  — the arithmetic or the pipeline, in the order it actually runs.
 * `limit`— what it does NOT do. Every entry has one; a section without an honest
 *          limitation is a section that has not been thought about properly.
 * `where`— the file that owns it, so a reader can check this page against the source.
 */
const TOPICS = [
  {
    id: 'safe-to-spend',
    icon: 'savings',
    color: 'text-ink',
    bg: 'bg-acc-yellow',
    text: 'How "safe to spend today" is calculated',
    keywords: 'safe spend daily limit allowance budget score status pace',
    what: 'The big number in the yellow card, and the status next to it.',
    how: [
      ['The basis', 'Your monthly allowance if you have set one. If not, the sum of your monthly budgets. If neither exists the card asks for an allowance instead of showing a number — there is no safe daily spend when nobody has said what there is to spend.'],
      ['Money left', 'basis − everything you have spent this month (debits only, duplicates excluded).'],
      ['Days left', 'Days remaining in the month, counting today. Clamped to at least 1, so the last day of the month is not a division by zero.'],
      ['Safe per day', 'money left ÷ days left.'],
      ['The status', "Today's spend as a percentage of that daily figure: up to 70% Safe, up to 100% Balanced, up to 130% Watch out, above that Slow down. Spending the entire basis is its own state — Out of budget — and is never reported as safe."],
      ['The % bar', 'The safety score: money left ÷ basis, clamped to 0–100. It is how much of the month survives, not how much time is left.'],
      ['Average per day', 'Spent this month ÷ days *elapsed*, not days in the month. On the 3rd, ₹300 is ₹100/day.'],
    ],
    limit: 'It is a pace calculation, not a forecast. It assumes the rest of your month looks like a flat line and knows nothing about the rent due on the 28th.',
    where: 'server/services/spendingHealth.js',
  },
  {
    id: 'sms',
    icon: 'sms',
    color: 'text-ink',
    bg: 'bg-paper',
    text: 'How SMS tracking works',
    keywords: 'sms bank message parse duplicate android permission privacy',
    what: 'Bank messages becoming transactions without you typing them.',
    how: [
      ['Reading', 'The Android app reads incoming SMS on the device. This needs the READ_SMS permission, which Android asks you for and you can revoke at any time.'],
      ['Filtering, on your phone', 'Each message is matched against known bank sender IDs and prefixes (HDFC, SBI, ICICI, AXIS, KOTAK, PNB, Paytm, GPay, PhonePe and others). Anything else is discarded on the device and never sent anywhere.'],
      ['Parsing, on your phone', 'A regex pass pulls out the amount, the direction (debit / credit / refund) and the merchant. The balance tail — "Avl Bal Rs.12,345.67" — is stripped off first, so the closing balance is never mistaken for the spend.'],
      ['Your confirmation', 'A sheet shows you what it read. Nothing is uploaded until you tap Add. Tap Ignore and the message stays on your phone.'],
      ['Re-parsing on the server', 'When you confirm, the original text is sent and parsed again server-side. The phone and the server run the same rules, and a test suite feeds one corpus through both and fails if they ever disagree about a number.'],
      ['Duplicates', 'A new transaction matching an existing one on amount and normalised merchant within a 48-hour window is stored but flagged. Flagged rows are excluded from every total, so the same spend arriving twice — once by SMS, once from your bank feed — is never counted twice.'],
    ],
    limit: 'Confirming a message uploads its full original text, and that text is stored against the transaction so it can be re-checked and de-duplicated. If that is not a trade you want, add spends by hand — the rest of the app works identically.',
    where: 'server/services/smsParser.js · server/services/ingestService.js',
  },
  {
    id: 'ai',
    icon: 'psychology',
    color: 'text-ink',
    bg: 'bg-acc-teal',
    text: 'How the AI answers questions',
    keywords: 'ai assistant rag prediction model embedding search citations grounded',
    what: 'The "Ask about your money" box, and the citations under each answer.',
    how: [
      ['Retrieval, two ways at once', 'Your question is embedded locally with BAAI/bge-small-en-v1.5 (384 dimensions) and matched against your transactions by vector similarity in pgvector. The same question also runs as a Postgres full-text search ranked with ts_rank_cd.'],
      ['Fusing the two', 'The two result lists are combined with Reciprocal Rank Fusion (k = 60). RRF ranks rather than scores, because there is no principled way to compare a cosine distance against a ts_rank_cd value.'],
      ['Exact figures', 'Totals are never left to the model. They are read straight from the database and handed to it as facts, because a language model asked to add up your month will produce a confident and wrong number.'],
      ['Generating', 'A LangGraph pipeline — retrieve → rules → generate — builds the prompt and calls the model (gpt-4o-mini by default).'],
      ['The grounding check', 'Every number in the answer is checked against the facts and the retrieved rows. One step of arithmetic over grounded values counts as grounded. Anything else is reported above the answer as ungrounded — the answer is still shown, because hiding it would remove your chance to judge it.'],
      ['Citations', 'The transactions the answer was built from are listed under it, every time, not behind a toggle.'],
    ],
    limit: 'It can only see transactions that have been indexed, and it does not predict the future — it answers questions about what has already happened. If the server has no model key configured, the box does not appear at all rather than failing when you use it.',
    where: 'ai-service/rag/retrieval.py · ai-service/rag/graph.py',
  },
  {
    id: 'budgets',
    icon: 'donut_large',
    color: 'text-ink',
    bg: 'bg-paper',
    text: 'How budgets and goals are measured',
    keywords: 'budget goal percent headroom overspend category saved progress',
    what: 'The bars under Budgets and Goals, and the "left to spend in budgets" tile.',
    how: [
      ['Per category', "A budget is matched to transactions in its category for the current month. A budget with no category is an overall cap and is measured against everything."],
      ['Headroom is per pot', "The tile adds up what is left in each budget separately, and a budget that is overspent contributes zero — not a negative. Entertainment's unused money cannot be spent on food, so one pot's overspend is never cancelled by another pot's slack."],
      ['Overspend is reported, not absorbed', 'Going over shows as its own figure and as a count of how many budgets are affected.'],
      ['Unbudgeted spending', 'Money spent in a category with no budget is not deducted from your budgets. It is stated separately under the list, because no bar covers it.'],
      ['Percentages', 'Below 1% they keep two decimals, so ₹200 saved toward ₹10,00,000 reads 0.02% rather than rounding to a flat 0% beside a figure plainly showing ₹200. And a total short of its target never displays as 100%.'],
    ],
    limit: 'Budgets reset with the calendar month and do not roll over. A weekly budget is deliberately excluded from the monthly basis — ₹500 a week is not ₹500 of monthly headroom.',
    where: 'server/services/dashboardService.js',
  },
  {
    id: 'goals',
    icon: 'flag',
    color: 'text-ink',
    bg: 'bg-paper',
    text: 'How goals and shared reports work',
    keywords: 'goal save saving contribute add money share link parent report export csv pdf',
    what: 'Putting money aside for something, and showing someone where it went.',
    how: [
      ['Adding to a goal', '"Add money" sends the amount to be added, and the addition happens inside a single database statement. It is not "read the total, add in the browser, write it back" — two devices doing that at once lose one of the two contributions.'],
      ['Taking money out', 'The same operation with the sign flipped, clamped at empty. A goal can never owe money, and if you ask for more than is there the app says how much actually moved.'],
      ['Past the target', 'Allowed, and reported as over 100%. Saving more than you planned is real, and quietly discarding the extra would lose money in the only place it is recorded.'],
      ['Not a spend', 'A contribution never writes a transaction. Money set aside is not money spent, so your month total and your budget bars do not move when you pay into a goal.'],
      ['Sharing a month', 'Creates a link containing 32 bytes of randomness. Only a SHA-256 of it is stored, so the URL is shown to you exactly once and genuinely cannot be shown again. The link covers one named month, defaults to totals and categories only, and expires after 30 days.'],
      ['Switching a link off', 'Immediate. A revoked link and a link that never existed return the identical response, so nobody can confirm a URL was once real.'],
      ['Exporting', 'CSV of any month or of everything. There is no PDF renderer — the printable statement uses your browser’s own print dialog, where "Save as PDF" already lives and produces real selectable text.'],
    ],
    limit: 'A goal balance is bookkeeping about intent, not a real account. Nothing moves money in your bank, and the app has no way to check that the money you said you set aside is still there. A shared link is a URL: anyone you send it to can forward it, which is why it expires and can be switched off.',
    where: 'server/routes/goals.js, server/services/shareService.js',
  },
  {
    id: 'recurring',
    icon: 'autorenew',
    color: 'text-ink',
    bg: 'bg-paper',
    text: 'How repeating charges are detected',
    keywords: 'recurring subscription repeating netflix monthly charge detect weekly digest email',
    what: 'The "Repeating charges" list, and the Monday summary.',
    how: [
      ['Grouping', 'Merchant names are stripped to a comparison key — UPI handles, reference numbers and words like "com" or "pay" removed — because your bank writes the same merchant differently every month.'],
      ['Three occurrences minimum', 'Any two dates are equally spaced, so two charges can never contradict a pattern. Three is the first number that can.'],
      ['The interval', 'The median gap between charges, not the average. One missed month doubles a gap, which drags an average far enough to reject the whole series.'],
      ['Tolerance', 'Gaps within 7 days of that median, because billing dates drift — the 5th lands on a Sunday and the bank posts on the 8th.'],
      ['The price test', 'Amounts must agree within 20%. This is the rule that does the real work: without it the list silently becomes "shops you visit monthly" instead of "things you are paying for".'],
      ['Monthly cost', 'Everything is normalised to a month, so a ₹1,200 yearly renewal sorts against a ₹100 monthly one instead of looking twelve times worse.'],
      ['The weekly digest', 'Every Monday at 09:00 the last 7 days are compared with the 7 before. Only budgets at 80% or more are mentioned, and a week with no spending is not sent at all.'],
    ],
    limit: 'It is pattern matching over your transactions, not a list of your actual subscriptions. A charge whose price moves a lot will be missed, a regular purchase at a steady price may be included, and a subscription you have never been charged for cannot be seen at all. Check your statement before cancelling anything.',
    where: 'server/services/recurringDetector.js, server/services/digestService.js',
  },
  {
    id: 'calendar',
    icon: 'calendar_month',
    color: 'text-ink',
    bg: 'bg-paper',
    text: 'How the month heatmap grades a day',
    keywords: 'calendar heatmap colour day pace grid accessibility',
    what: 'The colour of each cell in "The month at a glance".',
    how: [
      ['Your daily pace', 'The basis — allowance, or your monthly budgets — divided by the number of days in the month.'],
      ['The three steps', 'At or under your pace, over it, or more than double it. Three and not five: adjacent steps in a yellow ramp beyond three fall below the colour difference a normal-sighted eye can reliably tell apart, so a finer scale would be drawing distinctions nobody can see.'],
      ['With no basis set', 'Nothing has been declared, so there is no pace to be over. The cells describe size relative to your own busiest day instead, and the legend changes wording to match — it stops claiming to judge you.'],
      ['Never colour alone', 'Every cell carries its date and amount, today is marked by border weight rather than hue, and there is a table view. The fills are too light to pass contrast against the page on their own, which makes that text mandatory rather than decorative.'],
      ['Day boundaries', 'Days are bucketed in UTC, matching the month totals exactly — so the cells always add up to the figure shown above the grid.'],
    ],
    limit: 'It grades days against a flat average. A day you always spend more on — the weekly shop — looks like overspending every week.',
    where: 'server/services/calendarService.js',
  },
  {
    id: 'security',
    icon: 'security',
    color: 'text-ink',
    bg: 'bg-paper',
    text: 'Security & privacy',
    keywords: 'security privacy password token data storage encryption account',
    what: 'What is stored, where it goes, and what it is protected with.',
    how: [
      ['Passwords', 'Hashed with bcrypt (10 rounds) and never stored in a readable form. Nobody, including us, can read your password back.'],
      ['Sessions', 'A signed JWT valid for 30 days, held on your device. Signing out deletes it.'],
      ['Your data', 'Transactions, budgets and goals live in PostgreSQL, scoped to your account. Every request is filtered by the user id inside your token, never by an id sent by the browser.'],
      ['Bank connections', 'Account aggregator access is read-only. There is no payment capability in this app — it can see transactions, it cannot move money.'],
      ['The assistant', 'Retrieval runs against your rows only. Your question and the retrieved lines are sent to the model provider to generate an answer.'],
      ['Caching', 'Dashboard figures are cached for up to 60 seconds to keep it quick. The cache is an optimisation only — if it is unavailable, everything is read from the database and the numbers are identical.'],
    ],
    limit: 'Confirmed bank SMS are uploaded and stored as original text (see the SMS section). Your question text reaches a third-party model provider when you use the assistant. Both are deliberate and both are avoidable — skip SMS confirmation and skip the assistant, and neither happens.',
    where: 'server/routes/auth.js · server/middleware/verifyJWT.js',
  },
];

function Topic({ topic, open, onToggle }) {
  return (
    <div className="glass-card rounded-[2rem] border border-ink overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`topic-${topic.id}`}
        className="w-full p-6 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-paper-raised transition-all"
      >
        <span className="flex items-center gap-6 min-w-0">
          <span
            className={`w-12 h-12 shrink-0 rounded-2xl ${topic.bg} border border-ink flex items-center justify-center ${topic.color}`}
          >
            <span className="material-symbols-outlined filled text-2xl">{topic.icon}</span>
          </span>
          <span className="text-ink font-display font-bold">{topic.text}</span>
        </span>
        <span
          className={`material-symbols-outlined text-ink-soft transition-transform ${
            open ? 'rotate-90' : ''
          }`}
        >
          chevron_right
        </span>
      </button>

      {open ? (
        <div id={`topic-${topic.id}`} className="px-6 pb-6 -mt-1">
          <p className="text-sm text-ink-soft mb-5">{topic.what}</p>

          <dl className="space-y-4">
            {topic.how.map(([term, detail]) => (
              <div key={term}>
                <dt className="text-[10px] font-display font-bold uppercase tracking-widest text-ink">
                  {term}
                </dt>
                <dd className="text-sm text-ink-soft leading-relaxed mt-1">{detail}</dd>
              </div>
            ))}
          </dl>

          {/* Stated as plainly as the capabilities above it. */}
          <div className="mt-5 pt-4 border-t border-ink/20">
            <p className="text-[10px] font-display font-bold uppercase tracking-widest text-ink">
              What it does not do
            </p>
            <p className="text-sm text-ink-soft leading-relaxed mt-1">{topic.limit}</p>
          </div>

          <p className="mt-4 font-mono text-[11px] text-ink-soft/70 break-words">
            {topic.where}
          </p>
        </div>
      ) : null}
    </div>
  );
}

const HelpPage = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOPICS;
    return TOPICS.filter((t) =>
      `${t.text} ${t.keywords} ${t.what} ${t.limit} ${t.how.flat().join(' ')}`
        .toLowerCase()
        .includes(q)
    );
  }, [query]);

  return (
    <div className="min-h-screen bg-surface p-6 animate-in fade-in duration-500">
      <div className="max-w-2xl mx-auto">
        <header className="flex items-center gap-4 mb-8">
          <button
            onClick={() => navigate(-1)}
            className="p-2 hover:bg-paper-raised rounded-full transition-colors text-ink"
            aria-label="Go back"
          >
            <span className="material-symbols-outlined text-3xl">chevron_left</span>
          </button>
          <h1 className="text-headline-md font-display font-normal text-ink">How this works</h1>
        </header>

        <p className="text-sm text-ink-soft mb-8 ml-2 max-w-xl leading-relaxed">
          Every number in this app can be traced to an arithmetic you can check. Each section
          below gives the maths, the technology behind it, and what it deliberately does not do.
        </p>

        <div className="relative mb-10">
          <span className="material-symbols-outlined absolute left-6 top-1/2 -translate-y-1/2 text-on-surface-variant">
            search
          </span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search — try 'duplicate', 'percent', 'privacy'"
            aria-label="Search help topics"
            className="w-full h-16 bg-paper rounded-3xl pl-16 pr-6 text-on-surface font-display border border-ink focus:border-secondary transition-all outline-none"
          />
        </div>

        <section className="mb-12">
          <h2 className="text-[10px] font-display font-normal uppercase tracking-widest text-on-surface-variant mb-6 ml-2">
            {query.trim() ? `${matches.length} matching` : 'Topics'}
          </h2>

          {matches.length === 0 ? (
            <p className="text-sm text-ink-soft ml-2">
              Nothing matches “{query}”. Try the assistant below — it can answer questions
              about your own spending.
            </p>
          ) : (
            <div className="space-y-4">
              {matches.map((topic) => (
                <Topic
                  key={topic.id}
                  topic={topic}
                  open={openId === topic.id}
                  onToggle={() => setOpenId(openId === topic.id ? null : topic.id)}
                />
              ))}
            </div>
          )}
        </section>

        <div className="grid grid-cols-2 gap-6 mb-12">
          {/* The assistant lives on the dashboard, so this goes there rather than to a
              route that does not exist — which is what it used to do. */}
          <button
            onClick={() => navigate('/dashboard')}
            className="bg-primary-container p-10 rounded-[3rem] flex flex-col items-center justify-center gap-4 hover:scale-[1.02] active:scale-[0.98] transition-all text-on-primary-container border border-ink"
          >
            <span className="material-symbols-outlined text-5xl filled">smart_toy</span>
            <span className="text-xs font-display font-normal uppercase tracking-widest">
              Ask about your money
            </span>
          </button>

          <a
            href="mailto:support@allowanceai.com"
            className="glass-card p-10 rounded-[3rem] flex flex-col items-center justify-center gap-4 hover:scale-[1.02] active:scale-[0.98] transition-all border border-ink"
          >
            <span className="material-symbols-outlined text-5xl text-secondary">mail</span>
            <span className="text-xs font-display font-normal uppercase tracking-widest text-ink">
              Email us
            </span>
          </a>
        </div>

        <footer className="text-center pb-10">
          <p className="text-ink-soft font-display text-xs">v2.4.0 (Stable Release)</p>
          <p className="text-ink-soft font-display font-normal text-[10px] uppercase tracking-widest mt-1">
            Designed for Hostel Life in India
          </p>
        </footer>
      </div>
    </div>
  );
};

export default HelpPage;
