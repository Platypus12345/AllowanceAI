// Public share links — the security properties, against live Postgres.
//
// This is the only unauthenticated data route in the app, so the tests are written as
// the attacks and mistakes rather than as the happy path. Every one of these failures
// is silent: the feature keeps working and simply discloses more than it should.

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
const shareRoutes = require('../routes/share');
const publicRoutes = require('../routes/publicReport');
const { hashToken } = require('../services/shareService');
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
  return { status: res.status, body, text, headers: res.headers };
}

describe('Phase 6 — public share links', () => {
  let server;
  let baseUrl;
  let verifyClient;
  const userIds = [];

  function thisMonthLabel() {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  async function makeUser(label) {
    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `share-${label}-${stamp}@example.com`,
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

  const pub = (p) => fetch(`${baseUrl}${p}`).then(readJson);

  before(async () => {
    verifyClient = new PrismaClient();
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/transactions', transactionRoutes);
    app.use('/api/share', shareRoutes);
    app.use('/api/public', publicRoutes);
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

  async function userWithSpend(label) {
    const user = await makeUser(label);
    await user.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ amount: 1200, merchant: 'ZORVEX PANTRY', direction: 'debit' }),
    });
    return user;
  }

  test('the token is returned once at creation and never stored in plaintext', async () => {
    const user = await userWithSpend('once');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel(), detail: 'summary' }),
    });
    assert.equal(made.status, 201, made.text);
    const token = made.body.token;
    assert.ok(token && token.length > 30, 'a long random token');

    const row = await verifyClient.shareLink.findUnique({ where: { id: made.body.id } });
    assert.notEqual(row.tokenHash, token, 'the plaintext must not be what is stored');
    assert.equal(row.tokenHash, hashToken(token), 'it is stored as its SHA-256');

    // And there is no way to get it back. A dump of the table yields no working links.
    const listed = await user.api('/api/share');
    assert.equal(listed.status, 200);
    for (const link of listed.body) {
      assert.equal(link.token, undefined, 'listing links must never include a token');
      assert.equal(link.tokenHash, undefined, 'nor the hash');
    }
  });

  test('a visitor with the link gets the report and no login', async () => {
    const user = await userWithSpend('visit');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel(), detail: 'summary' }),
    });
    const res = await pub(`/api/public/report/${made.body.token}`);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.spend, 1200);
    assert.equal(res.body.readOnly, true);
  });

  test('the public report leaks nothing that identifies the account', async () => {
    // The response is an allowlist, not a filtered copy of an internal object — a
    // filter is one careless spread away from leaking what it was filtering out.
    const user = await userWithSpend('leak');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel(), detail: 'full' }),
    });
    const res = await pub(`/api/public/report/${made.body.token}`);
    const serialised = JSON.stringify(res.body);

    assert.ok(!serialised.includes('@example.com'), 'no email address');
    assert.ok(!serialised.includes(user.id), 'no user id');
    for (const forbidden of ['passwordHash', 'password_hash', 'userId', 'user_id', 'email', 'goals', 'budgets', 'tokenHash']) {
      assert.ok(!Object.prototype.hasOwnProperty.call(res.body, forbidden), `must not expose ${forbidden}`);
    }
  });

  test("'summary' detail withholds the transaction list entirely", async () => {
    // Null, not an empty array: a client must be able to tell "this report does not
    // include transactions" from "this month had none".
    const user = await userWithSpend('summary');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel(), detail: 'summary' }),
    });
    const res = await pub(`/api/public/report/${made.body.token}`);
    assert.equal(res.body.transactions, null, 'no merchant-level rows');
    assert.ok(!res.text.includes('ZORVEX'), 'and the merchant name does not appear anywhere');
    assert.equal(res.body.spend, 1200, 'but the totals are still there');
    assert.ok(res.body.byCategory, 'and so is the breakdown');
  });

  test("'full' detail is opt-in and does include merchants", async () => {
    const user = await userWithSpend('full');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel(), detail: 'full' }),
    });
    const res = await pub(`/api/public/report/${made.body.token}`);
    assert.equal(res.body.transactions.length, 1);
    assert.equal(res.body.transactions[0].merchant, 'ZORVEX PANTRY');
  });

  test('summary is the default when detail is not named', async () => {
    // The safe choice must not be the deliberate one.
    const user = await userWithSpend('default');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });
    const res = await pub(`/api/public/report/${made.body.token}`);
    assert.equal(res.body.detail, 'summary');
    assert.equal(res.body.transactions, null);
  });

  test('a revoked link stops working, and says nothing about having existed', async () => {
    const user = await userWithSpend('revoke');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });
    const token = made.body.token;
    assert.equal((await pub(`/api/public/report/${token}`)).status, 200);

    await user.api(`/api/share/${made.body.id}`, { method: 'DELETE' });

    const after = await pub(`/api/public/report/${token}`);
    assert.equal(after.status, 404);
    // Identical to an unknown token. Distinguishing them confirms the URL was real.
    const unknown = await pub('/api/public/report/thistokenneverexisted-aaaaaaaaaaaaaaa');
    assert.equal(unknown.status, after.status);
    assert.deepEqual(unknown.body, after.body);
  });

  test('an expired link stops working', async () => {
    const user = await userWithSpend('expired');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel(), ttlDays: 1 }),
    });
    assert.equal((await pub(`/api/public/report/${made.body.token}`)).status, 200);

    await verifyClient.shareLink.update({
      where: { id: made.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    assert.equal((await pub(`/api/public/report/${made.body.token}`)).status, 404);
  });

  test('re-sharing the same month kills the previous link', async () => {
    // "Share December again" after sending the first link to the wrong person must
    // produce a URL the wrong person does not have. Reusing the token would silently
    // keep their access.
    const user = await userWithSpend('reshare');
    const first = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });
    const second = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });

    assert.notEqual(first.body.token, second.body.token, 'a new secret, not the old one');
    assert.equal((await pub(`/api/public/report/${first.body.token}`)).status, 404);
    assert.equal((await pub(`/api/public/report/${second.body.token}`)).status, 200);
  });

  test('a link cannot be made for "all" or for an invalid month', async () => {
    // A link that always showed everything would keep disclosing new spending forever.
    const user = await userWithSpend('allmonth');
    for (const month of ['all', '2026-13', 'december', '', null]) {
      const res = await user.api('/api/share', {
        method: 'POST',
        body: JSON.stringify({ month }),
      });
      assert.equal(res.status, 400, `month ${JSON.stringify(month)} must be rejected: ${res.text}`);
    }
  });

  test("another user cannot revoke, or even see, someone else's link", async () => {
    const owner = await userWithSpend('owner2');
    const stranger = await makeUser('stranger2');
    const made = await owner.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });

    const revoke = await stranger.api(`/api/share/${made.body.id}`, { method: 'DELETE' });
    assert.equal(revoke.status, 404);

    const listed = await stranger.api('/api/share');
    assert.deepEqual(listed.body, [], 'and it is not in their list');

    assert.equal((await pub(`/api/public/report/${made.body.token}`)).status, 200, 'still live');
  });

  test('the public report is marked no-index and no-store', async () => {
    // The URL's only protection is being unguessable. A search engine that indexed it,
    // or a proxy that cached it, would outlive a revocation.
    const user = await userWithSpend('headers');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });
    const res = await pub(`/api/public/report/${made.body.token}`);
    assert.match(res.headers.get('x-robots-tag') || '', /noindex/);
    assert.match(res.headers.get('cache-control') || '', /no-store/);
  });

  test('the public route needs no Authorization header at all', async () => {
    // Asserted explicitly: this route is mounted without verifyJWT on purpose, and a
    // refactor that put it behind auth would break every link already sent out.
    const user = await userWithSpend('noauth');
    const made = await user.api('/api/share', {
      method: 'POST',
      body: JSON.stringify({ month: thisMonthLabel() }),
    });
    const res = await fetch(`${baseUrl}/api/public/report/${made.body.token}`).then(readJson);
    assert.equal(res.status, 200, res.text);
  });

  test('managing links still requires being logged in', async () => {
    const res = await pub('/api/share');
    assert.equal(res.status, 401, 'the owner-side routes are not public');
  });
});
