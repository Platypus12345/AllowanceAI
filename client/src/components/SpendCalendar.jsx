// The spend heatmap — a month grid where each cell is one day's spend.
//
// Reads GET /api/dashboard/calendar. All the bucketing and all the grading live in
// server/services/calendarService.js; this file lays the days out and does not decide
// what counts as a heavy day, so the grid and the API can never disagree.
//
// Two things about the colour scale are deliberate (docs/Design.md §6):
//
//   * It is SEQUENTIAL — one hue, light to dark, by magnitude — with coral reserved as
//     a status for "more than double your daily pace". Three spend steps, not five:
//     adjacent steps in a yellow ramp fall below the ΔE 15 normal-vision floor past
//     three, so a finer scale would be drawing distinctions nobody can see.
//
//   * Colour is never the only encoding. Every cell renders its day number and its
//     amount, today is marked by border weight rather than hue, and there is a table
//     view. The fills sit under 3:1 against the page, which obliges exactly that
//     relief — it is not optional.
//
// When the user has no allowance and no monthly budget the server sends
// `baseline.descriptive`, and the legend stops claiming to judge pace: with nothing
// declared there is no pace to be over, and grading against an invented figure is the
// thing SpendingHealthCard refuses to do.

import { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../api/axios';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrExact = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

function money(value) {
  return inr.format(Number(value) || 0);
}

function moneyExact(value) {
  return inrExact.format(Number(value) || 0);
}

/** Compact enough to sit inside a 44px cell: 1.2k rather than ₹1,249. */
function compact(value) {
  const n = Number(value) || 0;
  if (n === 0) return '';
  if (n < 1000) return String(Math.round(n));
  if (n < 100000) {
    const k = n / 1000;
    return `${k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`;
  }
  return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Legend wording depends on whether there is a real pace to be measured against.
const LEVEL_LABELS = {
  judged: {
    none: 'Nothing spent',
    within: 'Within your daily pace',
    over: 'Over your daily pace',
    far: 'More than double your pace',
  },
  descriptive: {
    none: 'Nothing spent',
    within: 'A lighter day',
    over: 'A heavier day',
    far: 'Your busiest days',
  },
};

const LEVEL_SWATCH = {
  none: 'var(--heat-none)',
  within: 'var(--heat-within)',
  over: 'var(--heat-over)',
  far: 'var(--heat-far)',
};

/** Parse a YYYY-MM-DD key as UTC. `new Date('2026-12-01')` is already UTC, but being
 *  explicit keeps this from drifting if the key format ever changes. */
function keyToUtc(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Monday-first column index (0-6) for a day key. getUTCDay() is Sunday-first. */
function columnFor(key) {
  return (keyToUtc(key).getUTCDay() + 6) % 7;
}

function longDate(key) {
  return keyToUtc(key).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * One message per cause, not one message for all of them.
 *
 * "Could not load your calendar" was true of every failure and useful for none: an API
 * that isn't running, a server too old to have this route, and a crash inside it all
 * read identically, so the first thing anyone had to do was open devtools. Each of
 * these has a different fix, so each gets its own sentence.
 */
function describeFailure(err) {
  const status = err.response?.status;
  const served = err.response?.data;

  // No response at all: the request never reached an API.
  if (!err.response) {
    return `Could not reach the API at ${api.defaults.baseURL}. Is the server running?`;
  }
  // A 404 here means the API answered but has no /dashboard/calendar route — almost
  // always a server process started before this endpoint existed. Restarting it fixes
  // it, and saying so beats making someone guess.
  if (status === 404) {
    return 'This API has no calendar endpoint yet — restart the server so it picks up /api/dashboard/calendar.';
  }
  // An HTML body means something other than the API answered (a dev proxy, a static
  // host's SPA fallback), which is not the same problem as the API itself failing.
  if (typeof served === 'string' && served.trim().startsWith('<')) {
    return `Something other than the API answered ${api.defaults.baseURL}/dashboard/calendar (it returned a web page).`;
  }
  if (served?.error) return served.error;
  return `The server returned ${status ?? 'an error'} loading your calendar.`;
}

export default function SpendCalendar({ refreshToken }) {
  const now = new Date();
  const [month, setMonth] = useState(now.getUTCMonth() + 1);
  const [year, setYear] = useState(now.getUTCFullYear());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [asTable, setAsTable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError(null);
      const res = await api.get('/dashboard/calendar', { params: { month, year } });
      setData(res.data);
    } catch (err) {
      console.error('Calendar load failed', err);
      setError(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    load();
  }, [load]);

  // The dashboard refetches on a live update; `refreshToken` changes with it, so a
  // spend recorded elsewhere (the mobile SMS parser, another tab) shows up here too.
  useEffect(() => {
    if (refreshToken != null) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  // A day selected in one month must not stay selected after navigating to another.
  useEffect(() => {
    setSelected(null);
  }, [month, year]);

  const labels = data && data.baseline.descriptive
    ? LEVEL_LABELS.descriptive
    : LEVEL_LABELS.judged;

  const leadingBlanks = useMemo(() => {
    if (!data || data.days.length === 0) return 0;
    return columnFor(data.days[0].date);
  }, [data]);

  const step = (delta) => {
    const next = new Date(Date.UTC(year, month - 1 + delta, 1));
    setMonth(next.getUTCMonth() + 1);
    setYear(next.getUTCFullYear());
  };

  // Navigating into the future is allowed exactly one month ahead of nothing: there is
  // no spend to show in a month that has not happened, so the button is disabled rather
  // than loading an empty grid the user has to navigate back out of.
  const atCurrentMonth =
    year === now.getUTCFullYear() && month === now.getUTCMonth() + 1;

  const selectedDay = selected && data ? data.days.find((d) => d.date === selected) : null;
  const spentDays = data ? data.days.filter((d) => d.spent > 0) : [];

  return (
    <div className="nb-block p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg uppercase tracking-tight">
          {MONTHS[month - 1]} {year}
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => step(-1)}
            className="nb-btn px-3 py-1 text-sm"
            aria-label="Previous month"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={atCurrentMonth}
            className="nb-btn px-3 py-1 text-sm"
            aria-label="Next month"
          >
            →
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-3">
          <span className="nb-tag nb-tag-coral">{error}</span>
        </p>
      ) : null}

      {loading && !data ? (
        <p className="mt-4 text-sm text-ink-soft">Loading…</p>
      ) : null}

      {data ? (
        <>
          <p className="mt-2 text-sm">
            {money(data.totals.spent)} across {data.totals.daysWithSpend} day
            {data.totals.daysWithSpend === 1 ? '' : 's'}
            {data.baseline.dailyPace > 0 ? (
              <> · {money(data.baseline.dailyPace)}/day is your pace</>
            ) : null}
          </p>

          {asTable ? (
            <div className="mt-4">
              {spentDays.length === 0 ? (
                <p className="text-sm text-ink-soft">Nothing spent this month.</p>
              ) : (
                <table className="nb-table w-full">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="text-right">Spent</th>
                      <th className="hidden text-right sm:table-cell">Items</th>
                      <th>Level</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spentDays.map((d) => (
                      <tr key={d.date}>
                        <td className="font-mono text-xs">{d.date}</td>
                        <td className="text-right font-mono">{moneyExact(d.spent)}</td>
                        <td className="hidden text-right font-mono sm:table-cell">
                          {d.transactions}
                        </td>
                        <td className="text-xs">{labels[d.level]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <div className="mt-4">
              <div className="nb-cal-grid mb-1" aria-hidden="true">
                {DOW.map((d) => (
                  <div key={d} className="nb-cal-dow">
                    {d.slice(0, 1)}
                  </div>
                ))}
              </div>

              <div className="nb-cal-grid" role="grid" aria-label={`Daily spend for ${MONTHS[month - 1]} ${year}`}>
                {Array.from({ length: leadingBlanks }, (_, i) => (
                  <div key={`blank-${i}`} className="nb-cal-cell nb-cal-cell-blank" aria-hidden="true" />
                ))}
                {data.days.map((d) => {
                  const dayNum = Number(d.date.slice(8, 10));
                  const isToday = data.month.today === d.date;
                  // The accessible name says the whole cell, because the visual cell
                  // abbreviates: "1.2k" is not something a screen reader should read out
                  // as the day's spend.
                  const label = `${longDate(d.date)}: ${
                    d.spent > 0 ? `${moneyExact(d.spent)} across ${d.transactions} transaction${d.transactions === 1 ? '' : 's'}` : 'nothing spent'
                  }. ${labels[d.level]}${isToday ? '. Today' : ''}`;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      className="nb-cal-cell"
                      data-level={d.level}
                      data-today={isToday ? 'true' : 'false'}
                      data-selected={selected === d.date ? 'true' : 'false'}
                      aria-label={label}
                      aria-pressed={selected === d.date}
                      title={label}
                      onClick={() => setSelected(selected === d.date ? null : d.date)}
                    >
                      <span className="nb-cal-daynum">{dayNum}</span>
                      <span className="nb-cal-amount">{compact(d.spent)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* The detail panel is the hover layer's keyboard-reachable equivalent: the
              cell can only show an abbreviated figure, so the exact one lives here. */}
          {selectedDay ? (
            <div className="nb-block nb-block-flat mt-4 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-display text-sm uppercase">{longDate(selectedDay.date)}</p>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
                >
                  Close
                </button>
              </div>
              {selectedDay.spent > 0 || selectedDay.received > 0 ? (
                <dl className="mt-2 space-y-1 text-sm">
                  <div>
                    <dt className="inline font-bold">Spent: </dt>
                    <dd className="inline font-mono">{moneyExact(selectedDay.spent)}</dd>
                    <span className="text-ink-soft">
                      {' '}
                      ({selectedDay.transactions} transaction
                      {selectedDay.transactions === 1 ? '' : 's'})
                    </span>
                  </div>
                  {selectedDay.received > 0 ? (
                    <div>
                      <dt className="inline font-bold">Received: </dt>
                      <dd className="inline font-mono">{moneyExact(selectedDay.received)}</dd>
                    </div>
                  ) : null}
                  {selectedDay.topCategory ? (
                    <div>
                      <dt className="inline font-bold">Most of it: </dt>
                      <dd className="inline">
                        {selectedDay.topCategory.name} ·{' '}
                        <span className="font-mono">{moneyExact(selectedDay.topCategory.spent)}</span>
                      </dd>
                    </div>
                  ) : null}
                  {selectedDay.biggestExpense ? (
                    <div>
                      <dt className="inline font-bold">Biggest single spend: </dt>
                      <dd className="inline">
                        {selectedDay.biggestExpense.merchant || 'Unnamed'} ·{' '}
                        <span className="font-mono">
                          {moneyExact(selectedDay.biggestExpense.amount)}
                        </span>
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="inline font-bold">Level: </dt>
                    <dd className="inline">{labels[selectedDay.level]}</dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-sm text-ink-soft">Nothing spent or received.</p>
              )}
            </div>
          ) : null}

          <div className="mt-4 border-t-[length:var(--border-width)] border-ink pt-3">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {['none', 'within', 'over', 'far'].map((lvl) => (
                <li key={lvl} className="flex items-center gap-1.5">
                  <span className="nb-cal-swatch" style={{ background: LEVEL_SWATCH[lvl] }} />
                  {labels[lvl]}
                </li>
              ))}
            </ul>
            {data.baseline.descriptive ? (
              <p className="mt-2 text-xs text-ink-soft">
                Graded against your own busiest day, because no allowance or monthly budget
                has been set — so there is no daily pace to be over yet.
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => setAsTable((v) => !v)}
              aria-pressed={asTable}
              className="mt-3 text-xs font-bold uppercase tracking-widest underline underline-offset-4"
            >
              {asTable ? 'Show the grid' : 'Show as a table'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
