// The v2 dashboard — the first screen in this client that talks to the PostgreSQL API.
//
// Every other page here still calls v1 Mongoose routes (/budget/stats, /expenses, ...),
// which fail once MONGO_URI is removed. This page reads one endpoint,
// GET /api/dashboard/summary, which is backed by Prisma + PostgreSQL and tested.
//
// Styled per docs/Design.md: Notion's block structure in a neo-brutalist skin. One
// readable column capped at 720px, blocks separated by whitespace rather than nested in
// panels, and numbers presented as inline tables rather than charts. The single
// accent-filled focal block is SpendingHealthCard — "what may I spend today" is the
// question people open this app to answer.

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import AddTransactionForm from '../components/AddTransactionForm';
import SpendingHealthCard from '../components/SpendingHealthCard';
import AssistantPanel from '../components/AssistantPanel';
import useLiveUpdates from '../hooks/useLiveUpdates';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

function money(value) {
  return inr.format(Number(value) || 0);
}

/** A block heading. Display font, uppercase, with a hard rule under it — the
 *  Notion section divider, drawn at border weight. */
function BlockHeading({ children, note }) {
  return (
    <div className="mb-3">
      <h2 className="text-xl uppercase tracking-tight">{children}</h2>
      {note ? <p className="mt-1 text-sm text-ink-soft">{note}</p> : null}
      <hr className="nb-rule mt-2" />
    </div>
  );
}

/** Label under number, never above (Design.md §4). */
function Stat({ label, value, hint, tone = 'default' }) {
  const toneClass =
    tone === 'warn' ? 'text-error' : tone === 'good' ? 'text-secondary' : 'text-ink';
  return (
    <div className="nb-block nb-block-flat p-4">
      <p className={`font-display text-2xl leading-none ${toneClass}`}>{value}</p>
      <p className="nb-label mt-2 mb-0">{label}</p>
      {hint ? <p className="mt-1 text-xs text-ink-soft">{hint}</p> : null}
    </div>
  );
}

/** Segmented, not a ring. Overflow past 100% continues in coral so going over
 *  budget is visibly a different substance, not a redder version of the same. */
function Meter({ percent, over }) {
  const pct = Math.max(0, Number(percent) || 0);

  // Past 100% the bar rescales so the whole spend fits, and the first 100% stays teal.
  // Filling the entire bar coral (the first cut of this) threw away the information
  // that most of the budget was spent legitimately and only the tail went over.
  const scale = Math.max(100, pct);
  const within = (Math.min(pct, 100) / scale) * 100;
  const beyond = (Math.max(pct - 100, 0) / scale) * 100;

  return (
    <div
      className="nb-meter"
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={over ? `${Math.round(pct)}% used — over budget` : `${Math.round(pct)}% used`}
    >
      <div className="nb-meter-fill" style={{ width: `${within}%` }} />
      {beyond > 0 ? <div className="nb-meter-over" style={{ width: `${beyond}%` }} /> : null}
    </div>
  );
}

/** Source is a mono uppercase tag, not an icon — legible without a legend. */
function SourceTag({ source }) {
  const label =
    source === 'sms'
      ? 'SMS'
      : source === 'setu_aa'
        ? 'BANK'
        : source === 'manual'
          ? 'MANUAL'
          : String(source || '').toUpperCase();
  return <span className="nb-tag nb-tag-mono">{label}</span>;
}

