// Safety score + safe-to-spend — the Phase 3 dashboard metrics, and the dashboard's
// single accent-filled focal block (docs/Design.md §1).
//
// Reads the `health` block that GET /api/dashboard/summary now returns. All the
// arithmetic lives in server/services/spendingHealth.js; this file renders it and does
// not recompute anything, so the browser and the API can never disagree about what is
// safe to spend.
//
// Three states, and the third is the interesting one:
//   * scored      — an allowance or monthly budget exists, so there is a real figure
//   * exhausted   — the budget is gone; shown as its own state, never as "safe"
//   * no basis    — nobody has said what there is to spend, so nothing is scored and
//                   the card asks for an allowance instead of inventing a verdict
// A fourth possibility is handled too: an older API that returns no `health` key at all,
// in which case the card renders nothing rather than throwing on undefined.

import { useState } from 'react';
import api from '../api/axios';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function money(value) {
  return inr.format(Number(value) || 0);
}

// Matches the status bands in server/services/spendingHealth.js. `status` is about
// TODAY'S PACE, so this tag is only ever applied to today's figures.
//
// Everything inside the focal block sits on --acc-yellow, where only ink passes
// contrast (Design.md §6). So the verdict is carried by a bordered sticker-tag's FILL
// rather than by coloured text, which would otherwise be teal-on-yellow and unreadable.
const STATUS_TAG = {
  safe: 'nb-tag-teal',
  moderate: '',
  tight: 'nb-tag-yellow',
  danger: 'nb-tag-coral',
};

const SCORE_CELLS = 10;

// The score meter is filled by the SCORE, not by the status, and this is deliberate.
//
// The two numbers answer different questions: `safetyScore` is how much of the month's
// money survives, and `status` is whether today's pace is sustainable. They legitimately
// disagree — spending 2,144 in one day on a 12,000 allowance leaves 82% of the month
// intact while being 152% of today's safe rate. Both figures are right.
//
// Showing an 82 as "danger" because today was heavy made the card read as a contradiction
// (observed in an end-to-end run before this was changed). So the meter tracks the score
// it displays, today's pace gets its own clearly-labelled tag, and the card states in
// words that they measure different things.
//
// Ten discrete cells rather than a ring: the score is built from thresholds, and a smooth
// arc would overstate its precision (Design.md §2).
function ScoreMeter({ score }) {
  const filled = Math.round((Math.max(0, Math.min(100, score)) / 100) * SCORE_CELLS);
  return (
    <div
      className="nb-score"
      role="meter"
      aria-valuenow={score}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${score}% of this month's money still intact`}
    >
      {Array.from({ length: SCORE_CELLS }, (_, i) => (
        <div
          key={i}
          className="nb-score-cell"
          style={{ background: i < filled ? 'var(--color-ink)' : 'var(--color-paper-raised)' }}
        />
      ))}
    </div>
  );
}

/**
 * The one place the allowance is written.
 *
 * Used both for the first-run prompt (no allowance, no budget — nothing to divide) and
 * for changing it later. Deliberately one component: a separate "edit" form would be a
 * second copy of the same validation and the same endpoint, free to drift from this one.
 */
function AllowanceForm({ current, onSaved, onCancel, compact = false }) {
  const [value, setValue] = useState(current != null ? String(current) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.put('/auth/me/allowance', { allowance: amount });
      if (current == null) setValue('');
      onSaved();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save that. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const form = (
    <>
      <form onSubmit={submit} className="mt-4 flex flex-wrap items-start gap-2">
        <label className="sr-only" htmlFor="allowance-input">
          Monthly allowance in rupees
        </label>
        <input
          id="allowance-input"
          type="number"
          inputMode="decimal"
          min="1"
          step="any"
          placeholder="e.g. 8000"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="nb-input w-40"
          autoFocus={compact}
        />
        <button type="submit" disabled={saving} className="nb-btn">
          {saving ? 'Saving…' : current == null ? 'Set allowance' : 'Save'}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="nb-btn">
            Cancel
          </button>
        ) : null}
      </form>
      {error ? (
        <p className="mt-3">
          <span className="nb-tag nb-tag-coral">{error}</span>
        </p>
      ) : null}
    </>
  );

  if (compact) return form;

  return (
    <div className="nb-block nb-block-focal p-5">
      <h2 className="text-xl uppercase tracking-tight">How much do you have this month?</h2>
      <p className="mt-2 text-sm">
        Tell us your monthly allowance and we will work out what is safe to spend each day.
        Without it there is nothing to divide, so we would rather ask than guess.
      </p>
      {form}
    </div>
  );
}

/**
 * The plan rate beside the adjusted rate — the fix for a moving goalpost.
 *
 * `safeToSpendPerDay` is recomputed every day from what is left, so a heavy day lowers it
 * and the lower figure is then presented as if it had always been the plan. The user never
 * sees what the day cost: the target simply moves and still looks achievable. The plan rate
 * (budget ÷ days in the month) never moves, so the gap between the two IS the feedback,
 * and it is arithmetic the user already has rather than a new invented number.
 *
 * Symmetrical by design: an underspent week pushes the adjusted rate above the plan rate,
 * which is slack the user earned and should be able to see.
 *
 * Renders nothing against an older API that has no `planRatePerDay`, rather than showing
 * a comparison against 0.
 */
