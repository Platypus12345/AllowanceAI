// Take your money out of the app.
//
// Table stakes for anything holding a person's finances, and the thing that makes it
// safe to try: a user who can export at any time is not locked in.
//
// There is no PDF button because there is no PDF renderer. The printable report uses
// the browser's own print dialog, where "Save as PDF" already lives — a server-side
// PDF library is tens of megabytes of dependency on a free-tier dyno to produce a
// worse version of a thing the OS does natively.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { downloadFromApi } from '../utils/downloadFile';

/** The last 12 months as { value: 'YYYY-MM', label: 'December 2026' }. */
function recentMonths(count = 12) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      value,
      label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    };
  });
}

export default function ExportPanel() {
  const months = recentMonths();
  const [month, setMonth] = useState(months[0].value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function download(scope) {
    setBusy(true);
    setError(null);
    try {
      await downloadFromApi(
        `/export/transactions.csv?month=${scope}`,
        `allowanceai-${scope}.csv`
      );
    } catch (err) {
      setError(err.message || 'Could not build that export.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="mb-3">
        <h2 className="text-xl uppercase tracking-tight">Export</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Your transactions as a spreadsheet, or a printable statement you can save as a
          PDF.
        </p>
        <hr className="nb-rule mt-2" />
      </div>

      <div className="nb-block p-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="nb-label">Month</span>
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="nb-input"
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={busy}
            onClick={() => download(month)}
            className="nb-btn nb-btn-primary text-sm"
          >
            {busy ? 'Building…' : 'Download CSV'}
          </button>

          <Link to={`/report/${month}`} className="nb-btn text-sm">
            Printable statement
          </Link>
        </div>

        <div className="mt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => download('all')}
            className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
          >
            Or download everything, all time
          </button>
        </div>

        {/* Said because the file deliberately contains rows the dashboard does not
            count, and a user reconciling a SUM against the app needs to know why. */}
        <p className="mt-3 text-xs text-ink-soft">
          The CSV includes transactions flagged as duplicates, marked in a “Counted”
          column, so the file matches both your transaction list and your totals.
        </p>

        {error ? (
          <p className="mt-3">
            <span className="nb-tag nb-tag-coral">{error}</span>
          </p>
        ) : null}
      </div>
    </section>
  );
}
