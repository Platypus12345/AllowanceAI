// Create a budget. POST /api/budgets (Prisma, v2).
//
// This existed on the server and was tested from the first Phase 2 commit, but there
// was no way to reach it from the browser — the dashboard could display budgets and
// never create one, so a fresh account saw "No budgets yet" with no way out of it.
//
// `period` is sent explicitly rather than relying on the server default, because the
// dashboard's `totals.budgeted` only counts monthly budgets. A weekly budget created
// here would otherwise be invisible in the figure it is supposed to feed.

import { useState } from 'react';
import api from '../api/axios';

export default function BudgetForm({ categories = [], existing = [], onSaved }) {
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // A second budget on the same category double-counts against one spend, so the
  // categories already budgeted are not offered again.
  const takenIds = new Set(existing.map((b) => b.categoryId).filter(Boolean));
  const available = categories.filter((c) => !takenIds.has(c.id));

  async function submit(e) {
    e.preventDefault();
    setError(null);

    const numeric = Number(amount);
    if (!amount || !Number.isFinite(numeric) || numeric <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }

    setSaving(true);
    try {
      await api.post('/budgets', {
        categoryId: categoryId || null,
        amount: numeric,
        period: 'monthly',
      });
      setAmount('');
      setCategoryId('');
      setOpen(false);
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save that budget. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="nb-btn nb-btn-primary">
        + New budget
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="nb-block p-4">
      <div className="grid gap-3 sm:grid-cols-[1.5fr_1fr_auto] sm:items-end">
        <label className="block">
          <span className="nb-label">Category</span>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="nb-input"
          >
            <option value="">Everything (overall budget)</option>
            {available.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="nb-label">Monthly limit</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="4000"
            className="nb-input"
          />
        </label>

        <button type="submit" disabled={saving} className="nb-btn nb-btn-primary">
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {available.length === 0 && categories.length > 0 ? (
        <p className="mt-3 text-xs text-ink-soft">
          Every category already has a budget. This one will apply to everything.
        </p>
      ) : null}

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
