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
const { buildMonthReport } = require('../services/monthReportService');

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
//
// The figures come from monthReportService, which the public share link also uses —
// one builder, so the statement a student prints and the one a parent opens from a
// link cannot drift apart.
router.get('/month', async (req, res) => {
  try {
    const window = resolveWindow(req.query.month);
    if (!window) {
      return res.status(400).json({ error: 'month must be YYYY-MM, or "all"' });
    }
    res.json(await buildMonthReport(req.userId, window, { detail: 'full' }));
  } catch (error) {
    console.error('Month export failed:', error);
    res.status(500).json({ error: 'Could not build that report' });
  }
});

module.exports = router;
