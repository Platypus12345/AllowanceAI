const express = require('express');
const verifyJWT = require('../middleware/verifyJWT');
const prisma = require('../config/prisma');
const ingest = require('../services/ingestService');
const { invalidateSummary } = require('../services/dashboardService');
const { publishToUser } = require('../services/realtime');
const { indexTransactionInBackground } = require('../services/assistantClient');
const { detectRecurring } = require('../services/recurringDetector');

const router = express.Router();
router.use(verifyJWT);

router.get('/', async (req, res) => {
  try {
    const rows = await ingest.listTransactions(req.userId);
    res.json(rows);
  } catch (error) {
    console.error('List transactions failed:', error);
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

// Subscriptions and other charges that repeat — detected from the transactions already
// ingested, not declared by the user.
//
// Mounted ABOVE nothing in particular but kept away from a `/:id` route on purpose: if
// one is ever added, `/recurring` must stay a literal path and not be read as an id.
//
// Three years of history, then a staleness filter — not a short window.
//
// The first cut looked back one year, which quietly made a whole class of charge
// undetectable: the detector needs three occurrences, so a yearly subscription needs
// three years of history and a quarterly one needs nine months. A one-year window can
// never satisfy the yearly case, and the domain renewal that costs more than anything
// else on the list is exactly the charge people forget about.
//
// The thing a short window was trying to prevent — "you are paying for this" about
// something cancelled 18 months ago — is handled properly below by dropping charges
// more than one full period overdue. That test scales with the charge: two months late
// retires a monthly subscription and leaves a yearly one alone, which a fixed cutoff
// in days cannot do.
const RECURRING_LOOKBACK_YEARS = 3;

router.get('/recurring', async (req, res) => {
  try {
    const since = new Date();
    since.setUTCFullYear(since.getUTCFullYear() - RECURRING_LOOKBACK_YEARS);

    const rows = await prisma.transaction.findMany({
      where: {
        userId: req.userId,
        isDuplicateFlag: false,
        amount: { gt: 0 },
        occurredAt: { gte: since },
      },
      orderBy: { occurredAt: 'asc' },
      include: { category: { select: { name: true } } },
    });

    const detected = detectRecurring(
      rows.map((t) => ({
        id: t.id,
        amount: Number(t.amount),
        merchant: t.merchant,
        occurredAt: t.occurredAt,
        categoryName: t.category ? t.category.name : null,
      }))
    );

    // A charge more than one whole period past due is a lapse, not a subscription.
    // Scaled to the charge's own cycle: a monthly one is retired after ~2 months of
    // silence, a yearly one is given a year, and neither number has to be guessed.
    const charges = detected.filter((c) => c.daysUntilNext > -c.periodDays);

    res.json({
      charges,
      // The headline the list is for: what these cost together every month. Summing
      // the raw amounts would add a yearly 1,200 to a monthly 100 and call it 1,300.
      monthlyTotal: Math.round(charges.reduce((acc, c) => acc + c.monthlyCost, 0) * 100) / 100,
      // Stated so the client can explain an empty list. "No subscriptions found" and
      // "not enough history to tell yet" are different answers, and only one of them
      // means the user is paying for nothing.
      windowStart: since.toISOString(),
      transactionsConsidered: rows.length,
    });
  } catch (error) {
    console.error('Recurring detection failed:', error);
    res.status(500).json({ error: 'Failed to look for recurring charges' });
  }
});

// Manual entry — the only way to add a transaction from the web client.
// `direction` follows the parser convention: debit is stored positive (a spend),
// credit negative, so spend SUMs stay comparable across sms / setu_aa / manual.
router.post('/', async (req, res) => {
  try {
    const { amount, merchant, categoryId, occurredAt, direction, rawText } = req.body || {};

    const numeric = Number(amount);
    if (amount == null || amount === '' || Number.isNaN(numeric)) {
      return res.status(400).json({ error: 'Valid amount is required' });
    }
    if (numeric === 0) {
      return res.status(400).json({ error: 'Amount must not be zero' });
    }
    if (direction != null && !['debit', 'credit'].includes(direction)) {
      return res.status(400).json({ error: "direction must be 'debit' or 'credit'" });
    }
    if (occurredAt != null && Number.isNaN(new Date(occurredAt).getTime())) {
      return res.status(400).json({ error: 'occurredAt must be a valid date' });
    }

    // Same ownership check the budgets route uses: a user may only attach their own
    // categories or a system default, never another user's.
    if (categoryId) {
      const cat = await prisma.category.findFirst({
        where: {
          id: categoryId,
          OR: [{ userId: req.userId }, { isDefault: true }],
        },
      });
      if (!cat) {
        return res.status(400).json({ error: 'Invalid categoryId' });
      }
    }

    const result = await ingest.createManual({
      userId: req.userId,
      amount: numeric,
      merchant: typeof merchant === 'string' ? merchant.trim() || null : null,
      categoryId: categoryId || null,
      occurredAt,
      direction,
      rawText,
    });

    await invalidateSummary(req.userId);
    publishToUser(req.userId, { type: 'transaction.created' });

    // Make it retrievable by the assistant. Deliberately not awaited and it never
    // rejects: a recorded spend is the product, its searchability is a convenience, so
    // a sleeping or unconfigured ai-service must not fail this write. POST
    // /api/assistant/reindex catches up anything missed.
    if (result && result.transaction && result.transaction.id) {
      indexTransactionInBackground(result.transaction.id);
    }

    res.status(201).json(result);
  } catch (error) {
    console.error('Create manual transaction failed:', error);
    res.status(500).json({ error: 'Failed to create transaction' });
  }
});

module.exports = router;
