// Short-lived, single-use codes for the mobile OAuth handoff, plus the OAuth `state`
// nonces that protect the flow against CSRF.
//
// WHY A CODE AND NOT THE TOKEN ITSELF
//
// The web flow ends by redirecting to the client with the JWT in the query string,
// which is fine for a browser we control. The phone cannot do that. A redirect to
// `allowanceai://...` is delivered by Android to whichever installed app claims that
// scheme, and a custom scheme is not an exclusive claim — a second app registering
// `allowanceai` can receive the redirect. Putting a 30-day JWT in that URL would hand
// it to that app.
//
// So the redirect carries a code that is useless on its own: it is single-use, expires
// in two minutes, and is exchanged for the real token over HTTPS by the app itself.
// Intercepting it is only useful to an attacker who can also win the race to redeem it
// before the real app does, and redemption is atomic.
//
// STORAGE
//
// In process memory on purpose. These live for seconds, there is nothing to recover
// after a restart (the user simply taps the button again), and persisting a credential
// that short-lived would be more risk than it removes. The consequence is that this
// assumes the API runs as a single instance — true on Render today. Behind more than
// one instance these maps must move to Redis, which is already in the stack; see
// `redeemCode` for the one invariant any replacement has to keep.

const crypto = require('crypto');

const CODE_TTL_MS = 2 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

const codes = new Map();
const states = new Map();

function now() {
  return Date.now();
}

/** Drop expired entries so a long-running process cannot grow these maps without bound. */
function sweep() {
  const t = now();
  for (const [key, entry] of codes) if (entry.expiresAt <= t) codes.delete(key);
  for (const [key, entry] of states) if (entry.expiresAt <= t) states.delete(key);
}

function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Mint an OAuth `state` value that also records which client started the flow.
 *
 * Two jobs in one value. It is the CSRF protection the flow needs — an unsolicited
 * callback carries no state we issued, so it is rejected — and it is how the callback
 * knows whether to finish in a browser or in the app, without trusting a query
 * parameter supplied by whoever opened the callback URL.
 */
function issueState(client) {
  sweep();
  const state = randomToken();
  states.set(state, { client: client === 'mobile' ? 'mobile' : 'web', expiresAt: now() + STATE_TTL_MS });
  return state;
}

/**
 * Consume a state value and report which client it was issued for.
 *
 * Returns null for anything we did not issue, already consumed, or that has expired —
 * all three are the same answer to the caller: do not complete this login.
 */
function redeemState(state) {
  sweep();
  if (typeof state !== 'string' || !state) return null;
  const entry = states.get(state);
  if (!entry) return null;
  states.delete(state);
  if (entry.expiresAt <= now()) return null;
  return entry.client;
}

/** Mint a single-use code standing in for a completed login. */
function issueCode(userId) {
  sweep();
  const code = randomToken();
  codes.set(code, { userId, expiresAt: now() + CODE_TTL_MS });
  return code;
}

/**
 * Exchange a code for the user id it represents, or null.
 *
 * THE INVARIANT: the delete happens before the expiry check, so a code is spent by the
 * attempt to use it whether or not that attempt succeeds. Checking first and deleting
 * after would leave a window in which two concurrent requests both read the entry and
 * both succeed, which is exactly the race the single-use property exists to prevent.
 * Node's single-threaded execution makes this sequence atomic here; a Redis version
 * needs GETDEL or a transaction, not GET followed by DEL.
 */
function redeemCode(code) {
  if (typeof code !== 'string' || !code) return null;
  const entry = codes.get(code);
  if (!entry) return null;
  codes.delete(code);
  if (entry.expiresAt <= now()) return null;
  return entry.userId;
}

/** Test seam: drop all state. Never called by the running server. */
function _reset() {
  codes.clear();
  states.clear();
}

module.exports = {
  issueState,
  redeemState,
  issueCode,
  redeemCode,
  _reset,
  CODE_TTL_MS,
  STATE_TTL_MS,
};
