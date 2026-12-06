// Owner-side management of public report links.
//
// Everything here is behind verifyJWT. The link a visitor follows is served by
// routes/publicReport.js, which is the only unauthenticated route in the app.

const express = require('express');
const verifyJWT = require('../middleware/verifyJWT');
const share = require('../services/shareService');
const { parseMonth } = require('../services/exportService');

const router = express.Router();
router.use(verifyJWT);

router.get('/', async (req, res) => {
  try {
    res.json(await share.listShareLinks(req.userId));
  } catch (error) {
    console.error('List share links failed:', error);
    res.status(500).json({ error: 'Could not list your share links' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { month, detail, ttlDays } = req.body || {};

    if (!parseMonth(month)) {
      return res.status(400).json({ error: 'month must be YYYY-MM' });
    }

    // A link is pinned to one named month, and 'all' is deliberately not accepted.
    // A link that always showed "everything" would keep disclosing new spending
    // forever, long after the conversation it was shared for had ended.
    let ttl = share.DEFAULT_TTL_DAYS;
    if (ttlDays !== undefined) {
      const n = Number(ttlDays);
      if (!Number.isFinite(n) || n <= 0 || n > 365) {
        return res.status(400).json({ error: 'ttlDays must be between 1 and 365' });
      }
      ttl = n;
    }

    const { link, token } = await share.createShareLink({
      userId: req.userId,
      month,
      detail: detail || 'summary',
      ttlDays: ttl,
    });

    // `token` appears in this response and in no other, ever. There is no endpoint
    // that returns an existing link's token, because the server does not have it.
    res.status(201).json({ ...link, token });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Create share link failed:', error);
    res.status(500).json({ error: 'Could not create that share link' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    res.json(await share.revokeShareLink({ userId: req.userId, id: req.params.id }));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Revoke share link failed:', error);
    res.status(500).json({ error: 'Could not revoke that link' });
  }
});

module.exports = router;
