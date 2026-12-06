// One month's spend, shaped as a statement.
//
// Lifted out of routes/export.js when the public share link needed the same figures.
// Two code paths producing "the same" report is how a statement a student prints and
// a statement their parent opens come to disagree — and that disagreement would show
// up in the one conversation the feature exists to support.
//
// Distinct from dashboardService.buildSummary, which is about *now*: safe-to-spend,
// today's total, the current month. This is a closed statement for a named month.

const prisma = require('../config/prisma');

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * @param {string} userId
 * @param {{start: Date, end: Date, label: string}} window
 * @param {{detail?: 'summary'|'full'}} options
 *   'summary' omits the transaction list entirely — totals and categories only. It is
 *   what a shared link serves by default: a parent asking "where did it go" is
 *   answered by the category table, and does not need a list of every merchant.
 */
async function buildMonthReport(userId, window, { detail = 'full' } = {}) {
  const rows = await prisma.transaction.findMany({
    where: { userId, occurredAt: { gte: window.start, lt: window.end } },
    orderBy: { occurredAt: 'asc' },
    include: { category: { select: { name: true } } },
  });

  // Duplicates are excluded from every total, exactly as the dashboard does. A printed
  // or shared statement that disagreed with the screen it came from would be the worst
  // possible place for that discrepancy to appear.
  const counted = rows.filter((r) => !r.isDuplicateFlag);

  const spend = counted
    .filter((r) => Number(r.amount) > 0)
    .reduce((acc, r) => acc + Number(r.amount), 0);
  const credits = counted
    .filter((r) => Number(r.amount) < 0)
    .reduce((acc, r) => acc - Number(r.amount), 0);

  const byCategory = new Map();
  for (const r of counted) {
    const amount = Number(r.amount);
    if (!(amount > 0)) continue;
    const name = r.category ? r.category.name : 'Uncategorised';
    byCategory.set(name, (byCategory.get(name) || 0) + amount);
  }

  return {
    month: window.label,
    detail,
    spend: round2(spend),
    credits: round2(credits),
    transactionCount: counted.length,
    duplicatesExcluded: rows.length - counted.length,
    byCategory: [...byCategory.entries()]
      .map(([name, amount]) => ({
        name,
        amount: round2(amount),
        percent: spend > 0 ? Math.round((amount / spend) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.amount - a.amount),
    // Absent, not empty, at summary detail — so a client can tell "this report does
    // not include transactions" from "this month had none", which are different facts
    // and would otherwise render the same way.
    transactions:
      detail === 'full'
        ? counted.map((r) => ({
            id: r.id,
            occurredAt: r.occurredAt,
            merchant: r.merchant,
            categoryName: r.category ? r.category.name : null,
            amount: Number(r.amount),
            source: r.source,
          }))
        : null,
  };
}

module.exports = { buildMonthReport };
