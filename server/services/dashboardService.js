// Dashboard aggregation — the single read the v2 client needs to paint its landing page.
//
// Spend convention, matching smsParser / setuAdapter / createManual:
//   amount > 0  -> a debit (money out). This is what "spend" means everywhere.
//   amount < 0  -> a credit (money in). Never counted as spend.
// Rows with is_duplicate_flag = true are excluded throughout: that flag exists so the
// same spend arriving twice (SMS then Setu AA, or SMS then hand-keyed) is not counted
// twice, and an aggregate that ignored it would undo Phase 2's whole point.

const prisma = require('../config/prisma');
const { computeSpendingHealth } = require('./spendingHealth');

/** Start/end of the calendar month containing `now`, plus start of that day. */
function monthWindow(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const dayEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  );
  return { start, end, dayStart, dayEnd };
}

function num(value) {
  return Number(value || 0);
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * A percentage that does not round away the truth.
 *
 * `Math.round` lied at both ends. ₹200 saved toward a ₹10,00,000 car is 0.02%, which
 * rounded to "0% saved" — indistinguishable from having saved nothing, next to a figure
 * plainly showing ₹200. And 9,980 of 10,000 rounded to "100%", which reads as done when
 * ₹20 is still owed.
 *
 * So: under 1% keeps two decimals rather than collapsing to zero, and a value short of
 * the target never displays as 100. Over 100 is left alone — an overspent budget really
 * is at 126%, and that is the number to show.
 */
function percentOf(part, whole) {
  if (!(whole > 0)) return 0;
  const raw = (part / whole) * 100;
  if (raw <= 0) return 0;
  if (raw >= 100) return Math.round(raw);
  // Two decimals below 1%, so a real but tiny amount of progress stays visible.
  if (raw < 1) return Math.max(0.01, Math.round(raw * 100) / 100);
  const rounded = Math.round(raw);
  // Rounding must not promote "nearly done" to "done".
  return rounded >= 100 ? 99.9 : rounded;
}

async function buildSummary(userId, now = new Date()) {
  const { start, end, dayStart, dayEnd } = monthWindow(now);

  const spendWhere = {
    userId,
    isDuplicateFlag: false,
    amount: { gt: 0 },
    occurredAt: { gte: start, lt: end },
  };

  const [monthAgg, todayAgg, byCategory, budgets, goals, recent, user] = await Promise.all([
    prisma.transaction.aggregate({
      where: spendWhere,
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.transaction.aggregate({
      // Today ends tomorrow, not at month end. This read `lt: end`, which counted
      // every row dated from this morning to the last day of the month as spent
      // TODAY — so one future-dated transaction inflated today's figure and drove
      // safe-to-spend to zero with a "slow down" verdict the user had not earned.
      // Nothing in the web form sets a date, which is why it stayed hidden; the SMS
      // and Setu paths take their timestamp from the message, where a device clock or
      // a timezone-mangled bank stamp lands in the future easily enough.
      where: { ...spendWhere, occurredAt: { gte: dayStart, lt: dayEnd } },
      _sum: { amount: true },
    }),
    prisma.transaction.groupBy({
      by: ['categoryId'],
      where: spendWhere,
      _sum: { amount: true },
    }),
    prisma.budget.findMany({
      where: { userId },
      include: { category: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.goal.findMany({
      where: { userId },
      orderBy: { targetDate: 'asc' },
    }),
    prisma.transaction.findMany({
      where: { userId, isDuplicateFlag: false },
      orderBy: { occurredAt: 'desc' },
      take: 10,
      include: { category: true },
    }),
    // Needed for safe-to-spend: it is `money left / days left`, and `monthly_allowance`
    // is where "money left" comes from when the user has told us. Selected narrowly —
    // the dashboard has no business reading a password hash.
    prisma.user.findUnique({
      where: { id: userId },
      select: { monthlyAllowance: true },
    }),
  ]);

  const spentByCategory = new Map(
    byCategory.map((row) => [row.categoryId, num(row._sum.amount)])
  );

  const budgetRows = budgets.map((b) => {
    const amount = num(b.amount);
    // A budget with no category is an overall cap, so it is measured against all spend.
    const spent = b.categoryId
      ? spentByCategory.get(b.categoryId) || 0
      : num(monthAgg._sum.amount);
    return {
      id: b.id,
      categoryId: b.categoryId,
      categoryName: b.category ? b.category.name : 'Overall',
      period: b.period,
      amount: round2(amount),
      spent: round2(spent),
      remaining: round2(amount - spent),
      percentUsed: percentOf(spent, amount),
      overBudget: spent > amount,
    };
  });

  const goalRows = goals.map((g) => {
    const target = num(g.targetAmount);
    const current = num(g.currentAmount);
    return {
      id: g.id,
      title: g.title,
      targetAmount: round2(target),
      currentAmount: round2(current),
      targetDate: g.targetDate,
      percent: Math.min(100, percentOf(current, target)),
    };
  });

  const totalBudget = budgetRows.reduce((acc, b) => acc + b.amount, 0);
  const monthSpend = num(monthAgg._sum.amount);
  const todaySpend = num(todayAgg._sum.amount);

  // Budget headroom, computed per pot and never netted across them.
  //
  // This used to be `totalBudget - monthSpend`, which was wrong in two ways that both
  // read as a plausible number:
  //
  //  1. It subtracted spend no budget covers. Spend 1,000 on a category with no budget
  //     and "left of budget" fell by 1,000 while every budget sat untouched.
  //  2. It netted an overspend against unrelated slack. 3,000 against a 455 cap beside
  //     an untouched 2,222 one reported a single -1,523 — one figure for "one budget is
  //     blown and another is barely used", which are not the same situation and do not
  //     have the same fix.
  //
  // Category budgets are not one pot: Entertainment's unused money cannot be spent on
  // food. So headroom sums only what is genuinely left (`max(0, remaining)`), overspend
  // is reported separately rather than cancelling it, and spend outside every budget is
  // its own figure instead of being quietly deducted from the pots.
  const hasOverallCap = budgetRows.some((b) => b.categoryId == null);
  const budgetedCategoryIds = new Set(
    budgetRows.filter((b) => b.categoryId != null).map((b) => b.categoryId)
  );

  const remainingHeadroom = budgetRows.reduce((acc, b) => acc + Math.max(0, b.remaining), 0);
  const overspent = budgetRows.reduce((acc, b) => acc + Math.max(0, -b.remaining), 0);
  const overBudgetCount = budgetRows.filter((b) => b.overBudget).length;

  // An overall cap (no category) is measured against all spend, so with one present
  // nothing is unbudgeted. Otherwise it is whatever fell outside a budgeted category —
  // including spend with no category at all, which no budget can cover.
  const unbudgetedSpend = hasOverallCap
    ? 0
    : [...spentByCategory.entries()].reduce(
        (acc, [categoryId, amount]) =>
          categoryId != null && budgetedCategoryIds.has(categoryId) ? acc : acc + amount,
        0
      );

  // The fallback basis counts only monthly budgets. A weekly budget of 500 is not 500
  // of monthly headroom, and silently treating it as such would overstate safe-to-spend
  // by roughly 4x — so it is excluded rather than approximated.
  const monthlyBudgeted = budgetRows
    .filter((b) => b.period === 'monthly')
    .reduce((acc, b) => acc + b.amount, 0);

  const health = computeSpendingHealth({
    allowance: user && user.monthlyAllowance != null ? Number(user.monthlyAllowance) : null,
    totalBudgeted: monthlyBudgeted,
    monthSpend,
    todaySpend,
    now,
  });

  return {
    generatedAt: new Date().toISOString(),
    month: { start: start.toISOString(), end: end.toISOString() },
    spend: {
      month: round2(monthSpend),
      today: round2(todaySpend),
      transactionCount: monthAgg._count._all,
    },
    health,
    budgets: budgetRows,
    totals: {
      budgeted: round2(totalBudget),
      // Real headroom: what is left in pots that still have something left. An
      // overspent pot contributes 0 here, never a negative that eats another's slack.
      remaining: round2(remainingHeadroom),
      // How far the over-budget categories have gone past their caps, as a positive
      // number. Reported, not subtracted.
      overspent: round2(overspent),
      overBudgetCount,
      // Month spend that no budget covers. Previously this was deducted from the pots,
      // which made unbudgeted spending look like budgeted spending.
      unbudgetedSpend: round2(unbudgetedSpend),
    },
    goals: goalRows,
    recentTransactions: recent.map((t) => ({
      id: t.id,
      amount: num(t.amount),
      merchant: t.merchant,
      source: t.source,
      categoryName: t.category ? t.category.name : null,
      occurredAt: t.occurredAt,
    })),
  };
}

function cacheKey(userId) {
  return `dashboard:summary:${userId}`;
}

// Call after anything that changes what the summary would say: a new transaction, a
// budget or goal write. Fail-open like the rest of the cache — if Redis is absent this
// is a no-op, and the 60s TTL is the backstop either way.
async function invalidateSummary(userId) {
  const { cacheDel } = require('../config/redis');
  return cacheDel(cacheKey(userId));
}

module.exports = { buildSummary, cacheKey, monthWindow, invalidateSummary };
