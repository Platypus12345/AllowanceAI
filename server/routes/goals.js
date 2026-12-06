const express = require('express');
const router = express.Router();
const prisma = require('../config/prisma');
const verifyJWT = require('../middleware/verifyJWT');
const { invalidateSummary } = require('../services/dashboardService');

router.use(verifyJWT);

// List all user goals
router.get('/', async (req, res) => {
  try {
    const goals = await prisma.goal.findMany({
      where: { userId: req.userId },
      orderBy: { targetDate: 'asc' },
    });
    res.json(goals);
  } catch (error) {
    console.error('Failed to fetch goals:', error);
    res.status(500).json({ error: 'Failed to fetch goals' });
  }
});

// Create a goal
router.post('/', async (req, res) => {
  try {
    const { title, targetAmount, currentAmount, targetDate } = req.body;
    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Goal title is required' });
    }
    if (targetAmount == null || isNaN(Number(targetAmount)) || Number(targetAmount) <= 0) {
      return res.status(400).json({ error: 'Valid positive target amount is required' });
    }

    const goal = await prisma.goal.create({
      data: {
        userId: req.userId,
        title: title.trim(),
        targetAmount: Number(targetAmount),
        currentAmount: currentAmount != null ? Number(currentAmount) : 0,
        targetDate: targetDate ? new Date(targetDate) : null,
      },
    });
    await invalidateSummary(req.userId);
    res.status(201).json(goal);
  } catch (error) {
    console.error('Failed to create goal:', error);
    res.status(500).json({ error: 'Failed to create goal' });
  }
});

// Update a goal
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { title, targetAmount, currentAmount, targetDate } = req.body;

    const existing = await prisma.goal.findFirst({
      where: { id, userId: req.userId },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Goal not found' });
    }

    const data = {};
    if (title !== undefined) data.title = title.trim();
    if (targetAmount !== undefined) data.targetAmount = Number(targetAmount);
    if (currentAmount !== undefined) data.currentAmount = Number(currentAmount);
    if (targetDate !== undefined) data.targetDate = targetDate ? new Date(targetDate) : null;

    const updated = await prisma.goal.update({
      where: { id },
      data,
    });
    await invalidateSummary(req.userId);
    res.json(updated);
  } catch (error) {
    console.error('Failed to update goal:', error);
    res.status(500).json({ error: 'Failed to update goal' });
  }
});

// Put money into a goal (or take it back out with a negative amount).
//
// Why this exists as its own verb rather than PUT { currentAmount }:
//
//  * PUT sets an absolute. "I saved another 500" then requires the client to read the
//    current figure, add to it and write the sum back — a read-modify-write that loses
//    one of two contributions made from two devices, which is exactly the situation a
//    phone and a browser open on the same account produce.
//  * The thing the user is doing has a name. "Add 500" is one number to type; "change
//    the total from 1,700 to 2,200" is arithmetic the app should be doing.
//
// The write is a single statement so the addition happens in the database, not in Node.
// GREATEST(0, ...) clamps: a withdrawal larger than the balance empties the goal rather
// than making it owe money. There is no clamp at the top — saving past the target is a
// real thing that happens, and reporting 120% of a target is honest where silently
// discarding the extra is not.
//
// NOTE: this does NOT create a transaction. Money set aside for a goal is not a spend,
// and recording it as one would inflate "spent this month" and eat budget headroom that
// the user has not actually used. The goal balance is bookkeeping about intent; the
// transaction table is a record of what the bank did. Keeping them separate is why the
// two figures can both be trusted.
router.post('/:id/contribute', async (req, res) => {
  try {
    const { id } = req.params;
    const { amount } = req.body || {};

    const delta = Number(amount);
    if (amount == null || amount === '' || !Number.isFinite(delta)) {
      return res.status(400).json({ error: 'A numeric amount is required' });
    }
    if (delta === 0) {
      return res.status(400).json({ error: 'Amount must not be zero' });
    }

    const existing = await prisma.goal.findFirst({ where: { id, userId: req.userId } });
    if (!existing) {
      return res.status(404).json({ error: 'Goal not found' });
    }

    const rows = await prisma.$queryRaw`
      UPDATE goals
         SET current_amount = GREATEST(0, current_amount + ${delta}::numeric)
       WHERE id = ${id}::uuid AND user_id = ${req.userId}::uuid
      RETURNING id, title, target_amount AS "targetAmount",
                current_amount AS "currentAmount", target_date AS "targetDate"
    `;
    const updated = rows[0];
    if (!updated) {
      return res.status(404).json({ error: 'Goal not found' });
    }

    const before = Number(existing.currentAmount);
    const after = Number(updated.currentAmount);

    // Recorded so the goal's balance has a history. AuditLog already exists for exactly
    // this and needs no migration; `applied` is the movement that actually happened,
    // which differs from `requested` whenever the clamp bit.
    await prisma.auditLog.create({
      data: {
        userId: req.userId,
        action: 'goal.contribute',
        metadata: { goalId: id, requested: delta, applied: after - before, balance: after },
      },
    }).catch(() => {});

    await invalidateSummary(req.userId);

    res.json({
      ...updated,
      targetAmount: Number(updated.targetAmount),
      currentAmount: after,
      applied: after - before,
      // Stated rather than implied: a client that asked to withdraw 500 from a 200
      // balance should be able to say so instead of silently showing 0.
      clamped: after - before !== delta,
    });
  } catch (error) {
    console.error('Failed to contribute to goal:', error);
    res.status(500).json({ error: 'Failed to update that goal' });
  }
});

// Delete a goal
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.goal.findFirst({
      where: { id, userId: req.userId },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Goal not found' });
    }

    await prisma.goal.delete({ where: { id } });
    await invalidateSummary(req.userId);
    res.json({ message: 'Goal deleted successfully' });
  } catch (error) {
    console.error('Failed to delete goal:', error);
    res.status(500).json({ error: 'Failed to delete goal' });
  }
});

module.exports = router;
