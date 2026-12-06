// One savings goal, with the two things you actually do to a goal: put money in, and
// change what you are aiming at.
//
// Before this, a goal was created once and then frozen — the list rendered a title, a
// bar and a "Del" button, so the only way to record "I saved another ₹500" was to
// delete the goal and recreate it with a higher starting amount. A savings goal you
// cannot pay into is a label, not a feature.
//
// Two deliberate decisions:
//
//  * "Add money" posts to /goals/:id/contribute, which adds in the database. It is not
//    PUT { currentAmount: total }, because that is a read-modify-write: the phone and
//    the browser both adding ₹500 to a ₹1,000 goal would leave ₹1,500, not ₹2,000.
//  * Setting money aside does NOT record a spend. The server does not write a
//    transaction, and this component says so in as many words — otherwise the obvious
//    reading of "I moved ₹2,000 into my goal" is that the dashboard's "spent this
//    month" should have gone up by ₹2,000, and it deliberately does not.

import { useState } from 'react';
import api from '../api/axios';
import Meter from './Meter';
import { money } from '../utils/money';

export default function GoalListItem({ goal, onDelete, onSaved }) {
  const [panel, setPanel] = useState(null); // null | 'contribute' | 'edit'
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState(goal.title || '');
  const [target, setTarget] = useState(String(goal.targetAmount ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);

  const current = Number(goal.currentAmount) || 0;
  const targetNum = Number(goal.targetAmount) || 0;
  const left = Math.max(0, targetNum - current);
  const reached = current >= targetNum && targetNum > 0;

  function openPanel(which) {
    setError(null);
    setNote(null);
    setAmount('');
    setTitle(goal.title || '');
    setTarget(String(goal.targetAmount ?? ''));
    setPanel((p) => (p === which ? null : which));
  }

  async function move(sign) {
    const numeric = Number(amount);
    if (!amount || !Number.isFinite(numeric) || numeric <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const { data } = await api.post(`/goals/${goal.id}/contribute`, {
        amount: sign * numeric,
      });
      setAmount('');
      // The server clamps a withdrawal at zero rather than letting a goal owe money.
      // If that happened, saying so is the difference between a trustworthy number and
      // one the user has to reverse-engineer.
      if (data?.clamped) {
        setNote(
          `Only ${money(Math.abs(data.applied))} was in the goal, so it is now empty.`
        );
      }
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not move that money.');
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(e) {
    e.preventDefault();
    const nextTitle = title.trim();
    const nextTarget = Number(target);
    if (!nextTitle) {
      setError('Give the goal a name.');
      return;
    }
    if (!target || !Number.isFinite(nextTarget) || nextTarget <= 0) {
      setError('Enter a target greater than zero.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.put(`/goals/${goal.id}`, { title: nextTitle, targetAmount: nextTarget });
      setPanel(null);
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save that goal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="nb-block p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display uppercase">{goal.title}</span>
        <span className="flex items-center gap-3">
          <span className="font-mono text-sm">
            {money(goal.currentAmount)} / {money(goal.targetAmount)}
          </span>
          <button
            type="button"
            onClick={() => openPanel('edit')}
            /* Contains the visible "Edit" — see the same note in BudgetListItem. */
            aria-label={`Edit the goal ${goal.title}`}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete the goal ${goal.title}`}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            Del
          </button>
        </span>
      </div>

      <div className="mt-3">
        <Meter percent={goal.percent} over={false} />
      </div>

      {/* "x% saved" alone never told the user the thing they want to know, which is how
          much more it takes. Both are here, and a reached goal says so outright rather
          than leaving "100%" to be interpreted. */}
      <p className="mt-2 text-xs text-ink-soft">
        {reached ? (
          <span className="nb-tag nb-tag-teal">TARGET REACHED</span>
        ) : (
          <>
            {goal.percent}% saved · {money(left)} to go
          </>
        )}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => openPanel('contribute')}
          className="nb-btn nb-btn-primary px-3 py-1 text-xs"
        >
          {panel === 'contribute' ? 'Close' : '+ Add money'}
        </button>
      </div>

      {panel === 'contribute' ? (
        <div className="mt-3 border-t-[length:var(--border-width-thin)] border-ink pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="nb-label">Amount</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="500"
                className="nb-input w-32"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => move(1)}
              className="nb-btn nb-btn-primary text-sm"
            >
              {busy ? 'Working…' : 'Put in'}
            </button>
            {/* Taking money back out is the same operation with the sign flipped. A
                goal you can only pay into is a trap — people raid their savings, and an
                app that cannot record that stops matching reality on the first raid. */}
            <button type="button" disabled={busy || current <= 0} onClick={() => move(-1)} className="nb-btn text-sm">
              Take out
            </button>
          </div>

          {/* Stated here, not in the help page, because this is the moment the wrong
              assumption forms. */}
          <p className="mt-2 text-xs text-ink-soft">
            This records money you have set aside. It is not counted as spending, so your
            month total and your budgets do not change.
          </p>

          {left > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {[100, 500, 1000].filter((v) => v <= Math.max(left, 100)).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(String(v))}
                  className="nb-tag"
                >
                  {money(v)}
                </button>
              ))}
              {/* Only offered once the goal is nearly there. On a ₹10,00,000 car at
                  ₹200 saved, a "finish it" button for ₹9,99,800 is not a shortcut
                  anyone would press — it is noise next to the amounts that are real. */}
              {Number(goal.percent) >= 75 ? (
                <button type="button" onClick={() => setAmount(String(left))} className="nb-tag nb-tag-yellow">
                  Finish it · {money(left)}
                </button>
              ) : null}
            </div>
          ) : null}

          {note ? <p className="mt-2 text-xs text-ink-soft">{note}</p> : null}
          {error ? (
            <p className="mt-2">
              <span className="nb-tag nb-tag-coral">{error}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      {panel === 'edit' ? (
        <form onSubmit={saveEdit} className="mt-3 border-t-[length:var(--border-width-thin)] border-ink pt-3">
          <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <label className="block">
              <span className="nb-label">What for</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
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
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="nb-input"
              />
            </label>
            <button type="submit" disabled={busy} className="nb-btn nb-btn-primary text-sm">
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
          {/* The amount saved is not editable here on purpose: it is changed by putting
              money in or taking it out, which is a movement with a reason, not a typo
              to correct. Editing the total directly is how two devices lose a payment. */}
          <p className="mt-2 text-xs text-ink-soft">
            {money(current)} is already saved. Use “Add money” to change that.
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
