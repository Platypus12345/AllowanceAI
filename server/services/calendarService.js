// Per-day spend for one calendar month — the data behind the dashboard heatmap.
//
// Spend convention is the same one dashboardService documents and the parsers enforce:
//   amount > 0  -> a debit (money out). This is what "spend" means everywhere.
//   amount < 0  -> a credit (money in). Reported separately as `received`, never as spend.
// is_duplicate_flag rows are excluded, so the calendar cannot double-count a spend that
// arrived twice (SMS then Setu AA, or SMS then hand-keyed).
//
// Day keys are UTC, matching monthWindow() in dashboardService. This matters: if the
// heatmap bucketed by local date while the month total bucketed by UTC, the days would
// not sum to the total the user sees two blocks higher up, and that discrepancy would be
// invisible until someone added it up by hand.
//
// Rows are bucketed in JS rather than grouped in SQL. Prisma cannot GROUP BY a date
// truncation without raw SQL, and one user-month is tens of rows, not millions — so the
// readable version is also the correct one here.

const prisma = require('../config/prisma');

/** UTC bounds of a given month. `month` is 1-12, not 0-indexed. */
function monthBounds(month, year) {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start, end, daysInMonth };
}

function toDateKey(date) {
  return date.toISOString().slice(0, 10);
}

