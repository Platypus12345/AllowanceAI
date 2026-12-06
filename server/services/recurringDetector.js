// Recurring-charge detection — finding the subscriptions in a pile of transactions.
//
// Nobody remembers everything they are paying for monthly, and that is exactly the
// money a student loses without noticing: three 149-rupee charges are invisible one at
// a time and 5,364 a year together. The data to spot them is already here — SMS and
// Setu AA ingestion give merchant, amount and date — so this is arithmetic over rows
// that already exist, not a new source.
//
// This is a pure function over transaction rows on purpose. It takes no Prisma client
// and does no IO, so the rules below can be tested against hand-built cases instead of
// against whatever happens to be in the database.
//
// ── What counts as recurring ──────────────────────────────────────────────────
//
// A merchant qualifies when ALL of these hold:
//
//   1. At least MIN_OCCURRENCES charges. Two points define a line through any two
//      dates; three is the first number that can disagree with the pattern.
//   2. The gaps between consecutive charges cluster around one period. Judged by the
//      MEDIAN gap, not the mean — one missed month doubles a gap, and a mean is
//      dragged by that single value while a median shrugs it off.
//   3. Every gap is within GAP_TOLERANCE of that median. Billing dates drift (28th
//      lands on a weekend, February is short), so this is a band and not an equality.
//   4. The amounts agree within AMOUNT_TOLERANCE. A subscription's price is stable;
//      a shop you visit monthly charges you something different every time, and
//      without this rule a regular grocery run reads as a subscription.
//
// Rule 4 is the one that does the real work. Dropping it turns this feature from
// "things you are paying for" into "shops you go to", which is a different and much
// less useful list — and the user cannot tell from the output which one they got.

/** Three points is the first number that can contradict a pattern rather than define one. */
const MIN_OCCURRENCES = 3;

/** Billing dates wander. ±7 days absorbs weekends, short months and bank lag. */
const GAP_TOLERANCE_DAYS = 7;

/** Prices move a little (tax, a tier change). More than 20% is a different charge. */
const AMOUNT_TOLERANCE = 0.2;

/** Gaps under a week are a shopping habit, over ~13 months are a coincidence. */
const MIN_PERIOD_DAYS = 6;
const MAX_PERIOD_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Collapse a merchant string to a comparison key.
 *
 * Bank narration for the same merchant is rarely byte-identical: "NETFLIX*A1B2C3",
 * "NETFLIX COM", "netflix@okhdfcbank". The reference suffix in particular changes every
 * month, so without stripping it every charge looks like a different merchant and
 * nothing is ever detected.
 */
const NOISE_WORDS = new Set([
  // Corporate and payment-rail decoration. These appear in some renderings of a
  // merchant's name and not others — "NETFLIX COM" one month, "NETFLIX*A1B2" the next —
  // so leaving them in splits one subscription into two merchants, neither of which
  // reaches the three occurrences the detector needs. Found by a test, not by reading.
  'com', 'www', 'co', 'in', 'india', 'ltd', 'limited', 'pvt', 'private', 'inc', 'llp',
  'store', 'stores', 'shop', 'retail', 'pay', 'payment', 'payments', 'upi', 'bank',
  'the', 'and',
]);

function merchantKey(value) {
  const words = String(value || '')
    .toLowerCase()
    .replace(/@[a-z0-9.]+/g, ' ') // UPI handle
    .replace(/\b[a-z0-9]*\d[a-z0-9]*\b/g, ' ') // reference numbers / order ids
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !NOISE_WORDS.has(w));

  // Two words is enough to tell "big bazaar" from "big basket" while still collapsing
  // "swiggy instamart bengaluru" and "swiggy instamart" onto one key.
  return words.slice(0, 2).join(' ');
}

