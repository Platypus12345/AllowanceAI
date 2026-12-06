// "Your week in one block."
//
// The same content the Monday notification carries, rendered live. Shown on the
// dashboard rather than hidden behind a bell because the week-on-week comparison is
// the one number here that nothing else on the page provides: every other figure is
// about this month, and "am I spending more than I was?" needs last week to answer.

import { useEffect, useState } from 'react';
import api from '../api/axios';
import { money } from '../utils/money';

export default function WeeklyDigest({ refreshToken }) {
  const [digest, setDigest] = useState(null);
  const [error, setError] = useState(null);

  // `cancelled` guards against two real cases, not just unmounting: a fast refresh
  // token change can leave two requests in flight, and the slower one would otherwise
  // land last and overwrite the newer figures with older ones.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get('/digest');
        if (cancelled) return;
        setDigest(res.data);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err.response?.data?.error || 'Could not build your weekly summary.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  if (error) {
    return (
      <section>
        <p>
          <span className="nb-tag nb-tag-coral">{error}</span>
        </p>
      </section>
    );
  }

  if (!digest) return null;

  const { change } = digest;
  const up = change.direction === 'up';

  return (
    <section>
      <div className="mb-3">
        <h2 className="text-xl uppercase tracking-tight">Your week</h2>
        <p className="mt-1 text-sm text-ink-soft">
          The last seven days, compared with the seven before.
        </p>
        <hr className="nb-rule mt-2" />
      </div>

      <div className="nb-block p-4">
        <p className="font-display text-2xl leading-none">{money(digest.spend)}</p>
        <p className="nb-label mt-2 mb-0">
          Spent in 7 days · {digest.transactionCount} transaction
          {digest.transactionCount === 1 ? '' : 's'}
        </p>

        {/* The rupee figure leads and the percentage follows, because a percentage off
            a small base is a lie: ₹20 one week and ₹200 the next is "up 900%", which
            reads as a catastrophe and is a tenth of a normal week. When there is no
            base at all the server withholds the percentage entirely. */}
        <p className="mt-3 text-sm">
          {!change.comparable ? (
            <span className="text-ink-soft">No spending the week before to compare with.</span>
          ) : change.direction === 'flat' ? (
            <span className="text-ink-soft">Exactly the same as the week before.</span>
          ) : (
            <>
              <span className={up ? 'text-error' : 'text-secondary'}>
                {money(Math.abs(change.amount))} {up ? 'more' : 'less'}
              </span>{' '}
              <span className="text-ink-soft">
                than the week before{change.percent !== null ? ` (${Math.abs(change.percent)}%)` : ''}
              </span>
            </>
          )}
        </p>

        {digest.topCategories.length > 0 ? (
          <p className="mt-3 flex flex-wrap gap-2">
            {digest.topCategories.map((c) => (
              <span key={c.name} className="nb-tag">
                {c.name} {money(c.amount)}
              </span>
            ))}
          </p>
        ) : null}

        {digest.biggestSpend ? (
          <p className="mt-2 text-xs text-ink-soft">
            Biggest: {digest.biggestSpend.merchant || 'Unknown'} ·{' '}
            {money(digest.biggestSpend.amount)}
          </p>
        ) : null}

        {digest.budgetAlerts.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm">
            {digest.budgetAlerts.map((b) => (
              <li key={b.name}>
                <span className={b.remaining < 0 ? 'nb-tag nb-tag-coral' : 'nb-tag nb-tag-yellow'}>
                  {b.remaining < 0
                    ? `${b.name} over by ${money(Math.abs(b.remaining))}`
                    : `${b.name} at ${b.percentUsed}% · ${money(b.remaining)} left`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {digest.upcoming.length > 0 ? (
          <p className="mt-3 text-sm">
            <span className="nb-label">Coming up</span>
            {digest.upcoming.map((u) => (
              <span key={u.label} className="mt-1 block text-ink-soft">
                {u.label} · {money(u.amount)} · in {u.daysUntilNext} day
                {u.daysUntilNext === 1 ? '' : 's'}
              </span>
            ))}
          </p>
        ) : null}

        {/* Honest about what this deployment actually does. Promising a Monday email
            that will never arrive is worse than saying the digest lives here. */}
        <p className="mt-3 text-xs text-ink-soft">
          {digest.emailConfigured
            ? 'A copy of this lands in your inbox every Monday morning.'
            : 'Saved as a notification every Monday morning. Email delivery is not switched on for this deployment.'}
        </p>
      </div>
    </section>
  );
}
