// The weekly digest.
//
// The failure mode this guards against is not a crash — it is a digest that is
// technically correct and useless, or actively misleading. Each test is one of those.

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_phase_6';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://allowance:allowance_dev_secret@127.0.0.1:5433/allowanceai';
process.env.DIRECT_URL = process.env.DIRECT_URL || process.env.DATABASE_URL;

const authRoutes = require('../routes/auth');
const transactionRoutes = require('../routes/transactions');
const digestRoutes = require('../routes/digest');
const { buildDigest, digestToText, compare } = require('../services/digestService');
const { deliverDigest, activeUsers } = require('../services/digestDelivery');
const { cacheQuit } = require('../config/redis');

const stamp = `${Date.now()}-${process.pid}`;
const DAY_MS = 24 * 60 * 60 * 1000;

async function readJson(res) {
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, text };
}

describe('Phase 6 — weekly digest', () => {
  let server;
  let baseUrl;
  let db;
  const userIds = [];

  async function makeUser(label) {
    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `digest-${label}-${stamp}@example.com`,
          password: 'correcthorse8',
        }),
      })
    );
    assert.equal(res.status, 201, res.text);
    userIds.push(res.body.user.id);
    const token = res.body.token;
    return {
      id: res.body.user.id,
      email: res.body.user.email,
      api: (p, init = {}) =>
        fetch(`${baseUrl}${p}`, {
          ...init,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...(init.headers || {}),
          },
        }).then(readJson),
    };
  }

  /** Write a transaction straight to the DB so its date can be in the past. */
  async function spend(userId, amount, daysAgo, merchant = 'SHOP') {
    return db.transaction.create({
      data: {
        userId,
        amount,
        merchant,
        source: 'manual',
        occurredAt: new Date(Date.now() - daysAgo * DAY_MS),
      },
    });
  }

  before(async () => {
    db = new PrismaClient();
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/transactions', transactionRoutes);
    app.use('/api/digest', digestRoutes);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    try {
      for (const id of userIds) await db.user.delete({ where: { id } }).catch(() => {});
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      if (db) await db.$disconnect();
      await cacheQuit();
    }
  });

  test('the week is the last 7 days, and the week before is the 7 before that', async () => {
    const user = await makeUser('window');
    await spend(user.id, 300, 1);
    await spend(user.id, 200, 6);
    await spend(user.id, 1000, 9); // last week
    await spend(user.id, 9999, 20); // outside both windows entirely

    const d = await buildDigest(user.id);
    assert.equal(d.spend, 500, 'this week');
    assert.equal(d.previousSpend, 1000, 'last week');
    assert.equal(d.change.amount, -500);
    assert.equal(d.change.direction, 'down');
  });

  test('a credit is not spending', async () => {
    const user = await makeUser('credit');
    await spend(user.id, 400, 2);
    await spend(user.id, -5000, 3, 'STIPEND');

    const d = await buildDigest(user.id);
    assert.equal(d.spend, 400, 'an allowance arriving is not a week of spending');
  });

  test('a duplicate-flagged row is not counted', async () => {
    const user = await makeUser('dupe');
    const row = await spend(user.id, 600, 2);
    await db.transaction.create({
      data: {
        userId: user.id,
        amount: 600,
        merchant: row.merchant,
        source: 'sms',
        isDuplicateFlag: true,
        occurredAt: row.occurredAt,
      },
    });
    const d = await buildDigest(user.id);
    assert.equal(d.spend, 600, 'not 1200');
  });

  test('a percentage is withheld when last week was zero', async () => {
    // Spending 20 one week and 200 the next is "up 900%", which reads as a
    // catastrophe and is a tenth of a normal week. Off a zero base it is worse:
    // undefined, or Infinity, printed as fact.
    const user = await makeUser('nobase');
    await spend(user.id, 250, 2);
    const d = await buildDigest(user.id);
    assert.equal(d.previousSpend, 0);
    assert.equal(d.change.comparable, false, 'the client must be told not to show a percentage');
    assert.equal(d.change.percent, null);
    assert.match(digestToText(d), /no spending the week before/i);
  });

  test('compare never divides by zero', () => {
    const c = compare(500, 0);
    assert.equal(c.percent, null);
    assert.equal(c.comparable, false);
    assert.equal(c.amount, 500);
    assert.equal(c.direction, 'up');
  });

  test('a budget is measured against the month, not sliced into a week', async () => {
    // A monthly cap of 2,000 reported as "500 for this week" would be a limit the
    // user never agreed to, invented by the digest.
    const user = await makeUser('budget');
    const cat = await db.category.create({ data: { userId: user.id, name: `Food-${stamp}` } });
    await db.budget.create({ data: { userId: user.id, categoryId: cat.id, amount: 1000 } });
    await db.transaction.create({
      data: {
        userId: user.id,
        amount: 900,
        merchant: 'CANTEEN',
        categoryId: cat.id,
        source: 'manual',
        occurredAt: new Date(),
      },
    });

    const d = await buildDigest(user.id);
    const alert = d.budgetAlerts.find((b) => b.name === cat.name);
    assert.ok(alert, 'a budget at 90% is worth saying');
    assert.equal(alert.amount, 1000, 'the full monthly cap, not a weekly fraction');
    assert.equal(alert.percentUsed, 90);
  });

  test('a budget that is fine is not mentioned', async () => {
    const user = await makeUser('quiet');
    const cat = await db.category.create({ data: { userId: user.id, name: `Travel-${stamp}` } });
    await db.budget.create({ data: { userId: user.id, categoryId: cat.id, amount: 1000 } });
    await db.transaction.create({
      data: {
        userId: user.id,
        amount: 100,
        merchant: 'BUS',
        categoryId: cat.id,
        source: 'manual',
        occurredAt: new Date(),
      },
    });
    const d = await buildDigest(user.id);
    assert.deepEqual(d.budgetAlerts, [], 'a budget at 10% is not news and dilutes the ones that are');
  });

  test('an empty week is not worth sending, and no notification is written', async () => {
    // "You spent ₹0" every Monday is how a useful nudge becomes something people
    // mute — and a muted channel cannot deliver the week that actually matters.
    const user = await makeUser('empty');
    const d = await buildDigest(user.id);
    assert.equal(d.worthSending, false);

    const result = await deliverDigest(user);
    assert.equal(result.skipped, 'nothing to report');
    const count = await db.notification.count({
      where: { userId: user.id, type: 'weekly_digest' },
    });
    assert.equal(count, 0);
  });

  test('a real week writes a notification carrying the whole digest', async () => {
    const user = await makeUser('deliver');
    await spend(user.id, 750, 2, 'ZORVEX PANTRY');

    const result = await deliverDigest(user);
    assert.equal(result.notified, true);
    // No SMTP configured in the test environment, and that must not be a failure.
    assert.equal(result.emailed, false);

    const row = await db.notification.findFirst({
      where: { userId: user.id, type: 'weekly_digest' },
    });
    assert.ok(row, 'written');
    assert.match(row.payload.text, /750/);
    // The whole digest, not just the sentence: re-deriving it on read would show
    // figures from a different week than the notification is dated.
    assert.equal(row.payload.digest.spend, 750);
    assert.equal(row.payload.digest.biggestSpend.merchant, 'ZORVEX PANTRY');
  });

  test('one user with broken data does not stop the others', async () => {
    // deliverDigest returns its error rather than throwing, so the cron keeps going.
    const result = await deliverDigest({ id: 'not-a-uuid', email: 'x@example.com' });
    assert.ok(result.error, 'reported');
    assert.equal(result.notified, undefined, 'and nothing was claimed to have been sent');
  });

  test('a dormant account is not in the send list', async () => {
    // Mailing a dormant account a weekly report of nothing gets a sender domain
    // marked as spam, and it is also just rude.
    const dormant = await makeUser('dormant');
    await spend(dormant.id, 500, 60);

    const active = await activeUsers();
    assert.ok(
      !active.some((u) => u.id === dormant.id),
      'nothing in 30 days means nothing to say'
    );

    const current = await makeUser('current');
    await spend(current.id, 500, 3);
    const active2 = await activeUsers();
    assert.ok(active2.some((u) => u.id === current.id), 'but a recent account is included');
  });

  test('GET /api/digest says whether email is actually configured', async () => {
    // So the client can be honest about what "weekly digest" means on this
    // deployment, rather than promising an email that will never arrive.
    const user = await makeUser('route');
    await spend(user.id, 120, 1);
    const res = await user.api('/api/digest');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.spend, 120);
    assert.equal(typeof res.body.emailConfigured, 'boolean');
  });

  test('the digest is private to its owner', async () => {
    const owner = await makeUser('owner3');
    await spend(owner.id, 4242, 1, 'SECRET SHOP');
    const stranger = await makeUser('stranger3');
    const res = await stranger.api('/api/digest');
    assert.equal(res.body.spend, 0);
    assert.ok(!res.text.includes('SECRET SHOP'));
  });
});