function PaceComparison({ health }) {
  const plan = Number(health.planRatePerDay);
  if (!Number.isFinite(plan) || plan <= 0 || health.exhausted) return null;

  const now = Number(health.safeToSpendPerDay) || 0;
  const delta = now - plan;
  // Under a rupee a day either way is rounding, not a change in pace.
  const flat = Math.abs(delta) < 1;

  return (
    <div className="mt-4 border-t-[length:var(--border-width)] border-ink/30 pt-3">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <span className="text-xs">
          <span className="font-bold uppercase tracking-widest">Planned </span>
          <span className="font-mono">{money(plan)}/day</span>
        </span>
        <span className="text-xs">
          <span className="font-bold uppercase tracking-widest">Now </span>
          <span className="font-mono">{money(now)}/day</span>
        </span>
      </div>
      <p className="mt-1.5 text-xs">
        {flat ? (
          "You're tracking your original plan."
        ) : delta < 0 ? (
          <>
            Spending so far has pulled your daily pace down by{' '}
            <span className="font-bold">{money(Math.abs(delta))}/day</span>.
          </>
        ) : (
          <>
            Spending under your plan has freed up an extra{' '}
            <span className="font-bold">{money(delta)}/day</span>.
          </>
        )}
      </p>
    </div>
  );
}

export default function SpendingHealthCard({ health, onChanged }) {
  const [showWhy, setShowWhy] = useState(false);
  const [editing, setEditing] = useState(false);

  // An API without the health block (an older deploy) renders nothing rather than
  // crashing the whole dashboard on a missing key.
  if (!health) return null;

  if (!health.basis) {
    return <AllowanceForm onSaved={onChanged} />;
  }

  const statusTag = STATUS_TAG[health.status] ?? '';

  // Today has already gone past its share. `safeToSpendToday` is clamped at 0, so leading
  // with it would render a 4,808 overspend and a day that landed exactly on target as the
  // same "₹0" — the clamp is correct as an instruction but it hides the magnitude. When
  // there is an overage the card leads with that number instead, and says so in the label.
  const over = Number(health.overToday) || 0;
  const isOver = over > 0 && !health.exhausted;

  return (
    <div className="nb-block nb-block-focal p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="nb-label mb-0">{isOver ? "Over today's share" : 'Safe to spend today'}</p>
        <span className={`nb-tag ${statusTag}`}>TODAY: {health.statusLabel}</span>
      </div>

      {/* The one hero number on the screen. */}
      <p className="mt-2 font-display text-5xl leading-none tracking-tight sm:text-6xl">
        {isOver ? `− ${money(over)}` : money(health.safeToSpendToday)}
      </p>

      <p className="mt-3 text-sm">
        {health.exhausted ? (
          health.message
        ) : (
          <>
            {money(health.safeToSpendPerDay)}/day for the {health.daysLeft} day
            {health.daysLeft === 1 ? '' : 's'} left · {money(health.remaining)} of{' '}
            {money(health.budget)} remaining
          </>
        )}
      </p>

      <PaceComparison health={health} />

      {health.spentToday > 0 && !health.exhausted ? (
        <p className="mt-1 text-xs">
          {money(health.spentToday)} already spent today · {money(health.avgDailySpend)}/day
          average so far
        </p>
      ) : null}

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="nb-label mb-0">Month still intact</span>
          <span className="font-display text-lg leading-none">{health.safetyScore}%</span>
        </div>
        <div className="mt-2">
          <ScoreMeter score={health.safetyScore} />
        </div>
      </div>

      {/* Said in words, because the meter and the tag can legitimately disagree and a
          user should not have to work out why. */}
      {!health.exhausted &&
      health.safetyScore >= 60 &&
      (health.status === 'tight' || health.status === 'danger') ? (
        <p className="mt-3 text-xs">
          Most of your month is still intact — today was just a heavy day.
        </p>
      ) : null}

      {/* A number a user cannot interrogate is a number they will not trust — and it
          makes the maths reviewable in a demo without opening the source. */}
      <div className="mt-5 border-t-[length:var(--border-width)] border-ink pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="button"
            onClick={() => setShowWhy((v) => !v)}
            aria-expanded={showWhy}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            {showWhy ? 'Hide the maths' : 'Why am I seeing this?'}
          </button>
          {/* Before this existed, an allowance could be set once and never corrected:
              the prompt only appears while there is no basis at all, so a typo'd 1000
              was permanent from the browser. Offered whichever basis is in play — on
              `budgets` there is still no allowance, and saying so is the point. */}
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-expanded={editing}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            {editing
              ? 'Never mind'
              : health.basis === 'allowance'
                ? 'Change allowance'
                : 'Set an allowance'}
          </button>
        </div>

        {editing ? (
          <AllowanceForm
            compact
            current={health.basis === 'allowance' ? health.budget : null}
            onSaved={() => {
              setEditing(false);
              onChanged();
            }}
            onCancel={() => setEditing(false)}
          />
        ) : null}
        {showWhy ? (
          <dl className="mt-3 space-y-1.5 text-xs">
            <div>
              <dt className="inline font-bold">Formula: </dt>
              <dd className="inline">{health.explain.formula}</dd>
            </div>
            <div>
              <dt className="inline font-bold">This month: </dt>
              <dd className="inline font-mono">{health.explain.calculation}</dd>
            </div>
            {health.explain.planCalculation ? (
              <div>
                <dt className="inline font-bold">Original plan: </dt>
                <dd className="inline font-mono">{health.explain.planCalculation}</dd>
              </div>
            ) : null}
            <div>
              <dt className="inline font-bold">Basis: </dt>
              <dd className="inline">{health.explain.basisLabel}</dd>
            </div>
            {health.projectedMonthEndBalance != null ? (
              <div>
                <dt className="inline font-bold">At this pace: </dt>
                <dd className="inline">
                  {health.projectedMonthEndBalance >= 0
                    ? `${money(health.projectedMonthEndBalance)} left at month end`
                    : `${money(Math.abs(health.projectedMonthEndBalance))} short before month end`}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </div>
    </div>
  );
}
