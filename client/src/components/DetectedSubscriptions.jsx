// "You are paying for these every month" — charges detected from transaction history.
//
// Distinct from the v1 RecurringExpenses component, which showed recurring expenses the
// user had DECLARED. Nobody declares them, which is the whole problem: the charges that
// quietly drain an allowance are the ones nobody is thinking about. This list is
// derived from what the bank actually did.
//
// Deliberately collapsed by default. It is a periodic audit ("what am I still paying
// for?"), not something to read every time the dashboard loads, and the dashboard
// already has one focal block.

import { useCallback, useEffect, useState } from 'react';
import api from '../api/axios';
import { money } from '../utils/money';

function cadenceNote(charge) {
  const n = charge.daysUntilNext;
  if (n < -45) return 'may have ended';
  if (n === -1) return '1 day overdue';
  if (n < 0) return `${Math.abs(n)} days overdue`;
  if (n === 0) return 'due today';
  if (n === 1) return 'due tomorrow';
  return `due in ${n} days`;
}

export default function DetectedSubscriptions({ refreshToken }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/transactions/recurring');
      setData(res.data);
    } catch (err) {
      setError(
        err.response?.data?.error || 'Could not check for repeating charges right now.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Only fetched once opened — a scan of a year of transactions is not work to do on
  // every dashboard paint for a panel most loads will not show.
  useEffect(() => {
    if (open) load();
  }, [open, load, refreshToken]);

  const charges = data?.charges || [];

  return (
    <section>
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-baseline justify-between gap-3 text-left"
        >
          <h2 className="text-xl uppercase tracking-tight">Repeating charges</h2>
          <span className="text-xs font-bold uppercase tracking-widest underline underline-offset-4">
            {open ? 'Hide' : 'Check'}
          </span>
        </button>
        <p className="mt-1 text-sm text-ink-soft">
          Subscriptions and other charges that keep coming back, found in your own
          transactions.
        </p>
        <hr className="nb-rule mt-2" />
      </div>

      {!open ? null : loading ? (
        <p className="text-sm text-ink-soft">Looking through the last year…</p>
      ) : error ? (
        <p>
          <span className="nb-tag nb-tag-coral">{error}</span>
        </p>
      ) : charges.length === 0 ? (
        // Two different answers, and only one of them means "you are paying for
        // nothing". Telling a user with nine transactions that they have no
        // subscriptions would be a claim the data cannot support.
        <p className="text-sm text-ink-soft">
          {(data?.transactionsConsidered || 0) < 6
            ? 'Not enough history yet — a charge has to appear at least three times before it can be told apart from a coincidence.'
            : 'Nothing repeating found. A charge needs to appear at least three times, at a steady interval and a steady price.'}
        </p>
      ) : (
        <>
          <div className="nb-block nb-block-focal p-4">
            <p className="font-display text-2xl leading-none">{money(data.monthlyTotal)}</p>
            <p className="nb-label mt-2 mb-0">A month, across {charges.length} charges</p>
            {/* A yearly figure is what makes this land. ₹199 a month is nothing;
                ₹2,388 a year is a decision. */}
            <p className="mt-1 text-xs">{money(data.monthlyTotal * 12)} a year at this rate.</p>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="nb-table">
              <caption className="sr-only">
                Charges that repeat, most expensive per month first.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Charge</th>
                  <th scope="col" className="text-right">Each</th>
                  <th scope="col" className="text-right">Per month</th>
                </tr>
              </thead>
              <tbody>
                {charges.map((c) => (
                  <tr key={c.key}>
                    <td>
                      <span className="block font-medium">{c.label}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="nb-tag">{c.cadence}</span>
                        <span
                          className={`nb-tag ${c.daysUntilNext < 0 ? '' : 'nb-tag-teal'}`}
                        >
                          {cadenceNote(c)}
                        </span>
                        {c.categoryName ? <span className="nb-tag">{c.categoryName}</span> : null}
                      </span>
                      {/* The raw narration, so the charge can be found on a bank
                          statement. The cleaned label is what they call it; this is
                          what they have to search for to cancel it. */}
                      <span className="mt-1 block font-mono text-[0.625rem] text-ink-soft">
                        {c.merchant} · seen {c.occurrences}×
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-right font-mono">
                      {money(c.typicalAmount)}
                    </td>
                    <td className="whitespace-nowrap text-right font-mono font-bold">
                      {money(c.monthlyCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Said plainly because the list is a guess, however careful. Someone acting
              on it is about to cancel something. */}
          <p className="mt-2 text-xs text-ink-soft">
            Worked out from patterns in your transactions, so it can miss a charge whose
            price moves a lot, and it is not a list of your actual subscriptions. Check
            your statement before cancelling anything.
          </p>
        </>
      )}
    </section>
  );
}
