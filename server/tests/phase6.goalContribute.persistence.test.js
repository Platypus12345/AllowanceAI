// POST /api/goals/:id/contribute — putting money into a goal.
//
// Three things here are easy to get wrong and all three fail silently, producing a
// plausible balance rather than an error:
//
//  1. Read-modify-write. Doing the addition in Node means two contributions that
//     overlap end up with one of them lost. The write is a single UPDATE so the
//     database does the arithmetic; this test fires concurrent requests, which is the
//     only way that bug shows up.
//  2. A withdrawal larger than the balance. Without GREATEST(0, ...) a goal can owe
//     money, and "-₹300 / ₹10,000" is not a state the UI or the percentage can read.
//  3. Contributing must NOT create a transaction. Money set aside is not money spent;
//     recording it as a spend would inflate the month total and eat budget headroom.
//     Nothing about the goal balance tells you this went wrong — you have to look at
//     the dashboard's spend figure, which is what the last test does.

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
const goalRoutes = require('../routes/goals');
const dashboardRoutes = require('../routes/dashboard');
const { cacheQuit } = require('../config/redis');

const stamp = `${Date.now()}-${process.pid}`;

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

describe('Phase 6 — goal contributions', () => {
  let server;
  let baseUrl;
  let verifyClient;
  const userIds = [];

  async function makeUser(label) {
    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `goal-${label}-${stamp}@example.com`,
          password: 'correcthorse8',
        }),
      })
    );
    assert.equal(res.status, 201, res.text);
    userIds.push(res.body.user.id);
    const token = res.body.token;
    return {
      id: res.body.user.id,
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

  async function makeGoal(user, body) {
    const res = await user.api('/api/goals', { method: 'POST', body: JSON.stringify(body) });
    assert.equal(res.status, 201, res.text);
    return res.body;
  }

  before(async () => {
    verifyClient = new PrismaClient();
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/goals', goalRoutes);
    app.use('/api/dashboard', dashboardRoutes);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    try {
      for (const id of userIds) {
        await verifyClient.user.delete({ where: { id } }).catch(() => {});
      }
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      if (verifyClient) await verifyClient.$disconnect();
      await cacheQuit();
    }
  });

  test('a contribution adds to the balance instead of replacing it', async () => {
    const user = await makeUser('add');
    const goal = await makeGoal(user, { title: 'Headphones', targetAmount: 6000, currentAmount: 500 });

    const res = await user.api(`/api/goals/${goal.id}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amount: 250 }),
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(Number(res.body.currentAmount), 750, 'PUT-style set would have given 250');
    assert.equal(Number(res.body.applied), 250);
    assert.equal(res.body.clamped, false);
  });

  test('concurrent contributions all land — none is lost to read-modify-write', async () => {
    // The bug this guards: fetch current (1000), add 100 in Node, write 1100 — five
    // times at once and every one of them reads 1000 and writes 1100, so four of the
    // five contributions vanish. Doing the addition in the UPDATE makes that
    // impossible. Expect 1500, not 1100.
    const user = await makeUser('race');
    const goal = await makeGoal(user, { title: 'Laptop', targetAmount: 50000, currentAmount: 1000 });

    await Promise.all(
      Array.from({ length: 5 }, () =>
        user.api(`/api/goals/${goal.id}/contribute`, {
          method: 'POST',
          body: JSON.stringify({ amount: 100 }),
        })
      )
    );

    const after = await verifyClient.goal.findUnique({ where: { id: goal.id } });
    assert.equal(Number(after.currentAmount), 1500, 'all five contributions must survive');
  });

  test('taking out more than the goal holds empties it rather than going negative', async () => {
    const user = await makeUser('clamp');
    const goal = await makeGoal(user, { title: 'Bike', targetAmount: 20000, currentAmount: 200 });

    const res = await user.api(`/api/goals/${goal.id}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amount: -500 }),
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(Number(res.body.currentAmount), 0, 'a goal must never owe money');
    assert.equal(Number(res.body.applied), -200, 'applied reports what actually moved');
    assert.equal(res.body.clamped, true, 'and the caller is told the request was trimmed');
  });

  test('saving past the target is allowed and reported honestly', async () => {
    // Deliberately NOT clamped at the top. Over-saving happens, and silently
    // discarding the excess would lose the user's money in the only place it is recorded.
    const user = await makeUser('over');
    const goal = await makeGoal(user, { title: 'Phone', targetAmount: 1000, currentAmount: 900 });

    const res = await user.api(`/api/goals/${goal.id}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amount: 300 }),
    });
    assert.equal(Number(res.body.currentAmount), 1200);
    assert.equal(res.body.clamped, false);
  });

  test('a contribution is not a spend: it never touches the month total', async () => {
    const user = await makeUser('notspend');
    const goal = await makeGoal(user, { title: 'Trip', targetAmount: 9000, currentAmount: 0 });

    const before = await user.api('/api/dashboard/summary?fresh=1');
    assert.equal(before.status, 200, before.text);

    await user.api(`/api/goals/${goal.id}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amount: 2500 }),
    });

    const after = await user.api('/api/dashboard/summary?fresh=1');
    assert.equal(
      after.body.spend.month,
      before.body.spend.month,
      'setting money aside is not spending it'
    );
    assert.equal(
      after.body.spend.transactionCount,
      before.body.spend.transactionCount,
      'and it must not have written a transaction row'
    );
    const goalRow = after.body.goals.find((g) => g.id === goal.id);
    assert.equal(goalRow.currentAmount, 2500, 'but the dashboard does see the new balance');
  });

  test('zero and non-numeric amounts are rejected, not treated as a no-op', async () => {
    const user = await makeUser('bad');
    const goal = await makeGoal(user, { title: 'Books', targetAmount: 2000, currentAmount: 0 });

    for (const amount of [0, 'abc', null]) {
      const res = await user.api(`/api/goals/${goal.id}/contribute`, {
        method: 'POST',
        body: JSON.stringify({ amount }),
      });
      assert.equal(res.status, 400, `amount ${JSON.stringify(amount)} must be a 400: ${res.text}`);
    }
  });

  test("another user's goal is a 404, not someone else's money to move", async () => {
    const owner = await makeUser('owner');
    const stranger = await makeUser('stranger');
    const goal = await makeGoal(owner, { title: 'Private', targetAmount: 5000, currentAmount: 100 });

    const res = await stranger.api(`/api/goals/${goal.id}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amount: 999 }),
    });
    assert.equal(res.status, 404, res.text);

    const after = await verifyClient.goal.findUnique({ where: { id: goal.id } });
    assert.equal(Number(after.currentAmount), 100, 'untouched');
  });
});
