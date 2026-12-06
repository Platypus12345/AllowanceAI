// Getting the weekly digest in front of someone who has not opened the app.
//
// ── Why there is no bundled email provider ────────────────────────────────────
//
// Sending mail needs a credential this repo must never contain. So delivery is
// layered, and the layer that always works needs no secret at all:
//
//   1. An in-app notification row. Always written. No configuration, no third party,
//      and it is what the client reads to show the digest.
//   2. Email, only if SMTP_URL is set. Any provider with an SMTP endpoint works
//      (Resend, Brevo, Gmail app password) — the operator picks one and puts the URL
//      in the environment. nodemailer is already a dependency.
//
// Layer 2 absent means the feature is quieter, not broken. The alternative — wiring
// one provider's SDK in and having the whole feature 500 without an API key — would
// make the common case (a fresh clone, a demo) the broken one.
//
// Nothing here can fail the cron. A digest that did not send is a missed nudge; a
// digest that took the scheduler down with it costs every other user theirs too.

const prisma = require('../config/prisma');
const { buildDigest, digestToText } = require('./digestService');

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

function money(value) {
  return inr.format(Number(value) || 0);
}

function emailEnabled() {
  return Boolean(process.env.SMTP_URL && process.env.DIGEST_FROM);
}

async function sendEmail(to, subject, text) {
  if (!emailEnabled()) return { sent: false, reason: 'not configured' };
  try {
    // Required lazily so a deployment without SMTP never loads the mailer at all.
    const nodemailer = require('nodemailer');
    const transport = nodemailer.createTransport(process.env.SMTP_URL);
    await transport.sendMail({ from: process.env.DIGEST_FROM, to, subject, text });
    return { sent: true };
  } catch (error) {
    console.error('Digest email failed:', error.message);
    return { sent: false, reason: error.message };
  }
}

/**
 * Build and deliver one user's digest.
 *
 * Returns what happened rather than throwing, so the cron can log a summary and keep
 * going through the rest of the users.
 */
async function deliverDigest(user, now = new Date()) {
  try {
    const digest = await buildDigest(user.id, now);

    // An empty week is not worth a notification. Sending "you spent ₹0" every Monday
    // is how a useful nudge becomes something people mute, and a muted channel cannot
    // deliver the week that actually matters.
    if (!digest.worthSending) {
      return { userId: user.id, skipped: 'nothing to report' };
    }

    const text = digestToText(digest, money);

    await prisma.notification.create({
      data: {
        userId: user.id,
        type: 'weekly_digest',
        // The whole digest, not just the text: the client renders it properly and
        // only falls back to the sentence. Re-deriving it on read would show figures
        // from a different week than the one the notification is dated.
        payload: { text, digest },
      },
    });

    const email = await sendEmail(
      user.email,
      `Your week: ${money(digest.spend)} spent`,
      `${text}\n\n— AllowanceAI`
    );

    return { userId: user.id, notified: true, emailed: email.sent };
  } catch (error) {
    // Never rethrown. One user's bad data must not stop everyone else's digest.
    console.error(`Digest failed for user ${user.id}:`, error.message);
    return { userId: user.id, error: error.message };
  }
}

/**
 * Every user who has recorded anything in the last 30 days.
 *
 * Not every user. Mailing a dormant account a weekly report of nothing is the
 * behaviour that gets a sender domain marked as spam, and it is also just rude.
 */
async function activeUsers(now = new Date()) {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const rows = await prisma.user.findMany({
    where: { transactions: { some: { occurredAt: { gte: since } } } },
    select: { id: true, email: true },
  });
  return rows;
}

async function runWeeklyDigest(now = new Date()) {
  const users = await activeUsers(now);
  const results = [];
  for (const user of users) {
    results.push(await deliverDigest(user, now));
  }
  const notified = results.filter((r) => r.notified).length;
  const emailed = results.filter((r) => r.emailed).length;
  console.log(
    `Weekly digest: ${users.length} active users, ${notified} notified, ${emailed} emailed` +
      (emailEnabled() ? '' : ' (email not configured — in-app only)')
  );
  return results;
}

module.exports = { runWeeklyDigest, deliverDigest, activeUsers, emailEnabled, money };
