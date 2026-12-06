// The weekly digest — a nudge that does not require opening the app.
//
// The problem statement this answers is "don't make logging and checking feel like
// homework". Everything else in the app is pull: the user has to decide to look. A
// student who has stopped looking is exactly the student who most needs to, and no
// dashboard, however good, reaches them.
//
// buildDigest is split from delivery on purpose. The same content goes to an in-app
// notification, an email where one is configured, and a preview endpoint — and the
// preview has to be able to show exactly what would be sent, which it cannot do if
// the text is assembled inside a mailer.

const prisma = require('../config/prisma');
const { detectRecurring } = require('./recurringDetector');

const DAY_MS = 24 * 60 * 60 * 1000;

function round2(value) {
  return Math.round(value * 100) / 100;
}

function sumSpend(rows) {
  return rows.reduce((acc, r) => {
    const amount = Number(r.amount);
    return amount > 0 ? acc + amount : acc;
  }, 0);
}

/**
 * Compare this week against last week.
 *
 * Returned as a signed difference AND a direction rather than a percentage alone,
 * because a percentage off a near-zero base is a lie: spending ₹20 one week and ₹200
 * the next is "up 900%", which reads as a catastrophe and is a tenth of a normal week.
 * The client shows the rupee figure first for that reason.
 */
function compare(thisWeek, lastWeek) {
  const diff = round2(thisWeek - lastWeek);
  const percent =
    lastWeek > 0 ? Math.round((thisWeek / lastWeek - 1) * 100) : null;
  return {
    amount: diff,
    percent,
    direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat',
    // True when the comparison is not worth making. The client should say "no spending
    // last week to compare with" rather than print a percentage built on nothing.
    comparable: lastWeek > 0,
  };
}

/**
 * @param {string} userId
 * @param {Date} now end of the window (exclusive)
 */
