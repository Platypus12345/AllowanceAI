// One budget in the dashboard list, with its limit editable in place.
//
// PUT /api/budgets/:id has existed and been tested since Phase 2, but the only control
// this list ever rendered was "Del". Changing a limit therefore meant deleting the
// budget and making a new one — which throws away its created_at and, more to the point,
// is a destructive action to perform for a non-destructive intent.
//
// The edit is the amount only. Moving a budget to a different category is a different
// operation with a different consequence (the spend it is measured against changes
// entirely), and offering it in the same two-second inline control would make an easy
// slip out of it.

import { useEffect, useRef, useState } from 'react';
import api from '../api/axios';
import Meter from './Meter';
import { money } from '../utils/money';

export default function BudgetListItem({ budget, onDelete, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(String(budget.amount ?? ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing && inputRef.current) inputRef.current.select();
  }, [editing]);

  function open() {
    // Re-seed from the current value every time: a refresh may have changed it since
    // this component mounted, and editing a stale number silently reverts the other one.
    setAmount(String(budget.amount ?? ''));
    setError(null);
    setEditing(true);
  }

  async function save(e) {
    e.preventDefault();
    const numeric = Number(amount);
    if (!amount || !Number.isFinite(numeric) || numeric <= 0) {
      setError('Enter a limit greater than zero.');
      return;
    }
    if (numeric === Number(budget.amount)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.put(`/budgets/${budget.id}`, { amount: numeric });
      setEditing(false);
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save that limit.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="nb-block p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display uppercase">{budget.categoryName}</span>
        <span className="flex items-center gap-3">
          <span className="font-mono text-sm">
            {money(budget.spent)} / {money(budget.amount)}
          </span>
          <button
            type="button"
            onClick={open}
            /* The accessible name must contain the visible word "Edit" (WCAG 2.5.3):
               a label that reads "Change the Food limit" silently breaks voice control,
               because saying "click Edit" then matches nothing on the page. */
            aria-label={`Edit the ${budget.categoryName} budget limit`}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete the ${budget.categoryName} budget`}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            Del
          </button>
        </span>
      </div>

      <div className="mt-3">
        <Meter percent={budget.percentUsed} over={budget.overBudget} />
      </div>

      <p className="mt-2 text-xs">
        {budget.overBudget ? (
          <span className="nb-tag nb-tag-coral">OVER BY {money(Math.abs(budget.remaining))}</span>
        ) : (
          <span className="text-ink-soft">
            {money(budget.remaining)} left · {budget.percentUsed}% used
          </span>
        )}
      </p>

      {editing ? (
        <form onSubmit={save} className="mt-3 border-t-[length:var(--border-width-thin)] border-ink pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="nb-label">New monthly limit</span>
              <input
                ref={inputRef}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="nb-input w-36"
              />
            </label>
            <button type="submit" disabled={saving} className="nb-btn nb-btn-primary text-sm">
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
              className="nb-btn text-sm"
            >
              Cancel
            </button>
          </div>
          {/* Changing the limit does not change what has been spent, so the bar can jump
              straight into the red. Saying so first beats the user discovering it. */}
          <p className="mt-2 text-xs text-ink-soft">
            {money(budget.spent)} is already spent this month against this budget.
          </p>
          {error ? (
            <p className="mt-2">
              <span className="nb-tag nb-tag-coral">{error}</span>
            </p>
          ) : null}
        </form>
      ) : null}
    </li>
  );
}
