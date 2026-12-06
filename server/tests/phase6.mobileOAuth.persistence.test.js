// Google sign-in for the phone, and the login error that used to lie.
//
// What is easy to get wrong here, and why each one needs a test rather than a read:
//
//  1. The one-time code must be single-use and atomic. A `get` then `delete` leaves a
//     window where two requests both redeem the same code; the store deletes first on
//     purpose. A test that redeems once proves nothing — the replay is the test.
//  2. The OAuth `state` is the flow's only CSRF protection, and it also carries which
//     client started the login. If an unsolicited callback is accepted, an attacker
//     chooses where a freshly minted credential is delivered.
//  3. `client=mobile` must be trusted from the SERVER's record of the state, never
//     from the callback URL. Reading it off the query string is an open redirect.
//  4. The login route returned "Invalid email or password" to a user whose account has
//     no password, which is true of every Google account. Nothing distinguishes that
//     from a wrong password without an explicit branch, so the negative control — a
//     genuinely wrong password on a password account — matters as much as the fix.

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_mobile_oauth';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://allowance:allowance_dev_secret@127.0.0.1:5433/allowanceai';
process.env.DIRECT_URL = process.env.DIRECT_URL || process.env.DATABASE_URL;

// Registering the Google strategy is a side effect of requiring this, exactly as in
// index.js. Without it `passport.authenticate('google')` throws "Unknown
// authentication strategy" and every route under test 500s — which is a harness gap,
// not a product failure, but it looks identical from the outside.
const passport = require('passport');
require('../config/passport');

const authRoutes = require('../routes/auth');
const authCodes = require('../services/authCodeStore');
const { getMobileAuthRedirect } = require('../config/appUrls');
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

// ---------------------------------------------------------------------------
// The code/state store. Pure, so no database and no server.
// ---------------------------------------------------------------------------
describe('authCodeStore', () => {
  test('a code redeems once and never again', () => {
    authCodes._reset();
    const code = authCodes.issueCode('user-1');
    assert.equal(authCodes.redeemCode(code), 'user-1');
    // NEGATIVE CONTROL: the whole point of the store. If this returns the id a second
    // time, an intercepted redirect is replayable and the code is no better than the
    // token it replaced.
    assert.equal(authCodes.redeemCode(code), null);
  });

  test('two codes are independent, and one is not guessable from the other', () => {
    authCodes._reset();
    const a = authCodes.issueCode('user-a');
    const b = authCodes.issueCode('user-b');
    assert.notEqual(a, b);
    assert.equal(authCodes.redeemCode(b), 'user-b');
    // Spending b must not spend a.
    assert.equal(authCodes.redeemCode(a), 'user-a');
    // 256 bits of randomness, base64url: 43 chars.
    assert.ok(a.length >= 40, `code too short to be unguessable: ${a.length}`);
  });

  test('garbage is rejected without throwing', () => {
    authCodes._reset();
    for (const bad of [undefined, null, '', 0, {}, [], 'not-a-real-code']) {
      assert.equal(authCodes.redeemCode(bad), null, `accepted ${JSON.stringify(bad)}`);
    }
  });

  test('an expired code is refused, and the attempt still spends it', async () => {
    authCodes._reset();
    const code = authCodes.issueCode('user-x');
    // Reach past the clock rather than waiting two minutes.
    const realNow = Date.now;
    Date.now = () => realNow() + authCodes.CODE_TTL_MS + 1000;
    try {
      assert.equal(authCodes.redeemCode(code), null);
    } finally {
      Date.now = realNow;
    }
    // Still gone after the clock is restored: the delete precedes the expiry check, so
    // a code cannot be revived by retrying inside its window.
    assert.equal(authCodes.redeemCode(code), null);
  });

  test('state records the client and is also single-use', () => {
    authCodes._reset();
    const mobile = authCodes.issueState('mobile');
    const web = authCodes.issueState('web');
    assert.equal(authCodes.redeemState(mobile), 'mobile');
    assert.equal(authCodes.redeemState(web), 'web');
    // NEGATIVE CONTROL: a replayed state must not re-authorise a callback.
    assert.equal(authCodes.redeemState(mobile), null);
  });

  test('an unknown state is rejected — this is the CSRF check', () => {
    authCodes._reset();
    assert.equal(authCodes.redeemState('state-we-never-issued'), null);
    assert.equal(authCodes.redeemState(''), null);
    assert.equal(authCodes.redeemState(undefined), null);
  });

  test('anything not exactly "mobile" is treated as web', () => {
    authCodes._reset();
    for (const value of ['MOBILE', 'Mobile', 'android', '', undefined, 'web']) {
      const st = authCodes.issueState(value);
      assert.equal(authCodes.redeemState(st), 'web', `"${value}" should be web`);
    }
  });
});

