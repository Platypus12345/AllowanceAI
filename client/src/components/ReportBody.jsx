// The statement itself: totals, a category breakdown, and every transaction.
//
// One component, three callers — the printable page, the public share link, and
// whatever prints it. That is deliberate: a statement a student prints and the same
// statement their parent opens from a link must be the same document, and the only
// way to guarantee that is for there to be one of it.
//
// No chart. A category breakdown of six rows is a table that happens to have
// percentages in it; a pie chart of the same six numbers is harder to read, impossible
// to check against the total, and does not survive being printed in black and white.

import { money } from '../utils/money';

function monthLabel(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
  if (!match) return value || '';
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)).toLocaleDateString(
    'en-IN',
    { month: 'long', year: 'numeric', timeZone: 'UTC' }
  );
}

export default function ReportBody({ report, heading }) {
  if (!report) return null;

  // null means "this report does not include transactions" (a summary-detail share
  // link); an empty array means "this month had none". Rendering both as an empty
  // list would tell a visitor the student spent nothing, which is a different and
  // false claim.
  const txnsWithheld = report.transactions === null || report.transactions === undefined;
  const txns = report.transactions || [];
  const byCategory = report.byCategory || [];

  return (
    <article className="nb-report">
      <header className="mb-6">
        <h1 className="text-3xl uppercase tracking-tight">{heading || 'Spend report'}</h1>
        <p className="mt-1 font-display text-lg uppercase tracking-tight">
          {monthLabel(report.month)}
        </p>
      </header>

      <section className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="nb-block nb-block-flat p-4">
          <p className="font-display text-2xl leading-none">{money(report.spend)}</p>
          <p className="nb-label mt-2 mb-0">Spent</p>
        </div>
        <div className="nb-block nb-block-flat p-4">
          <p className="font-display text-2xl leading-none">{money(report.credits)}</p>
          <p className="nb-label mt-2 mb-0">Money in</p>
        </div>
        <div className="nb-block nb-block-flat p-4">
          <p className="font-display text-2xl leading-none">{report.transactionCount}</p>
          <p className="nb-label mt-2 mb-0">Transactions</p>
        </div>
      </section>

      {byCategory.length > 0 ? (
        <section className="mb-6">
          <h2 className="text-xl uppercase tracking-tight">Where it went</h2>
          <hr className="nb-rule mt-2 mb-3" />
          <table className="nb-table">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col" className="text-right">Amount</th>
                <th scope="col" className="text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {byCategory.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <td className="whitespace-nowrap text-right font-mono">{money(c.amount)}</td>
                  <td className="whitespace-nowrap text-right font-mono">{c.percent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section>
        <h2 className="text-xl uppercase tracking-tight">Every transaction</h2>
        <hr className="nb-rule mt-2 mb-3" />
        {txnsWithheld ? (
          <p className="text-sm text-ink-soft">
            This report shows totals and categories only. Individual merchants are not
            included.
          </p>
        ) : txns.length === 0 ? (
          <p className="text-sm text-ink-soft">Nothing recorded in this month.</p>
        ) : (
          <table className="nb-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Merchant</th>
                <th scope="col">Category</th>
                <th scope="col" className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {txns.map((t) => {
                const isCredit = t.amount < 0;
                return (
                  <tr key={t.id}>
                    <td className="whitespace-nowrap font-mono text-xs">
                      {new Date(t.occurredAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        timeZone: 'UTC',
                      })}
                    </td>
                    <td>{t.merchant || 'Unknown'}</td>
                    <td className="text-sm">{t.categoryName || '—'}</td>
                    <td className="whitespace-nowrap text-right font-mono font-bold">
                      {isCredit ? '+' : '−'}
                      {money(Math.abs(t.amount))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* Stated on the document itself, not just in the UI around it, because this is
          the version that gets printed and handed to someone who cannot see the app.
          A statement that silently omitted rows would be worse than one that explains
          which rows it omitted and why. */}
      <footer className="mt-6 border-t-[length:var(--border-width)] border-ink pt-3 text-xs text-ink-soft">
        <p>
          Totals exclude {report.duplicatesExcluded || 0} transaction
          {report.duplicatesExcluded === 1 ? '' : 's'} detected as duplicates — the same
          spend recorded twice from two sources.
        </p>
        <p className="mt-1">Generated by AllowanceAI from bank messages and entries made in the app.</p>
      </footer>
    </article>
  );
}
