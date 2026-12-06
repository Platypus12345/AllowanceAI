// Share one month, read-only, with someone who has no account.
//
// The real case: showing a parent or guardian where the allowance went without handing
// over the login. Everything here is shaped by the fact that a URL is a bearer
// credential — once sent, it is out of your hands — so the controls are about limiting
// what it exposes and being able to take it back.

import { useCallback, useEffect, useState } from 'react';
import api from '../api/axios';

function recentMonths(count = 6) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    return {
      value: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    };
  });
}

function monthLabel(value) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
  if (!m) return value;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export default function SharePanel() {
  const months = recentMonths();
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState([]);
  const [month, setMonth] = useState(months[0].value);
  const [detail, setDetail] = useState('summary');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // The token is shown exactly once, right after creation. The server stores only its
  // hash, so this is genuinely the only moment the URL exists — which is why it is
  // held in state here rather than re-read from the list below.
  const [justCreated, setJustCreated] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/share');
      setLinks(Array.isArray(res.data) ? res.data : []);
    } catch {
      /* a failed list is not worth an error banner above the create form */
    }
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  async function create() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await api.post('/share', { month, detail });
      setJustCreated({
        url: `${window.location.origin}/shared/${res.data.token}`,
        month: res.data.month,
        detail: res.data.detail,
        expiresAt: res.data.expiresAt,
      });
      load();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not create that link.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id) {
    const ok = window.confirm(
      'Switch this link off?\n\nAnyone who already has the URL will stop being able to open it.'
    );
    if (!ok) return;
    try {
      await api.delete(`/share/${id}`);
      setJustCreated(null);
      load();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not switch that link off.');
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(justCreated.url);
      setCopied(true);
    } catch {
      // Clipboard access is blocked in plenty of contexts. The URL is on screen in a
      // selectable field either way, so this is a convenience failing, not the feature.
      setCopied(false);
    }
  }

  const active = links.filter((l) => l.active);

  return (
    <section>
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-baseline justify-between gap-3 text-left"
        >
          <h2 className="text-xl uppercase tracking-tight">Share a month</h2>
          <span className="text-xs font-bold uppercase tracking-widest underline underline-offset-4">
            {open ? 'Hide' : active.length > 0 ? `${active.length} live` : 'Set up'}
          </span>
        </button>
        <p className="mt-1 text-sm text-ink-soft">
          A read-only link to one month, for someone with no account — a parent, a
          guardian. No login needed to view it.
        </p>
        <hr className="nb-rule mt-2" />
      </div>

      {!open ? null : (
        <>
          <div className="nb-block p-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="block">
                <span className="nb-label">Month</span>
                <select value={month} onChange={(e) => setMonth(e.target.value)} className="nb-input">
                  {months.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="nb-label">How much to show</span>
                <select value={detail} onChange={(e) => setDetail(e.target.value)} className="nb-input">
                  <option value="summary">Totals and categories</option>
                  <option value="full">Everything, including merchants</option>
                </select>
              </label>

              <button type="button" disabled={busy} onClick={create} className="nb-btn nb-btn-primary">
                {busy ? 'Creating…' : 'Create link'}
              </button>
            </div>

            {/* The consequence of each choice, stated where the choice is made. */}
            <p className="mt-3 text-xs text-ink-soft">
              {detail === 'summary'
                ? 'They will see how much you spent and on what kinds of thing — not where, or on what.'
                : 'They will see every transaction, including the name of each shop and merchant.'}{' '}
              The link covers {monthLabel(month)} only and stops working after 30 days.
            </p>

            {error ? (
              <p className="mt-3">
                <span className="nb-tag nb-tag-coral">{error}</span>
              </p>
            ) : null}
          </div>

          {justCreated ? (
            <div className="nb-block nb-block-focal mt-3 p-4">
              <p className="nb-label mb-2">Your link — copy it now</p>
              <input
                readOnly
                value={justCreated.url}
                onFocus={(e) => e.target.select()}
                className="nb-input font-mono text-xs"
                aria-label="Shareable report link"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={copy} className="nb-btn text-sm">
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <a href={justCreated.url} target="_blank" rel="noreferrer" className="nb-btn text-sm">
                  Preview
                </a>
              </div>
              {/* Not a dark pattern, a fact about the design: the server stores a hash,
                  so it genuinely cannot show this URL again. Saying so is what makes
                  "copy it now" a reasonable thing to ask rather than an annoyance. */}
              <p className="mt-2 text-xs">
                This is the only time this URL is shown. It is not stored anywhere we can
                read it back — if you lose it, switch it off and make a new one.
              </p>
            </div>
          ) : null}

          {links.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {links.map((l) => (
                <li key={l.id} className="nb-block nb-block-flat flex flex-wrap items-center justify-between gap-2 p-3">
                  <span>
                    <span className="font-display uppercase">{monthLabel(l.month)}</span>{' '}
                    <span className="nb-tag">
                      {l.detail === 'full' ? 'with merchants' : 'totals only'}
                    </span>{' '}
                    {l.active ? (
                      <span className="nb-tag nb-tag-teal">LIVE</span>
                    ) : (
                      <span className="nb-tag">OFF</span>
                    )}
                    <span className="mt-1 block text-xs text-ink-soft">
                      {/* Opened-how-many-times is the only way the owner can notice a
                          link has travelled further than they meant it to. */}
                      opened {l.viewCount} time{l.viewCount === 1 ? '' : 's'}
                      {l.expiresAt
                        ? ` · ${l.active ? 'until' : 'expired'} ${new Date(l.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                        : ''}
                    </span>
                  </span>
                  {l.active ? (
                    <button
                      type="button"
                      onClick={() => revoke(l.id)}
                      className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
                    >
                      Switch off
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}
