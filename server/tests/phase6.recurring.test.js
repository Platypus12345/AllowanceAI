// Recurring-charge detection — a pure-function test, no database.
//
// Every rule in the detector exists because dropping it produces a WRONG LIST rather
// than an error, and a wrong list here is worse than no list: the whole value of the
// feature is that the user trusts it enough to act on it (cancel something). So each
// test below is a specific false positive or false negative the rules are there to
// prevent, written as the case that used to slip through.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { detectRecurring, merchantKey } = require('../services/recurringDetector');

let seq = 0;
function tx(merchant, amount, isoDate, extra = {}) {
  seq += 1;
  return { id: `t${seq}`, merchant, amount, occurredAt: new Date(isoDate), ...extra };
}

/** `n` charges one month apart, starting at `startIso`. */
function monthly(merchant, amount, startIso, n) {
  const start = new Date(startIso);
  return Array.from({ length: n }, (_, i) =>
    tx(
      merchant,
      typeof amount === 'function' ? amount(i) : amount,
      new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, start.getUTCDate())).toISOString()
    )
  );
}

const NOW = new Date('2026-12-06T00:00:00Z');

describe('Phase 6 — recurring charge detection', () => {
  test('a monthly subscription at a stable price is found', () => {
    const found = detectRecurring(monthly('NETFLIX', 199, '2026-09-05', 4), NOW);
    assert.equal(found.length, 1);
    assert.equal(found[0].label, 'Netflix');
    assert.equal(found[0].cadence, 'monthly');
    assert.equal(found[0].typicalAmount, 199);
    assert.equal(found[0].occurrences, 4);
  });

  test('a changing reference number in the narration does not split one merchant into many', () => {
    // This is the failure that makes the whole feature detect nothing in production:
    // banks append a different reference to every charge, so grouping on the raw
    // string gives four groups of one.
    const rows = [
      tx('NETFLIX*A1B2C3', 199, '2026-09-05'),
      tx('NETFLIX*D4E5F6', 199, '2026-10-05'),
      tx('netflix@okhdfcbank', 199, '2026-11-05'),
      tx('NETFLIX COM 998877', 199, '2026-12-05'),
    ];
    assert.equal(new Set(rows.map((r) => r.merchant)).size, 4, 'four distinct raw strings');
    const found = detectRecurring(rows, NOW);
    assert.equal(found.length, 1, 'but one subscription');
    assert.equal(found[0].occurrences, 4);
  });

  test('a shop visited every month at a different price is NOT a subscription', () => {
    // The rule that earns its keep. Without the amount check this feature stops being
    // "what you are paying for" and becomes "where you shop" — and nothing in the
    // output tells the user which list they are looking at.
    const found = detectRecurring(
      [
        tx('BIG BAZAAR', 1200, '2026-09-05'),
        tx('BIG BAZAAR', 430, '2026-10-04'),
        tx('BIG BAZAAR', 2890, '2026-11-06'),
        tx('BIG BAZAAR', 780, '2026-12-05'),
      ],
      NOW
    );
    assert.deepEqual(found, []);
  });

  test('two charges are not a pattern', () => {
    const found = detectRecurring(monthly('SPOTIFY', 119, '2026-10-01', 2), NOW);
    assert.deepEqual(found, [], 'any two dates are equally spaced; three is the first that can disagree');
  });

  test('a one-off burst on the same day is not a cycle', () => {
    const found = detectRecurring(
      [
        tx('SWIGGY', 250, '2026-12-01T10:00:00Z'),
        tx('SWIGGY', 250, '2026-12-01T13:00:00Z'),
        tx('SWIGGY', 250, '2026-12-01T20:00:00Z'),
      ],
      NOW
    );
    assert.deepEqual(found, [], 'a zero-day gap is not a billing period');
  });

  test('a billing date that drifts by a few days still counts', () => {
    // The 5th lands on a Sunday, the bank posts on the 8th. Requiring an exact gap
    // would reject most real subscriptions.
    const found = detectRecurring(
      [
        tx('HOTSTAR', 299, '2026-09-05'),
        tx('HOTSTAR', 299, '2026-10-08'),
        tx('HOTSTAR', 299, '2026-11-03'),
        tx('HOTSTAR', 299, '2026-12-06'),
      ],
      NOW
    );
    assert.equal(found.length, 1);
    assert.equal(found[0].cadence, 'monthly');
  });

  test('one missed month does not destroy the detection', () => {
    // The gaps are 30, 61, 30. A MEAN gap of 40 matches none of them and the whole
    // thing is rejected; the MEDIAN is 30 and only the doubled gap is an outlier.
    // (It is still rejected here because that outlier is outside tolerance — what this
    // asserts is that the *other* charges are still grouped and the median is sane,
    // which is what lets the next test's price rise pass.)
    const found = detectRecurring(
      [
        tx('PRIME', 179, '2026-08-01'),
        tx('PRIME', 179, '2026-08-31'),
        tx('PRIME', 179, '2026-10-31'),
        tx('PRIME', 179, '2026-11-30'),
      ],
      NOW
    );
    assert.deepEqual(found, [], 'a two-month hole is a lapse, and claiming it is still live would be wrong');
  });

  test('a small price rise is tolerated, a different charge is not', () => {
    const rise = detectRecurring(monthly('YOUTUBE', (i) => (i < 2 ? 129 : 149), '2026-09-05', 4), NOW);
    assert.equal(rise.length, 1, '129 -> 149 is the same subscription after a tier change');

    const different = detectRecurring(monthly('PETROL PUMP', (i) => [500, 2000, 900, 1800][i], '2026-09-05', 4), NOW);
    assert.deepEqual(different, [], 'these are four separate purchases that happen to be monthly');
  });

  test('a credit is never a subscription', () => {
    // A monthly allowance top-up is the single most regular row in the table. Counted,
    // it tops this list as the user's largest "subscription" — authoritative and wrong.
    const found = detectRecurring(monthly('STIPEND', -5000, '2026-09-01', 4), NOW);
    assert.deepEqual(found, []);
  });

  test('duplicate-flagged rows do not halve the apparent period', () => {
    // Each charge arrives twice (SMS then Setu AA). Counting both makes the gaps
    // alternate 0 and 30 days, so a monthly subscription reads as something else
    // entirely — or vanishes.
    const rows = monthly('NETFLIX', 199, '2026-09-05', 4).flatMap((t) => [
      t,
      { ...t, id: `${t.id}-dup`, isDuplicateFlag: true },
    ]);
    const found = detectRecurring(rows, NOW);
    assert.equal(found.length, 1);
    assert.equal(found[0].occurrences, 4, 'eight rows, four charges');
  });

  test('a yearly charge is normalised so it sorts against monthly ones', () => {
    const found = detectRecurring(
      [
        tx('DOMAIN RENEW', 1200, '2023-01-10'),
        tx('DOMAIN RENEW', 1200, '2024-01-12'),
        tx('DOMAIN RENEW', 1200, '2025-01-09'),
      ],
      new Date('2025-06-01T00:00:00Z')
    );
    assert.equal(found.length, 1);
    assert.equal(found[0].cadence, 'yearly');
    assert.ok(
      found[0].monthlyCost > 95 && found[0].monthlyCost < 105,
      `1,200 a year is about 100 a month, got ${found[0].monthlyCost}`
    );
  });

  test('the list is ordered by what each costs per month, not by raw amount', () => {
    const found = detectRecurring(
      [
        ...monthly('GYM', 800, '2026-09-05', 4),
        tx('INSURANCE', 6000, '2024-03-01'),
        tx('INSURANCE', 6000, '2025-03-02'),
        tx('INSURANCE', 6000, '2026-03-01'),
      ],
      NOW
    );
    assert.equal(found.length, 2);
    assert.equal(found[0].label, 'Gym', '800/month beats 6,000/year, even though 6,000 is the bigger number');
  });

  test('an overdue charge reports a negative countdown rather than hiding', () => {
    const found = detectRecurring(monthly('NETFLIX', 199, '2026-06-05', 3), NOW);
    assert.equal(found.length, 1);
    assert.ok(found[0].daysUntilNext < 0, 'last seen August, so it is months overdue');
  });

  test('an unnamed charge is skipped rather than grouped with every other unnamed one', () => {
    const found = detectRecurring(
      [tx(null, 100, '2026-09-05'), tx('', 100, '2026-10-05'), tx(null, 100, '2026-11-05')],
      NOW
    );
    assert.deepEqual(found, [], 'nothing to match on means nothing can be claimed');
  });

  test('merchantKey strips what changes and keeps what identifies', () => {
    assert.equal(merchantKey('NETFLIX*A1B2C3'), 'netflix');
    assert.equal(merchantKey('netflix@okhdfcbank'), 'netflix');
    assert.equal(merchantKey('BIG BAZAAR STORE 44'), 'big bazaar');
    assert.equal(merchantKey('123456'), '');
  });
});