// ---------------------------------------------------------------------------
// The routes.
// ---------------------------------------------------------------------------
describe('mobile Google sign-in + login errors', () => {
  let server;
  let baseUrl;
  let prisma;
  const userIds = [];

  before(async () => {
    prisma = new PrismaClient();
    const app = express();
    app.use(express.json());
    app.use(passport.initialize());
    app.use('/api/auth', authRoutes);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (userIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
    await new Promise((resolve) => server.close(resolve));
    await cacheQuit();
  });

  test('GET /google issues a state and sends the user to Google', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    const location = res.headers.get('location');
    assert.ok(
      location.startsWith('https://accounts.google.com/'),
      `expected Google, got ${location}`
    );
    // The state must actually be on the outbound URL, or the callback has nothing to
    // verify and the CSRF check silently becomes "reject everything".
    const state = new URL(location).searchParams.get('state');
    assert.ok(state && state.length >= 40, `no usable state on redirect: ${state}`);
  });

  test('a callback with no state is refused and never reaches Google', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google/callback?code=whatever`, {
      redirect: 'manual',
    });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /error=invalid_state/);
  });

  test('a callback with a forged state is refused', async () => {
    const res = await fetch(
      `${baseUrl}/api/auth/google/callback?code=x&state=forged-by-an-attacker`,
      { redirect: 'manual' }
    );
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /error=invalid_state/);
  });

  test('a replayed state is refused the second time', async () => {
    authCodes._reset();
    const state = authCodes.issueState('web');
    // First use is consumed by the route (it will then fail at passport, which is
    // fine — we only care that the state itself is spent).
    await fetch(`${baseUrl}/api/auth/google/callback?code=x&state=${state}`, {
      redirect: 'manual',
    });
    const second = await fetch(
      `${baseUrl}/api/auth/google/callback?code=x&state=${state}`,
      { redirect: 'manual' }
    );
    assert.match(second.headers.get('location'), /error=invalid_state/);
  });

  test('exchange: a valid code returns a working token', async () => {
    // A real Google-created account: no password, a googleId.
    const user = await prisma.user.create({
      data: { email: `oauth-ok-${stamp}@example.com`, googleId: `g-ok-${stamp}` },
    });
    userIds.push(user.id);

    const code = authCodes.issueCode(user.id);
    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    );
    assert.equal(res.status, 200, res.text);
    assert.ok(res.body.token, 'no token returned');
    assert.equal(res.body.user.email, user.email);
    assert.equal(res.body.user.googleId, user.googleId);

    // The token must actually authenticate, not merely be a string.
    const me = await readJson(
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${res.body.token}` },
      })
    );
    assert.equal(me.status, 200, me.text);
    assert.equal(me.body.email, user.email);
  });

  test('exchange: the same code cannot be used twice', async () => {
    const user = await prisma.user.create({
      data: { email: `oauth-replay-${stamp}@example.com`, googleId: `g-replay-${stamp}` },
    });
    userIds.push(user.id);
    const code = authCodes.issueCode(user.id);

    const first = await readJson(
      await fetch(`${baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    );
    assert.equal(first.status, 200, first.text);

    // NEGATIVE CONTROL: this is the property that makes it safe to put the code in a
    // custom-scheme redirect at all.
    const second = await readJson(
      await fetch(`${baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    );
    assert.equal(second.status, 401, second.text);
    assert.equal(second.body.token, undefined, 'a spent code returned a token');
  });

  test('exchange: a bogus code gets 401 and no token', async () => {
    for (const code of ['nope', '', null, undefined]) {
      const res = await readJson(
        await fetch(`${baseUrl}/api/auth/google/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        })
      );
      assert.equal(res.status, 401, `code ${JSON.stringify(code)} -> ${res.text}`);
      assert.equal(res.body.token, undefined);
    }
  });

  test('exchange: a code for a deleted user does not mint a token', async () => {
    const user = await prisma.user.create({
      data: { email: `oauth-gone-${stamp}@example.com`, googleId: `g-gone-${stamp}` },
    });
    const code = authCodes.issueCode(user.id);
    await prisma.user.delete({ where: { id: user.id } });

    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    );
    assert.equal(res.status, 401, res.text);
    assert.equal(res.body.token, undefined);
  });

  // --- the login error message ---------------------------------------------

  test('login on a Google account says to use Google, not "wrong password"', async () => {
    const user = await prisma.user.create({
      data: { email: `google-login-${stamp}@example.com`, googleId: `g-login-${stamp}` },
    });
    userIds.push(user.id);

    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, password: 'anything-at-all' }),
      })
    );
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'oauth_only');
    assert.match(res.body.message, /Google/);
    // The bug being fixed: this message must NOT be the generic one.
    assert.doesNotMatch(res.body.message, /Invalid email or password/);
    assert.equal(res.body.token, undefined, 'a passwordless account must not sign in');
  });

  test('a passwordless account with no googleId gets the softer wording', async () => {
    const user = await prisma.user.create({
      data: { email: `nopass-${stamp}@example.com` },
    });
    userIds.push(user.id);

    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, password: 'x' }),
      })
    );
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'oauth_only');
    assert.match(res.body.message, /no password/i);
  });

  test('NEGATIVE CONTROL: a wrong password on a real password account stays generic', async () => {
    const reg = await readJson(
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `haspass-${stamp}@example.com`,
          password: 'correcthorse8',
        }),
      })
    );
    assert.equal(reg.status, 201, reg.text);
    userIds.push(reg.body.user.id);

    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `haspass-${stamp}@example.com`,
          password: 'the-wrong-one',
        }),
      })
    );
    assert.equal(res.status, 401);
    // Crucially NOT oauth_only: leaking "this password is wrong but the account has a
    // password" is the enumeration the generic message exists to prevent, and the new
    // branch must not have widened it.
    assert.equal(res.body.code, undefined, `leaked a code: ${res.text}`);
    assert.match(res.body.message, /Invalid email or password/);
  });

  test('NEGATIVE CONTROL: an unknown email stays generic and reveals nothing', async () => {
    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `ghost-${stamp}@example.com`, password: 'x' }),
      })
    );
    assert.equal(res.status, 401);
    assert.equal(res.body.code, undefined);
    assert.match(res.body.message, /Invalid email or password/);
  });

  test('the correct password still works — the fix did not break signing in', async () => {
    const email = `works-${stamp}@example.com`;
    const reg = await readJson(
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'correcthorse8' }),
      })
    );
    assert.equal(reg.status, 201, reg.text);
    userIds.push(reg.body.user.id);

    const res = await readJson(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'correcthorse8' }),
      })
    );
    assert.equal(res.status, 200, res.text);
    assert.ok(res.body.token);
  });

  test('the mobile redirect target is the app scheme, not a web URL', () => {
    const target = getMobileAuthRedirect();
    assert.ok(
      target.startsWith('allowanceai://'),
      `a web redirect here strands the phone in a browser: ${target}`
    );
  });
});
