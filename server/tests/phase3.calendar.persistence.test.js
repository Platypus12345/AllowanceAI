// Phase 3 — the dashboard calendar heatmap against live Postgres.
//
// Every way of getting a per-day aggregate wrong is silent: you get a plausible grid,
// not an error. So each test here carries its negative control — the row that must NOT
// appear, or the figure that must NOT change.
//
// The test that matters most is the first one: the days must sum to the month total the
// summary endpoint reports. Those two numbers come from different code paths (JS
// bucketing vs a Prisma aggregate) over different date arithmetic, and if they ever
// disagree the user sees a heatmap that contradicts the hero figure two blocks above it.

const { spawnSync } = require('node:child_process');
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_phase_3';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://allowance:allowance_dev_secret@127.0.0.1:5433/allowanceai';
process.env.DIRECT_URL = process.env.DIRECT_URL || process.env.DATABASE_URL;

const authRoutes = require('../routes/auth');
const budgetRoutes = require('../routes/budgets');
const transactionRoutes = require('../routes/transactions');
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

describe('Phase 3 — dashboard calendar against live Postgres', () => {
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
          email: `cal-${label}-${stamp}@example.com`,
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

  /** A UTC date inside the current month, so tests do not break on the 1st. */
  function dayInThisMonth(dayOfMonth, hour = 9) {
    const now = new Date();
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), dayOfMonth, hour)
    ).toISOString();
  }

  function thisMonthQuery() {
    const now = new Date();
    return `month=${now.getUTCMonth() + 1}&year=${now.getUTCFullYear()}`;
  }

  function dayKey(dayOfMonth) {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), dayOfMonth))
      .toISOString()
      .slice(0, 10);
  }

  const find = (body, day) => body.days.find((d) => d.date === dayKey(day));

  before(async () => {
    verifyClient = new PrismaClient();
    try {
      await verifyClient.$queryRawUnsafe('SELECT 1 FROM users LIMIT 1');
    } catch {
      const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env },
        encoding: 'utf8',
        shell: true,
      });
      if (migrate.status !== 0) {
        throw new Error(
          'prisma migrate deploy failed (is docker-compose postgres up on 5433?).\n' +
            `stdout:\n${migrate.stdout}\nstderr:\n${migrate.stderr}`
        );
      }
    }

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/budgets', budgetRoutes);
    app.use('/api/transactions', transactionRoutes);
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

  test('days sum to the month total the summary reports, and land on the right dates', async () => {
    const user = await makeUser('sum');

    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 300, merchant: 'Canteen', direction: 'debit', occurredAt: dayInThisMonth(2) }),
    });
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 120, merchant: 'Metro', direction: 'debit', occurredAt: dayInThisMonth(2, 18) }),
    });
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 500, merchant: 'Bookshop', direction: 'debit', occurredAt: dayInThisMonth(5) }),
    });

    const cal = await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`);
    assert.equal(cal.status, 200, cal.text);

    // Two spends on the 2nd are one cell, not two.
    assert.equal(find(cal.body, 2).spent, 420);
    assert.equal(find(cal.body, 2).transactions, 2);
    assert.equal(find(cal.body, 5).spent, 500);

    // The negative control: a day nobody spent on must be a real zero, not absent.
    assert.equal(find(cal.body, 3).spent, 0);
    assert.equal(find(cal.body, 3).level, 'none');

    // The grid has no holes — the client lays out a month, not a sparse list.
    assert.equal(cal.body.days.length, cal.body.month.daysInMonth);

    // And the whole point: the two independent code paths agree.
    const summary = await user.api('/api/dashboard/summary?fresh=1');
    const dayTotal = cal.body.days.reduce((acc, d) => acc + d.spent, 0);
    assert.equal(dayTotal, 920);
    assert.equal(cal.body.totals.spent, summary.body.spend.month);
  });

  test('credits are reported as received, never as spend', async () => {
    const user = await makeUser('credit');

    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 200, merchant: 'Chai', direction: 'debit', occurredAt: dayInThisMonth(7) }),
    });
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 5000, merchant: 'Allowance', direction: 'credit', occurredAt: dayInThisMonth(7, 10) }),
    });

    const day = find((await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`)).body, 7);
    assert.equal(day.spent, 200, 'the 5000 credit is not spend');
    assert.equal(day.received, 5000, 'but it is still reported');
    assert.equal(day.transactions, 1, 'and it is not counted as a spend transaction');
  });

  test('duplicate-flagged rows do not count — Phase 2 detection is not undone', async () => {
    const user = await makeUser('dupe');

    const first = await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 349, merchant: 'Swiggy', direction: 'debit', occurredAt: dayInThisMonth(9) }),
    });
    assert.equal(first.status, 201, first.text);

    const dupe = await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 349, merchant: 'Swiggy', direction: 'debit', occurredAt: dayInThisMonth(9, 11) }),
    });
    assert.ok(dupe.body.duplicateOf, 'the repeat really was flagged (else this proves nothing)');

    const day = find((await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`)).body, 9);
    assert.equal(day.spent, 349, 'counted once, not twice');
    assert.equal(day.transactions, 1);
  });

  test('with an allowance, levels judge the daily pace', async () => {
    const user = await makeUser('pace');

    // 3100/31-ish: whatever the month length, the daily pace is allowance/daysInMonth.
    const allowance = 3000;
    await user.api('/api/auth/me/allowance', {
      method: 'PUT',
      body: JSON.stringify({ allowance }),
    });

    const cal0 = await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`);
    const pace = cal0.body.baseline.dailyPace;
    assert.ok(pace > 0, 'an allowance gives a real pace');
    assert.equal(cal0.body.baseline.basis, 'allowance');
    assert.equal(cal0.body.baseline.descriptive, false, 'this is a judgement, not a description');

    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: Math.round(pace * 0.5), merchant: 'Under', direction: 'debit', occurredAt: dayInThisMonth(11) }),
    });
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: Math.round(pace * 1.5), merchant: 'Over', direction: 'debit', occurredAt: dayInThisMonth(12) }),
    });
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: Math.round(pace * 3), merchant: 'Far over', direction: 'debit', occurredAt: dayInThisMonth(13) }),
    });

    const body = (await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`)).body;
    assert.equal(find(body, 11).level, 'within');
    assert.equal(find(body, 12).level, 'over');
    assert.equal(find(body, 13).level, 'far');
    assert.equal(body.totals.busiestDay, dayKey(13));
  });

  test('a monthly budget is an acceptable basis when there is no allowance', async () => {
    const user = await makeUser('budgetbasis');

    const made = await user.api('/api/budgets', {
      method: 'POST',
      body: JSON.stringify({ amount: 6200, period: 'monthly' }),
    });
    assert.equal(made.status, 201, made.text);

    const body = (await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`)).body;
    assert.equal(body.baseline.basis, 'monthly-budgets');
    assert.equal(body.baseline.monthMoney, 6200);
    assert.ok(body.baseline.dailyPace > 0);
  });

  test('with no allowance and no budget, levels describe magnitude instead of inventing a pace', async () => {
    const user = await makeUser('nobasis');

    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 100, merchant: 'Small', direction: 'debit', occurredAt: dayInThisMonth(15) }),
    });
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 900, merchant: 'Big', direction: 'debit', occurredAt: dayInThisMonth(16) }),
    });

    const body = (await user.api(`/api/dashboard/calendar?${thisMonthQuery()}`)).body;
    assert.equal(body.baseline.basis, null);
    assert.equal(body.baseline.descriptive, true);
    assert.equal(body.baseline.dailyPace, 0, 'no pace was invented');

    // Graded against the busiest day (900): 100 is under a third, 900 is the top.
    assert.equal(find(body, 15).level, 'within');
    assert.equal(find(body, 16).level, 'far');
  });

  test('a bad month or year is rejected rather than silently defaulted', async () => {
    const user = await makeUser('validate');

    for (const q of ['month=13&year=2026', 'month=0&year=2026', 'month=6&year=12', 'month=abc&year=2026']) {
      const res = await user.api(`/api/dashboard/calendar?${q}`);
      assert.equal(res.status, 400, `${q} should be rejected, got ${res.status}`);
    }

    // The negative control for the above: with no params at all it defaults to now.
    const res = await user.api('/api/dashboard/calendar');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.month.month, new Date().getUTCMonth() + 1);
    assert.equal(res.body.month.isCurrentMonth, true);
  });

  test("one user's spend never appears in another's calendar", async () => {
    const mine = await makeUser('mine');
    const theirs = await makeUser('theirs');

    await mine.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 777, merchant: 'Private', direction: 'debit', occurredAt: dayInThisMonth(19) }),
    });

    const theirCal = (await theirs.api(`/api/dashboard/calendar?${thisMonthQuery()}`)).body;
    assert.equal(theirCal.totals.spent, 0);
    assert.equal(find(theirCal, 19).spent, 0);
  });

  test('a month with no data is a full, empty grid rather than an error', async () => {
    const user = await makeUser('empty');

    const res = await user.api('/api/dashboard/calendar?month=2&year=2024');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.month.daysInMonth, 29, 'February 2024 was a leap month');
    assert.equal(res.body.days.length, 29);
    assert.equal(res.body.totals.spent, 0);
    assert.equal(res.body.totals.busiestDay, null);
    assert.equal(res.body.month.isCurrentMonth, false);
    assert.equal(res.body.month.today, null);
    assert.ok(res.body.days.every((d) => d.level === 'none'));
  });
});
