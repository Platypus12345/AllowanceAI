const express = require('express');
const verifyJWT = require('../middleware/verifyJWT');
const { buildSummary, cacheKey } = require('../services/dashboardService');
const { buildCalendar, resolveMonthYear } = require('../services/calendarService');
const { cacheGet, cacheSet } = require('../config/redis');

const router = express.Router();
router.use(verifyJWT);

const TTL_SECONDS = 60;

// One read that paints the whole v2 dashboard: month spend, per-budget progress,
// goal progress and the latest transactions.
//
// Redis caches it for 60s, but the cache is strictly an optimisation — see
// config/redis.js. If Redis is absent (it is not provisioned on Render) or down,
// `cacheGet` returns null, we compute from PostgreSQL, and the response is identical
// apart from the `cached` flag. The endpoint must never fail because a cache is missing.
router.get('/summary', async (req, res) => {
  const key = cacheKey(req.userId);
  const wantsFresh = req.query.fresh === '1' || req.query.fresh === 'true';

  try {
    if (!wantsFresh) {
      const hit = await cacheGet(key);
      if (hit) {
        return res.json({ ...hit, cached: true });
      }
    }

    const summary = await buildSummary(req.userId);
    await cacheSet(key, summary, TTL_SECONDS);
    res.json({ ...summary, cached: false });
  } catch (error) {
    console.error('Dashboard summary failed:', error);
    res.status(500).json({ error: 'Failed to build dashboard summary' });
  }
});

// Per-day spend for one month — the heatmap grid.
//
// Deliberately NOT cached. The summary above can afford 60s of staleness because its
// figures move slowly, but the calendar is the block a user looks at immediately after
// recording a spend: a cached grid that does not show the spend they just entered reads
// as a lost transaction. One indexed query per view is the cheaper mistake.
router.get('/calendar', async (req, res) => {
  const when = resolveMonthYear(req.query);
  if (!when) {
    return res.status(400).json({ error: 'month must be 1-12 and year must be a 4-digit year' });
  }

  try {
    res.json(await buildCalendar(req.userId, when));
  } catch (error) {
    console.error('Dashboard calendar failed:', error);
    res.status(500).json({ error: 'Failed to build calendar' });
  }
});

module.exports = router;