/** Title-case the comparison key for display: "netflix" -> "Netflix". */
function labelFor(key) {
  return key
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The label a human would use for a gap of roughly this many days. */
function describePeriod(days) {
  if (days <= 9) return 'weekly';
  if (days <= 18) return 'fortnightly';
  if (days <= 45) return 'monthly';
  if (days <= 115) return 'quarterly';
  if (days <= 200) return 'twice a year';
  return 'yearly';
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * @param {Array<{id,amount,merchant,occurredAt,categoryId?,categoryName?,isDuplicateFlag?}>} transactions
 * @param {Date} now  the point "next charge due" is measured from
 * @returns {Array} one entry per detected recurring charge, costliest per month first
 */
function detectRecurring(transactions, now = new Date()) {
  const groups = new Map();

  for (const t of transactions || []) {
    // Credits are not subscriptions. A monthly allowance top-up is the most regular
    // row in the table and would otherwise top this list as the user's biggest
    // "subscription" — a wrong answer that looks authoritative.
    const amount = Number(t.amount);
    if (!(amount > 0)) continue;
    // Duplicate-flagged rows are the same charge counted twice. Left in, they halve
    // the apparent gap and a monthly subscription reads as fortnightly.
    if (t.isDuplicateFlag) continue;

    const key = merchantKey(t.merchant);
    if (!key) continue; // nothing to group on; an unnamed charge cannot be matched

    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({
      id: t.id,
      amount,
      merchant: t.merchant,
      occurredAt: new Date(t.occurredAt),
      categoryName: t.categoryName ?? null,
    });
  }

  const found = [];

  for (const [key, rowsRaw] of groups) {
    const rows = rowsRaw
      .filter((r) => !Number.isNaN(r.occurredAt.getTime()))
      .sort((a, b) => a.occurredAt - b.occurredAt);
    if (rows.length < MIN_OCCURRENCES) continue;

    const gaps = [];
    for (let i = 1; i < rows.length; i += 1) {
      gaps.push((rows[i].occurredAt - rows[i - 1].occurredAt) / DAY_MS);
    }

    const periodDays = median(gaps);
    if (periodDays < MIN_PERIOD_DAYS || periodDays > MAX_PERIOD_DAYS) continue;

    // Two charges on the same day are one purchase split, not a cycle.
    if (gaps.some((g) => Math.abs(g - periodDays) > GAP_TOLERANCE_DAYS)) continue;

    const amounts = rows.map((r) => r.amount);
    const typical = median(amounts);
    if (!(typical > 0)) continue;
    if (amounts.some((a) => Math.abs(a - typical) / typical > AMOUNT_TOLERANCE)) continue;

    const last = rows[rows.length - 1];
    const nextDue = new Date(last.occurredAt.getTime() + periodDays * DAY_MS);

    found.push({
      key,
      // Two names, because neither alone is enough. `label` is the cleaned key, which
      // is what the user calls it ("Netflix"); `merchant` is the raw narration as the
      // bank last wrote it ("NETFLIX*E5F6"), which is the string they will be looking
      // for when they go to their statement to check or to cancel. Showing only the
      // raw form puts a changing reference number in the UI; showing only the clean
      // form leaves them nothing to search for.
      label: labelFor(key),
      merchant: last.merchant,
      categoryName: last.categoryName,
      occurrences: rows.length,
      typicalAmount: round2(typical),
      periodDays: Math.round(periodDays),
      cadence: describePeriod(periodDays),
      firstSeen: rows[0].occurredAt.toISOString(),
      lastSeen: last.occurredAt.toISOString(),
      nextDue: nextDue.toISOString(),
      // Negative once the charge is overdue, which is the signal that a subscription
      // may have lapsed or been cancelled — worth showing, not worth hiding.
      daysUntilNext: Math.round((nextDue - now) / DAY_MS),
      // Everything normalised to a month, so a yearly 1,200 and a monthly 100 sort
      // against each other instead of the yearly one looking twelve times worse.
      monthlyCost: round2((typical * 30.44) / periodDays),
      transactionIds: rows.map((r) => r.id),
    });
  }

  return found.sort((a, b) => b.monthlyCost - a.monthlyCost);
}

module.exports = {
  detectRecurring,
  labelFor,
  merchantKey,
  describePeriod,
  MIN_OCCURRENCES,
  GAP_TOLERANCE_DAYS,
  AMOUNT_TOLERANCE,
};
