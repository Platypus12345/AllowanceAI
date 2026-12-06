// The only unauthenticated data route in the app.
//
// Anyone holding the URL gets this, so it is written around one question: what can
// someone with this token reach, and what can they never reach from it?
//
//   * One month, named when the link was made. Not "the current month", which would
//     keep disclosing new spending forever.
//   * Totals and a category breakdown. Merchant-level rows only if the owner
//     explicitly chose 'full' when creating the link.
//   * Nothing identifying. No email, no user id, no name, no goals, no budgets, no
//     other month, no way to get a session. The response below is an allowlist, not
//     a filtered copy of an internal object — a filter is one careless spread away
//     from leaking the thing it was filtering out.
//
// Mounted WITHOUT verifyJWT. That is the point, and it is why nothing else lives in
// this file: a route added here by habit would be public by accident.

const express = require('express');
const share = require('../services/shareService');
const { parseMonth } = require('../services/exportService');
const { buildMonthReport } = require('../services/monthReportService');

const router = express.Router();

router.get('/report/:token', async (req, res) => {
  try {
    const link = await share.resolveToken(req.params.token);

    // One answer for unknown, revoked and expired alike. Distinguishing them would
    // confirm to a visitor that a particular URL was once real, which is information
    // the owner revoked the link to stop giving out.
    if (!link) {
      return res.status(404).json({ error: 'This link is no longer available.' });
    }

    const window = parseMonth(link.month);
    if (!window) {
      return res.status(404).json({ error: 'This link is no longer available.' });
    }

    const report = await buildMonthReport(link.userId, window, { detail: link.detail });

    // Search engines must not index a URL whose only protection is being unguessable.
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    // Shared links are passed around; a cached copy on a proxy outlives a revocation.
    res.setHeader('Cache-Control', 'no-store');

    share.recordViewInBackground(link.id);

    res.json({
      month: report.month,
      detail: report.detail,
      spend: report.spend,
      credits: report.credits,
      transactionCount: report.transactionCount,
      duplicatesExcluded: report.duplicatesExcluded,
      byCategory: report.byCategory,
      transactions: report.transactions,
      expiresAt: link.expiresAt,
      // Said on the page a visitor sees, so they know this is a window and not an
      // account, and that it can be closed.
      readOnly: true,
    });
  } catch (error) {
    console.error('Public report failed:', error);
    res.status(500).json({ error: 'Could not load that report' });
  }
});

module.exports = router;
