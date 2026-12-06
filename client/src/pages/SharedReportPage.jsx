// What someone who is NOT a user sees when they open a shared link.
//
// Two things make this page different from every other page in the app, and both are
// deliberate:
//
//  1. It is outside ProtectedRoute. A parent opening this has no account and must
//     never be asked for one.
//  2. It does NOT use the shared axios instance. That instance attaches a JWT and,
//     on a 401, wipes localStorage and redirects to /login — so a revoked link would
//     bounce a logged-out visitor to a login screen for an app they do not use, and
//     would log out a user who happened to be signed in on the same browser. A bare
//     fetch has none of that behaviour.

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import ReportBody from '../components/ReportBody';
import ThemeToggle from '../components/ThemeToggle';

const API_BASE = `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api`;

export default function SharedReportPage() {
  const { token } = useParams();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/public/report/${encodeURIComponent(token)}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error || 'This link is no longer available.');
        return;
      }
      setReport(body);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="min-h-screen">
      <header className="nb-no-print border-b-[length:var(--border-width-thick)] border-ink bg-paper-raised">
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="font-display text-lg uppercase tracking-tight">AllowanceAI</span>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <span className="nb-tag">SHARED · READ ONLY</span>
            {report ? (
              <button type="button" onClick={() => window.print()} className="nb-btn text-sm">
                Print
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[760px] px-4 py-8">
        {loading ? (
          <p className="text-sm text-ink-soft">Loading…</p>
        ) : error ? (
          <div className="nb-block p-6">
            <h1 className="text-2xl uppercase tracking-tight">Link unavailable</h1>
            {/* No account, no "log in to see this", no hint about whether the link was
                ever real. Someone who was sent a dead link needs one fact and an
                action, and the action is to ask the person who sent it. */}
            <p className="mt-2 text-sm">{error}</p>
            <p className="mt-2 text-sm text-ink-soft">
              Shared reports expire, and the person who shared this one can switch it
              off at any time. Ask them for a new link.
            </p>
          </div>
        ) : (
          <>
            <ReportBody report={report} heading="Shared spend report" />
            <p className="nb-no-print mt-6 text-xs text-ink-soft">
              You are viewing a read-only report that someone chose to share. It covers
              one month only, it cannot be edited, and it gives no access to their
              account.
              {report?.expiresAt
                ? ` This link stops working on ${new Date(report.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.`
                : ''}
            </p>
          </>
        )}
      </main>
    </div>
  );
}