function num(value) {
  return Number(value || 0);
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/** Validate and default the month/year query pair. Returns null if the input is unusable. */
function resolveMonthYear(query = {}, now = new Date()) {
  const month = query.month == null || query.month === ''
    ? now.getUTCMonth() + 1
    : Number(query.month);
  const year = query.year == null || query.year === ''
    ? now.getUTCFullYear()
    : Number(query.year);

  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  // The lower bound is a sanity check, not a business rule; the upper bound stops a
  // typo'd year from building a Date far enough out to be meaningless.
  if (!Number.isInteger(year) || year < 1970 || year > 9999) return null;

  return { month, year };
}

// Four states, in rising severity. Three is too few to see a pattern and five cannot be
// told apart in a yellow ramp — #FFD95A and #E0A800 measure ΔE 13.4 for normal vision,
// under the 15 floor, so a five-step scale would be showing distinctions the eye cannot
// make. See docs/Design.md §6.
const LEVELS = ['none', 'within', 'over', 'far'];

/**
 * Grade a day's spend.
 *
 * With a baseline (an allowance or monthly budgets to divide) the levels are a real
 * judgement: at or under the daily pace, over it, or more than double it.
 *
 * Without one, nobody has told us what there is to spend, so there is no pace to be
 * over — grading against an invented figure is exactly what SpendingHealthCard refuses
 * to do. The levels instead describe magnitude relative to the user's own busiest day,
 * and `descriptive: true` tells the client to label the legend accordingly.
 */
function levelFor(spent, { baseline, maxDaySpend }) {
  if (spent <= 0) return 'none';
  if (baseline > 0) {
    if (spent <= baseline) return 'within';
    if (spent <= baseline * 2) return 'over';
    return 'far';
  }
  if (maxDaySpend <= 0) return 'within';
  if (spent <= maxDaySpend / 3) return 'within';
  if (spent <= (maxDaySpend * 2) / 3) return 'over';
  return 'far';
}

async function buildCalendar(userId, { month, year }, now = new Date()) {
  const { start, end, daysInMonth } = monthBounds(month, year);

  const [rows, user, budgets] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        isDuplicateFlag: false,
        occurredAt: { gte: start, lt: end },
      },
      select: {
        amount: true,
        merchant: true,
        occurredAt: true,
        category: { select: { name: true } },
      },
      orderBy: { occurredAt: 'asc' },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { monthlyAllowance: true },
    }),
    // Same fallback basis as spendingHealth: monthly budgets only. A weekly budget of
    // 500 is not 500 of monthly headroom.
    prisma.budget.findMany({
      where: { userId, period: 'monthly' },
      select: { amount: true },
    }),
  ]);

  const allowance =
    user && user.monthlyAllowance != null ? Number(user.monthlyAllowance) : null;
  const budgeted = budgets.reduce((acc, b) => acc + num(b.amount), 0);

  let basis = null;
  let monthMoney = 0;
  if (allowance != null && allowance > 0) {
    basis = 'allowance';
    monthMoney = allowance;
  } else if (budgeted > 0) {
    basis = 'monthly-budgets';
    monthMoney = budgeted;
  }
  const baseline = monthMoney > 0 ? monthMoney / daysInMonth : 0;

  // Every day of the month exists in the response, including the empty ones. A heatmap
  // that omitted them would leave holes in the grid and the client would have to invent
  // the missing keys to lay it out.
  const byKey = new Map();
  for (let d = 1; d <= daysInMonth; d += 1) {
    const key = toDateKey(new Date(Date.UTC(year, month - 1, d)));
    byKey.set(key, {
      date: key,
      spent: 0,
      received: 0,
      transactions: 0,
      categories: {},
      biggestExpense: null,
    });
  }

  for (const row of rows) {
    const key = toDateKey(row.occurredAt);
    const day = byKey.get(key);
    // A row can only fall outside the map if occurredAt is outside [start, end), which
    // the query already excludes. Guarded anyway rather than throwing on undefined.
    if (!day) continue;

    const amount = num(row.amount);
    if (amount < 0) {
      day.received = round2(day.received + Math.abs(amount));
      continue;
    }

    day.spent = round2(day.spent + amount);
    day.transactions += 1;

    const catName = row.category ? row.category.name : 'Uncategorised';
    day.categories[catName] = round2((day.categories[catName] || 0) + amount);

    if (!day.biggestExpense || amount > day.biggestExpense.amount) {
      day.biggestExpense = {
        merchant: row.merchant,
        amount,
        categoryName: row.category ? row.category.name : null,
      };
    }
  }

  const days = [...byKey.values()];
  const maxDaySpend = days.reduce((acc, d) => Math.max(acc, d.spent), 0);
  const totalSpent = round2(days.reduce((acc, d) => acc + d.spent, 0));
  const totalTransactions = days.reduce((acc, d) => acc + d.transactions, 0);

  const graded = days.map((d) => {
    const topCategory =
      Object.entries(d.categories).sort((a, b) => b[1] - a[1])[0] || null;
    return {
      date: d.date,
      spent: d.spent,
      received: d.received,
      transactions: d.transactions,
      level: levelFor(d.spent, { baseline, maxDaySpend }),
      topCategory: topCategory ? { name: topCategory[0], spent: topCategory[1] } : null,
      biggestExpense: d.biggestExpense,
    };
  });

  const busiest = graded.reduce(
    (acc, d) => (acc == null || d.spent > acc.spent ? d : acc),
    null
  );

  const isCurrentMonth =
    now.getUTCFullYear() === year && now.getUTCMonth() + 1 === month;

  return {
    generatedAt: new Date().toISOString(),
    month: {
      month,
      year,
      start: start.toISOString(),
      end: end.toISOString(),
      daysInMonth,
      isCurrentMonth,
      today: isCurrentMonth ? toDateKey(now) : null,
    },
    baseline: {
      // 0 when nothing has been declared. The client must not divide by this.
      dailyPace: round2(baseline),
      monthMoney: round2(monthMoney),
      basis,
      // When there is no basis the levels describe magnitude, they do not judge pace.
      descriptive: basis == null,
    },
    totals: {
      spent: totalSpent,
      transactions: totalTransactions,
      maxDaySpend: round2(maxDaySpend),
      daysWithSpend: graded.filter((d) => d.spent > 0).length,
      busiestDay: busiest && busiest.spent > 0 ? busiest.date : null,
    },
    days: graded,
  };
}

module.exports = { buildCalendar, resolveMonthYear, monthBounds, toDateKey, levelFor, LEVELS };
