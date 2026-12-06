// A printable statement for one month — and the app's PDF story.
//
// No PDF library anywhere. The browser's print dialog has "Save as PDF" on every
// platform this app runs on, and it produces a better file than a server-side
// renderer would: real text, selectable and searchable, at the system's own page size.
// What this page has to do is be worth printing, which means a print stylesheet that
// drops the chrome rather than photographing the screen.
//
// Shared with the public share link (SharedReportPage) via ReportBody, so a report
// shown to a parent and a report printed by the student are literally the same
// component. Two renderers of one statement is how they come to disagree.

import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../api/axios';
import ReportBody from '../components/ReportBody';
import ThemeToggle from '../components/ThemeToggle';
import { downloadFromApi } from '../utils/downloadFile';

export default function MonthReportPage() {
  const { month } = useParams();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/export/month?month=${encodeURIComponent(month)}`);
      setReport(res.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not build that statement.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="min-h-screen">
      {/* `nb-no-print` strips this whole bar from the printed page. */}
      <header className="nb-no-print border-b-[length:var(--border-width-thick)] border-ink bg-paper-raised">
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/dashboard" className="font-display text-lg uppercase tracking-tight">
            ← AllowanceAI
          </Link>
          <div className="flex flex-wrap gap-2">
            <ThemeToggle />
            <button type="button" onClick={() => window.print()} className="nb-btn nb-btn-primary text-sm">
              Print / Save as PDF
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFromApi(
                  `/export/transactions.csv?month=${month}`,
                  `allowanceai-${month}.csv`
                ).catch(() => setError('Could not download that CSV.'))
              }
              className="nb-btn text-sm"
            >
              CSV
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[760px] px-4 py-8">
        {loading ? (
          <p className="text-sm text-ink-soft">Building your statement…</p>
        ) : error ? (
          <div className="nb-block p-4" style={{ background: 'var(--color-acc-coral)' }}>
            <p className="font-display text-sm uppercase">Could not load</p>
            <p className="mt-1 text-sm">{error}</p>
          </div>
        ) : (
          <ReportBody report={report} />
        )}
      </main>
    </div>
  );
}
