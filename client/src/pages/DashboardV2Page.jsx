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
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import AddTransactionForm from '../components/AddTransactionForm';
import BudgetForm from '../components/BudgetForm';
import GoalForm from '../components/GoalForm';
import SpendingHealthCard from '../components/SpendingHealthCard';
import SpendCalendar from '../components/SpendCalendar';
import AssistantPanel from '../components/AssistantPanel';
import BudgetListItem from '../components/BudgetListItem';
import DetectedSubscriptions from '../components/DetectedSubscriptions';
import ExportPanel from '../components/ExportPanel';
import SharePanel from '../components/SharePanel';
import ThemeToggle from '../components/ThemeToggle';
import WeeklyDigest from '../components/WeeklyDigest';
import GoalListItem from '../components/GoalListItem';
import Meter from '../components/Meter';
import { money } from '../utils/money';
import useLiveUpdates from '../hooks/useLiveUpdates';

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

  // A failed ACTION is not a failed LOAD, and conflating them was a real bug: a delete
  // that 404'd wrote to `error`, which renders a "Could not load / Retry" block where the
  // dashboard should be — so one failed button blanked a page whose data had loaded fine.
  // Action failures get their own state, shown as a notice beside the content it belongs
  // to, and cleared on the next successful action.
  const [actionError, setActionError] = useState(null);

  // Deleting a budget or goal is destructive and not undoable, so it confirms first.
  // Spending history is never touched — only the target it was measured against.
  const remove = useCallback(
    async (resource, id, label) => {
      const noun = resource === 'budgets' ? 'budget' : 'goal';
      const ok = window.confirm(
        `Delete the ${noun} "${label}"?\n\nYour transactions are not affected — only this ${noun} is removed.`
      );
      if (!ok) return;
      try {
        setActionError(null);
        await api.delete(`/${resource}/${id}`);
        load({ fresh: true });
      } catch (err) {
        setActionError(err.response?.data?.error || `Could not delete that ${noun}.`);
      }
    },
    [load]
  );

  // Deleting a transaction is the destructive one, so it names the amount and merchant in
  // the prompt rather than asking "are you sure?" about an unnamed row — a list of similar
  // spends is exactly where a misclick is plausible.
  const removeTransaction = useCallback(
    async (t) => {
      const label = `${money(Math.abs(t.amount))} at ${t.merchant || 'Unknown'}`;
      const ok = window.confirm(
        `Delete ${label}?

This cannot be undone. Your totals and the assistant will both stop counting it.`
      );
      if (!ok) return;
      try {
        setActionError(null);
        await api.delete(`/transactions/${t.id}`);
        load({ fresh: true });
      } catch (err) {
        // A 404 on the route itself (not the id) means this browser is newer than the
        // deployed API — the button shipped with the web build before the route shipped
        // with the server. Saying "try again" would be wrong; nothing the user does fixes
        // a deploy that has not happened.
        const detail = err.response?.data?.error || '';
        setActionError(
          /No such API route/i.test(detail)
            ? 'Deleting is not available on the server yet — it is in the next API deploy.'
            : detail || 'Could not delete that transaction.'
        );
      }
    },
    [load]
  );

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
  const totals = summary?.totals || {
    budgeted: 0,
    remaining: 0,
    overspent: 0,
    overBudgetCount: 0,
    unbudgetedSpend: 0,
  };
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
            <ThemeToggle />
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

        {actionError ? (
          <div className="nb-block nb-block-flat p-3">
            <p className="text-sm">
              <span className="nb-tag nb-tag-coral">{actionError}</span>
            </p>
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
          {/* With no budget set, `remaining` is 0 - spend, i.e. a negative number. The
              first cut printed that as "-₹100.00 left of budget" in positive teal —
              a figure derived from a budget nobody has set, coloured as good news.
              There is no number to show here until there is a budget. */}
          {totals.budgeted > 0 ? (
            <Stat
              label="Left to spend in budgets"
              value={money(totals.remaining)}
              /* Not "left of budget": these are separate pots and the money is not
                 interchangeable, so one figure must not read as one wallet. The hint
                 names how many pots it is spread across, and an overspent pot is
                 called out rather than cancelled against another pot's slack. */
              hint={
                totals.overBudgetCount > 0
                  ? `${money(totals.overspent)} over in ${totals.overBudgetCount} of ${budgets.length}`
                  : `across ${budgets.length} budget${budgets.length === 1 ? '' : 's'}`
              }
              tone={totals.overBudgetCount > 0 ? 'warn' : 'good'}
            />
          ) : (
            <Stat label="Left to spend in budgets" value="—" hint="No budget set yet" />
          )}
        </section>

        <WeeklyDigest refreshToken={summary?.generatedAt} />

        <section>
          <BlockHeading note="One cell per day. Click a day for what went where.">
            The month at a glance
          </BlockHeading>
          {/* Fetches its own month, so navigating to October does not refetch the whole
              dashboard. `summary.generatedAt` changes on every dashboard load, which is
              what makes a spend recorded in another tab show up in the grid too. */}
          <SpendCalendar refreshToken={summary?.generatedAt} />
        </section>

        {/* Renders nothing when the server reports no INTERNAL_API_TOKEN — a question box
            that cannot work is worse than none, since the user blames their question. */}
        <AssistantPanel />

        <DetectedSubscriptions refreshToken={summary?.generatedAt} />

        <section>
          <BlockHeading note="Cash, or anything your bank did not text you about.">
            Add a spend
          </BlockHeading>
          <AddTransactionForm categories={categories} onAdded={() => load({ fresh: true })} />
        </section>

        <section>
          <BlockHeading note="A cap per category, filled automatically by your transactions. Each one is its own pot — spare money in one does not cover another.">
            Budgets
          </BlockHeading>
          {budgets.length === 0 ? (
            <p className="mb-3 text-sm text-ink-soft">
              No budgets yet. Create one and it will track itself from your transactions.
            </p>
          ) : (
            <ul className="mb-3 space-y-3">
              {budgets.map((b) => (
                <BudgetListItem
                  key={b.id}
                  budget={b}
                  onDelete={() => remove('budgets', b.id, b.categoryName)}
                  onSaved={() => load({ fresh: true })}
                />
              ))}
            </ul>
          )}
          {/* Spend that falls under no budget. This used to be deducted from the
              budget pots, which made it look like budgeted spending and quietly shrank
              the headline — so it is stated here instead of disappearing into it. */}
          {totals.unbudgetedSpend > 0 ? (
            <p className="mb-3 text-sm text-ink-soft">
              {money(totals.unbudgetedSpend)} of this month&apos;s spending is in categories
              with no budget, so none of the bars above cover it.
            </p>
          ) : null}
          <BudgetForm
            categories={categories}
            existing={budgets}
            onSaved={() => load({ fresh: true })}
          />
        </section>

        <section>
          <BlockHeading note="Money you have set aside. Use “Add money” on a goal as you save — it is tracked separately from your spending.">
            Goals
          </BlockHeading>
          {goals.length === 0 ? (
            <p className="mb-3 text-sm text-ink-soft">
              No goals yet. Create one, then put money into it as you save — the bar fills
              as you go.
            </p>
          ) : (
            <ul className="mb-3 space-y-3">
              {goals.map((g) => (
                <GoalListItem
                  key={g.id}
                  goal={g}
                  onDelete={() => remove('goals', g.id, g.title)}
                  onSaved={() => load({ fresh: true })}
                />
              ))}
            </ul>
          )}
          <GoalForm onSaved={() => load({ fresh: true })} />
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
                    <th scope="col">
                      <span className="sr-only">Actions</span>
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
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => removeTransaction(t)}
                            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
                            aria-label={`Delete ${t.merchant || 'Unknown'}, ${money(
                              Math.abs(t.amount)
                            )}`}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <SharePanel />

        <ExportPanel />

        {/* The v1 sidebar is gone with the v1 screens, which left /help and
            /profile/sms-sync routed but unreachable by anything except a typed URL. */}
        <footer className="border-t-[length:var(--border-width)] border-ink pt-4">
          <nav className="flex flex-wrap gap-2">
            <Link to="/profile/sms-sync" className="nb-btn nb-block-flat px-3 py-1 text-xs">
              SMS sync
            </Link>
            <Link to="/help" className="nb-btn nb-block-flat px-3 py-1 text-xs">
              Help
            </Link>
          </nav>
        </footer>
      </main>
    </div>
  );
}
