// Read-only public links to one month's spend report.
//
// The use case: a student showing a parent where the allowance went, without handing
// over the account. That makes this the only part of the app that serves data to an
// unauthenticated request, so everything here is written around one question — what
// does someone holding this URL get, and what can they never reach from it?
//
// ── The token ─────────────────────────────────────────────────────────────────
//
// 32 bytes from crypto.randomBytes, base64url. 256 bits is not guessable, which is
// what makes "possession of the URL" an acceptable credential here; a short or
// sequential id would make every user's report enumerable by anyone with a browser.
//
// Only the SHA-256 of it is stored. The plaintext is returned exactly once, at
// creation, and never again — so a dump of share_links yields no working links, and
// "show me my existing link" is genuinely impossible rather than merely not offered.
//
// SHA-256 and not bcrypt, deliberately. A slow KDF exists to make guessing a
// LOW-ENTROPY secret expensive. Nothing guesses a 256-bit random value, so bcrypt
// would buy no security and would put ~100ms on every page view.

const crypto = require('node:crypto');
const prisma = require('../config/prisma');

/** 30 days. Long enough to be useful, short enough that a forgotten link dies. */
const DEFAULT_TTL_DAYS = 30;

const DETAIL_LEVELS = new Set(['summary', 'full']);

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Create a link. Any existing link for the same month is revoked first.
 *
 * Revoking rather than reusing matters: "share December again" after the first link
 * was sent to the wrong person must produce a URL the wrong person does not have.
 * Reusing the old token would silently keep their access.
 */
async function createShareLink({ userId, month, detail = 'summary', ttlDays = DEFAULT_TTL_DAYS }) {
  if (!DETAIL_LEVELS.has(detail)) {
    const err = new Error("detail must be 'summary' or 'full'");
    err.status = 400;
    throw err;
  }

  await prisma.shareLink.updateMany({
    where: { userId, month, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  const token = newToken();
  const expiresAt =
    ttlDays == null ? null : new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  const row = await prisma.shareLink.create({
    data: { userId, month, detail, tokenHash: hashToken(token), expiresAt },
  });

  // `token` is in this return value and nowhere else, ever.
  return { link: serialize(row), token };
}

/** What the owner is shown about their own links. Never the token. */
function serialize(row) {
  return {
    id: row.id,
    month: row.month,
    detail: row.detail,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    viewCount: row.viewCount,
    lastViewedAt: row.lastViewedAt,
    active: isActive(row),
  };
}

function isActive(row, now = new Date()) {
  if (!row) return false;
  if (row.revokedAt) return false;
  if (row.expiresAt && row.expiresAt <= now) return false;
  return true;
}

async function listShareLinks(userId) {
  const rows = await prisma.shareLink.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(serialize);
}

async function revokeShareLink({ userId, id }) {
  const existing = await prisma.shareLink.findFirst({ where: { id, userId } });
  if (!existing) {
    const err = new Error('Link not found');
    err.status = 404;
    throw err;
  }
  const row = await prisma.shareLink.update({
    where: { id },
    data: { revokedAt: existing.revokedAt || new Date() },
  });
  return serialize(row);
}

/**
 * Resolve a token to its link, or null.
 *
 * Returns null for revoked and expired links as well as unknown ones, on purpose: a
 * visitor should not be able to tell "this link never existed" from "this link was
 * revoked", because the second answer confirms that a particular URL was once real.
 */
async function resolveToken(token, now = new Date()) {
  if (!token || typeof token !== 'string') return null;
  const row = await prisma.shareLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!isActive(row, now)) return null;
  return row;
}

/**
 * Record a view. Never awaited by the request that serves the page and never able to
 * fail it — the owner's view counter is a nicety, and the report is the product.
 */
function recordViewInBackground(id) {
  prisma.shareLink
    .update({
      where: { id },
      data: { viewCount: { increment: 1 }, lastViewedAt: new Date() },
    })
    .catch(() => {});
}

module.exports = {
  createShareLink,
  listShareLinks,
  revokeShareLink,
  resolveToken,
  recordViewInBackground,
  hashToken,
  isActive,
  DEFAULT_TTL_DAYS,
};