async function buildDigest(userId, now = new Date()) {
  const weekStart = new Date(now.getTime() - 7 * DAY_MS);
  const priorStart = new Date(now.getTime() - 14 * DAY_MS);

  const [recent, budgets, goals, yearRows] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        isDuplicateFlag: false,
        occurredAt: { gte: priorStart, lt: now },
      },
      include: { category: { select: { name: true } } },
      orderBy: { occurredAt: 'desc' },
    }),
    prisma.budget.findMany({ where: { userId }, include: { category: true } }),
    prisma.goal.findMany({ where: { userId } }),
    // For the "coming up" line. A digest that warns about a 1,500 gym charge landing
    // on Tuesday is the one thing here that can change a decision before it is made.
    prisma.transaction.findMany({
      where: {
        userId,
        isDuplicateFlag: false,
        amount: { gt: 0 },
        occurredAt: { gte: new Date(now.getTime() - 3 * 365 * DAY_MS) },
      },
      select: { id: true, amount: true, merchant: true, occurredAt: true },
    }),
  ]);

  const thisWeekRows = recent.filter((r) => r.occurredAt >= weekStart);
  const lastWeekRows = recent.filter((r) => r.occurredAt < weekStart);

  const thisWeek = sumSpend(thisWeekRows);
  const lastWeek = sumSpend(lastWeekRows);

  const byCategory = new Map();
  for (const r of thisWeekRows) {
    const amount = Number(r.amount);
    if (!(amount > 0)) continue;
    const name = r.category ? r.category.name : 'Uncategorised';
    byCategory.set(name, (byCategory.get(name) || 0) + amount);
  }

  // Budgets measured against the CALENDAR MONTH, not the week — that is the period
  // they were set for, and reporting a weekly slice of a monthly cap would invent a
  // number the user never agreed to.
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthRows = await prisma.transaction.groupBy({
    by: ['categoryId'],
    where: {
      userId,
      isDuplicateFlag: false,
      amount: { gt: 0 },
      occurredAt: { gte: monthStart, lt: now },
    },
    _sum: { amount: true },
  });
  const monthSpendByCategory = new Map(
    monthRows.map((r) => [r.categoryId, Number(r._sum.amount || 0)])
  );
  const monthSpendTotal = monthRows.reduce((acc, r) => acc + Number(r._sum.amount || 0), 0);

  const budgetAlerts = budgets
    .map((b) => {
      const amount = Number(b.amount);
      const spent = b.categoryId
        ? monthSpendByCategory.get(b.categoryId) || 0
        : monthSpendTotal;
      return {
        name: b.category ? b.category.name : 'Overall',
        amount: round2(amount),
        spent: round2(spent),
        remaining: round2(amount - spent),
        percentUsed: amount > 0 ? Math.round((spent / amount) * 100) : 0,
      };
    })
    // Only the ones worth interrupting someone about. A budget at 40% is not news.
    .filter((b) => b.percentUsed >= 80)
    .sort((a, b) => b.percentUsed - a.percentUsed);

  const upcoming = detectRecurring(
    yearRows.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      merchant: r.merchant,
      occurredAt: r.occurredAt,
    })),
    now
  )
    .filter((c) => c.daysUntilNext >= 0 && c.daysUntilNext <= 7)
    .map((c) => ({
      label: c.label,
      amount: c.typicalAmount,
      daysUntilNext: c.daysUntilNext,
    }));

  const biggest = thisWeekRows
    .filter((r) => Number(r.amount) > 0)
    .sort((a, b) => Number(b.amount) - Number(a.amount))[0];

  return {
    generatedAt: now.toISOString(),
    window: { start: weekStart.toISOString(), end: now.toISOString() },
    spend: round2(thisWeek),
    previousSpend: round2(lastWeek),
    transactionCount: thisWeekRows.filter((r) => Number(r.amount) > 0).length,
    change: compare(thisWeek, lastWeek),
    topCategories: [...byCategory.entries()]
      .map(([name, amount]) => ({ name, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3),
    biggestSpend: biggest
      ? {
          merchant: biggest.merchant,
          amount: round2(Number(biggest.amount)),
          occurredAt: biggest.occurredAt,
        }
      : null,
    budgetAlerts,
    upcoming,
    goals: goals.map((g) => ({
      title: g.title,
      currentAmount: round2(Number(g.currentAmount)),
      targetAmount: round2(Number(g.targetAmount)),
    })),
    // A digest with nothing in it should not be sent. Checked here rather than at the
    // send site so the preview and the mailer cannot disagree about what "empty" means.
    worthSending:
      thisWeek > 0 || budgetAlerts.length > 0 || upcoming.length > 0,
  };
}

/** Plain text, for an email body and for the notification payload's summary line. */
function digestToText(digest, formatMoney = (v) => `INR ${v.toFixed(2)}`) {
  const lines = [];
  lines.push(`You spent ${formatMoney(digest.spend)} in the last 7 days.`);

  if (digest.change.comparable) {
    const word = digest.change.direction === 'up' ? 'more' : 'less';
    if (digest.change.direction !== 'flat') {
      lines.push(
        `That is ${formatMoney(Math.abs(digest.change.amount))} ${word} than the week before.`
      );
    } else {
      lines.push('Exactly the same as the week before.');
    }
  } else {
    lines.push('There was no spending the week before to compare with.');
  }

  if (digest.topCategories.length > 0) {
    lines.push(
      `Mostly: ${digest.topCategories.map((c) => `${c.name} ${formatMoney(c.amount)}`).join(', ')}.`
    );
  }

  for (const b of digest.budgetAlerts) {
    lines.push(
      b.remaining < 0
        ? `${b.name} is over budget by ${formatMoney(Math.abs(b.remaining))}.`
        : `${b.name} is at ${b.percentUsed}% — ${formatMoney(b.remaining)} left this month.`
    );
  }

  for (const u of digest.upcoming) {
    lines.push(
      `${u.label} (${formatMoney(u.amount)}) is due in ${u.daysUntilNext} day${u.daysUntilNext === 1 ? '' : 's'}.`
    );
  }

  return lines.join('\n');
}

module.exports = { buildDigest, digestToText, compare };
