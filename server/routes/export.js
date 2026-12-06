// Downloading your own data.
//
// Table stakes for anything holding a person's finances, and the thing that makes the
// app safe to try: a user who can take their transactions out at any time is not
// locked in. It is also the shortest path to a PDF — the browser's own print dialog
// produces one from the printable view, with no rendering library on the server.

const express = require('express');
const verifyJWT = require('../middleware/verifyJWT');
const prisma = require('../config/prisma');
const { transactionsToCsv, parseMonth, currentMonth } = require('../services/exportService');

const router = express.Router();
router.use(verifyJWT);

async function monthTransactions(userId, window) {
  return prisma.transaction.findMany({
    where: { userId, occurredAt: { gte: window.start, lt: window.end } },
    orderBy: { occurredAt: 'asc' },
    include: { category: { select: { name: true } } },
  });
}

// `?month=YYYY-MM`, defaulting to the current month. `?month=all` takes everything.
function resolveWindow(raw) {
  if (String(raw || '').trim().toLowerCase() === 'all') {
    return { start: new Date(0), end: new Date(8.64e15), label: 'all-time' };
  }
  if (raw) return parseMonth(raw);
  return currentMonth();
}

router.get('/transactions.csv', async (req, res) => {
  try {
    const window = resolveWindow(req.query.month);
    if (!window) {
      // An unparsable month is a 400, never a silent fall back to "this month". The
      // user would get a file, see plausible rows, and have no way to know it is not
      // the period they asked for.
      return res.status(400).json({ error: 'month must be YYYY-MM, or "all"' });
    }

    const rows = await monthTransactions(req.userId, window);
    const csv = transactionsToCsv(rows);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="allowanceai-${window.label}.csv"`
    );
    // A BOM so Excel on Windows reads the file as UTF-8. Without it the rupee sign and
    // every non-ASCII merchant name arrive mojibake, which looks like corruption.
    res.send(`﻿${csv}`);
  } catch (error) {
    console.error('CSV export failed:', error);
    res.status(500).json({ error: 'Could not build that export' });
  }
});

// The same month as JSON, shaped for the printable view the client renders and the
// browser turns into a PDF. Separate from /dashboard/summary because that is about
// *now* (safe-to-spend, today's total) and this is a closed statement for one month.
router.get('/month', async (req, res) => {
  try {
    const window = resolveWindow(req.query.month);
    if (!window) {
      return res.status(400).json({ error: 'month must be YYYY-MM, or "all"' });
    }

    const rows = await monthTransactions(req.userId, window);
    // Duplicates are excluded from every total, exactly as the dashboard does. A
    // printed statement that disagreed with the screen it was printed from would be
    // the worst possible place for that discrepancy to show up.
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

    res.json({
      month: window.label,
      spend: Math.round(spend * 100) / 100,
      credits: Math.round(credits * 100) / 100,
      transactionCount: counted.length,
      duplicatesExcluded: rows.length - counted.length,
      byCategory: [...byCategory.entries()]
        .map(([name, amount]) => ({
          name,
          amount: Math.round(amount * 100) / 100,
          percent: spend > 0 ? Math.round((amount / spend) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.amount - a.amount),
      transactions: counted.map((r) => ({
        id: r.id,
        occurredAt: r.occurredAt,
        merchant: r.merchant,
        categoryName: r.category ? r.category.name : null,
        amount: Number(r.amount),
        source: r.source,
      })),
    });
  } catch (error) {
    console.error('Month export failed:', error);
    res.status(500).json({ error: 'Could not build that report' });
  }
});

module.exports = router;
