// Create a savings goal. POST /api/goals (Prisma, v2).
//
// Same gap as BudgetForm: the endpoint and its tests existed from Phase 2, the
// dashboard rendered goals, and nothing in the browser could create one.

import { useState } from 'react';
import api from '../api/axios';

export default function GoalForm({ onSaved }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Give the goal a name.');
      return;
    }
    const target = Number(targetAmount);
    if (!targetAmount || !Number.isFinite(target) || target <= 0) {
      setError('Enter a target greater than zero.');
      return;
    }
    const saved = currentAmount ? Number(currentAmount) : 0;
    if (!Number.isFinite(saved) || saved < 0) {
      setError('Saved so far cannot be negative.');
      return;
    }
    if (saved > target) {
      setError('You have already saved more than the target.');
      return;
    }

    setSaving(true);
    try {
      await api.post('/goals', {
        title: title.trim(),
        targetAmount: target,
        currentAmount: saved,
      });
      setTitle('');
      setTargetAmount('');
      setCurrentAmount('');
      setOpen(false);
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save that goal. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="nb-btn nb-btn-primary">
        + New goal
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="nb-block p-4">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
        <label className="block">
          <span className="nb-label">What for</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New headphones"
            className="nb-input"
          />
        </label>

        <label className="block">
          <span className="nb-label">Target</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={targetAmount}
            onChange={(e) => setTargetAmount(e.target.value)}
            placeholder="6000"
            className="nb-input"
          />
        </label>

        <label className="block">
          <span className="nb-label">Saved so far</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={currentAmount}
            onChange={(e) => setCurrentAmount(e.target.value)}
            placeholder="0"
            className="nb-input"
          />
        </label>

        <button type="submit" disabled={saving} className="nb-btn nb-btn-primary">
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {error ? (
        <p className="mt-3">
          <span className="nb-tag nb-tag-coral">{error}</span>
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setError(null);
        }}
        className="mt-3 text-xs font-bold uppercase tracking-widest underline underline-offset-4"
      >
        Cancel
      </button>
    </form>
  );
}
