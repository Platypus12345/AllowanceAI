const express = require('express');
const verifyJWT = require('../middleware/verifyJWT');
const prisma = require('../config/prisma');
const { buildDigest } = require('../services/digestService');
const { emailEnabled } = require('../services/digestDelivery');

const router = express.Router();
router.use(verifyJWT);

// This week's digest, computed live.
//
// Deliberately NOT reading the last stored notification: the preview has to show what
// is true now, and the Monday notification is a snapshot of a week that has since
// moved on. The client shows this; the notification exists for people who are not
// looking at the client, which is the entire point of the feature.
router.get('/', async (req, res) => {
  try {
    const digest = await buildDigest(req.userId);
    res.json({
      ...digest,
      // Stated so the client can be honest about what "weekly digest" means on this
      // deployment rather than promising an email that will never arrive.
      emailConfigured: emailEnabled(),
    });
  } catch (error) {
    console.error('Digest preview failed:', error);
    res.status(500).json({ error: 'Could not build your weekly summary' });
  }
});

// Past digests, as they were sent.
router.get('/history', async (req, res) => {
  try {
    const rows = await prisma.notification.findMany({
      where: { userId: req.userId, type: 'weekly_digest' },
      orderBy: { createdAt: 'desc' },
      take: 8,
    });
    res.json(
      rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        read: r.read,
        text: r.payload && r.payload.text ? r.payload.text : null,
        digest: r.payload ? r.payload.digest : null,
      }))
    );
  } catch (error) {
    console.error('Digest history failed:', error);
    res.status(500).json({ error: 'Could not load your past summaries' });
  }
});

module.exports = router;