export default function DashboardV2Page() {
  const { user, logout } = useAuth();
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async ({ fresh = false } = {}) => {
    try {
      setError(null);
      const [sumRes, catRes] = await Promise.all([
        api.get(`/dashboard/summary${fresh ? '?fresh=1' : ''}`),
        api.get('/categories').catch(() => ({ data: [] })),
      ]);
      setSummary(sumRes.data);
      setCategories(Array.isArray(catRes.data) ? catRes.data : []);
    } catch (err) {
      console.error('Dashboard load failed', err);
      setError(
        err.response?.data?.error ||
          'Could not load your dashboard. The API may still be waking up — try again in a moment.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // A transaction can arrive without this tab doing anything — the mobile SMS parser,
  // a Setu AA pull, another browser. Refetch when the server says so. `fresh` bypasses
  // the 60s cache, which the write already invalidated, but a cache the server could
  // not reach would otherwise leave this showing a stale number.
  const { connected } = useLiveUpdates(
    useCallback(() => {
      load({ fresh: true });
    }, [load])
  );

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center px-4">
        <div className="nb-block p-6 text-center">
          <p className="font-display text-xl uppercase">Loading</p>
          <p className="mt-1 text-sm text-ink-soft">Fetching your month…</p>
        </div>
      </div>
    );
  }

  const spend = summary?.spend || { month: 0, today: 0, transactionCount: 0 };
  const totals = summary?.totals || { budgeted: 0, remaining: 0 };
  const budgets = summary?.budgets || [];
  const goals = summary?.goals || [];
  const recent = summary?.recentTransactions || [];

  return (
    <div className="min-h-screen">
      {/* Top bar, not a dark sidebar. A single readable column is the Notion half of
          the direction, and it is also why this survives on a phone unchanged. */}
      <header className="border-b-[length:var(--border-width-thick)] border-ink bg-paper-raised">
        <div className="mx-auto flex max-w-[720px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-baseline gap-3">
            <span className="font-display text-lg uppercase tracking-tight">AllowanceAI</span>
            {connected ? (
              <span className="nb-tag nb-tag-teal">LIVE</span>
            ) : (
              <span className="nb-tag">OFFLINE</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => load({ fresh: true })} className="nb-btn text-sm">
              Refresh
            </button>
            {logout ? (
              <button onClick={logout} className="nb-btn text-sm">
                Log out
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[720px] px-4 py-8 space-y-8">
        <div>
          <h1 className="text-3xl uppercase tracking-tight">
            {user?.name ? `Hey, ${user.name.split(' ')[0]}` : 'Your money'}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">This month so far</p>
        </div>

        {error ? (
          <div className="nb-block p-4" style={{ background: 'var(--color-acc-coral)' }}>
            <p className="font-display text-sm uppercase">Could not load</p>
            <p className="mt-1 text-sm">{error}</p>
            <button onClick={() => load({ fresh: true })} className="nb-btn mt-3 text-sm">
              Retry
            </button>
          </div>
        ) : null}

        {/* THE focal block. Deliberately above the raw totals: "what may I spend today"
            is the question a user actually opens this app to answer, and a month total
            does not answer it. */}
        <section>
          <SpendingHealthCard health={summary?.health} onChanged={() => load({ fresh: true })} />
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="Spent this month"
            value={money(spend.month)}
            hint={`${spend.transactionCount} transactions`}
          />
          <Stat label="Spent today" value={money(spend.today)} />
          <Stat
            label="Left of budget"
            value={money(totals.remaining)}
            hint={totals.budgeted > 0 ? `of ${money(totals.budgeted)} budgeted` : 'No budget set yet'}
            tone={totals.budgeted > 0 && totals.remaining < 0 ? 'warn' : 'good'}
          />
        </section>

        {/* Renders nothing when the server reports no INTERNAL_API_TOKEN — a question box
            that cannot work is worse than none, since the user blames their question. */}
        <AssistantPanel />

        <section>
          <BlockHeading note="Cash, or anything your bank did not text you about.">
            Add a spend
          </BlockHeading>
          <AddTransactionForm categories={categories} onAdded={() => load({ fresh: true })} />
        </section>

        <section>
          <BlockHeading>Budgets</BlockHeading>
          {budgets.length === 0 ? (
            <p className="text-sm text-ink-soft">
              No budgets yet. Create one and it will track itself from your transactions.
            </p>
          ) : (
            <ul className="space-y-3">
              {budgets.map((b) => (
                <li key={b.id} className="nb-block p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display uppercase">{b.categoryName}</span>
                    <span className="font-mono text-sm">
                      {money(b.spent)} / {money(b.amount)}
                    </span>
                  </div>
                  <div className="mt-3">
                    <Meter percent={b.percentUsed} over={b.overBudget} />
                  </div>
                  <p className="mt-2 text-xs">
                    {b.overBudget ? (
                      <span className="nb-tag nb-tag-coral">
                        OVER BY {money(Math.abs(b.remaining))}
                      </span>
                    ) : (
                      <span className="text-ink-soft">
                        {money(b.remaining)} left · {b.percentUsed}% used
                      </span>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <BlockHeading>Goals</BlockHeading>
          {goals.length === 0 ? (
            <p className="text-sm text-ink-soft">No goals yet.</p>
          ) : (
            <ul className="space-y-3">
              {goals.map((g) => (
                <li key={g.id} className="nb-block p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display uppercase">{g.title}</span>
                    <span className="font-mono text-sm">
                      {money(g.currentAmount)} / {money(g.targetAmount)}
                    </span>
                  </div>
                  <div className="mt-3">
                    <Meter percent={g.percent} over={false} />
                  </div>
                  <p className="mt-2 text-xs text-ink-soft">{g.percent}% saved</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* An inline table, not a list of cards. Design.md §4: a set of numbers is a
            table by default, and a chart has to earn its place. */}
        <section>
          <BlockHeading>Recent transactions</BlockHeading>
          {recent.length === 0 ? (
            <p className="text-sm text-ink-soft">Nothing yet. Add a spend above, or sync your SMS.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="nb-table">
                <caption className="sr-only">
                  Your most recent transactions, newest first.
                </caption>
                {/* Three columns do not fit 360px, and the column that fell off the
                    edge was Amount — the one people came for. Below sm the date moves
                    inside the merchant cell instead of scrolling out of view. */}
                <thead>
                  <tr>
                    <th scope="col" className="hidden sm:table-cell">
                      Date
                    </th>
                    <th scope="col">Merchant</th>
                    <th scope="col" className="text-right">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((t) => {
                    const isCredit = t.amount < 0;
                    const date = new Date(t.occurredAt).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    });
                    return (
                      <tr key={t.id}>
                        <td className="hidden whitespace-nowrap font-mono text-xs sm:table-cell">
                          {date}
                        </td>
                        <td>
                          <span className="mb-1 block font-mono text-xs sm:hidden">{date}</span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{t.merchant || 'Unknown'}</span>
                            <SourceTag source={t.source} />
                            {t.categoryName ? (
                              <span className="nb-tag">{t.categoryName}</span>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className={`whitespace-nowrap text-right font-mono font-bold ${
                            isCredit ? 'text-secondary' : ''
                          }`}
                        >
                          {isCredit ? '+' : '−'}
                          {money(Math.abs(t.amount))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
