// The v2 assistant. Asks POST /api/assistant/ask, which proxies to the RAG service.
//
// Three decisions worth knowing about:
//
// 1. The panel hides itself when GET /api/assistant/status says the server has no
//    INTERNAL_API_TOKEN. Offering a question box that cannot work is worse than offering
//    nothing — the user blames their question, not the configuration.
//
// 2. Answers show their citations by default, not behind a toggle. This is an assistant
//    talking about someone's money; a claim they cannot check against their own
//    transactions is not worth much. Each citation is tagged with the arm that retrieved
//    it (keyword / semantic / both), which also happens to make the hybrid retrieval
//    visible rather than a claim in a commit message.
//
// 3. When the server reports an answer as ungrounded — a number appearing in it that was
//    in neither the facts nor the retrieved rows — the panel says so, above the answer,
//    and still shows the answer. Silently hiding it would mean the one case where the
//    model invented a figure is the case the user never hears about.
//
// Styling per docs/Design.md §2: the answer is a block with the standard down-right
// shadow; the question the user asked carries --shadow-hard-left. The shadow direction
// alone says who spoke, which is the one place the global direction rule is broken on
// purpose, because there the flip is carrying information rather than decorating.

import { useCallback, useEffect, useState } from 'react';
import api from '../api/axios';

const SUGGESTIONS = [
  'How much have I spent this month?',
  'What am I spending the most on?',
  'Am I on track with my budget?',
];

const ARM = {
  both: { label: 'KEYWORD + SEMANTIC', cls: 'nb-tag-teal' },
  semantic: { label: 'SEMANTIC', cls: '' },
  keyword: { label: 'KEYWORD', cls: 'nb-tag-yellow' },
};

function CitationList({ citations }) {
  if (!citations?.length) return null;
  return (
    <div className="mt-4 border-t-[length:var(--border-width-thin)] border-ink pt-3">
      <p className="nb-label">Based on these transactions</p>
      <ul className="space-y-2">
        {citations.map((c, i) => {
          const arm = ARM[c.found_by];
          return (
            <li
              key={`${c.source_id || 'row'}-${i}`}
              className="flex flex-wrap items-baseline gap-2"
            >
              <span className="font-mono text-xs">{c.text}</span>
              {c.found_by ? (
                <span className={`nb-tag nb-tag-mono ${arm?.cls ?? ''}`}>
                  {arm?.label ?? c.found_by}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RetrievalDetail({ retrieval }) {
  const [open, setOpen] = useState(false);
  if (!retrieval?.results?.length) return null;

  const byArm = retrieval.by_arm || {};
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="text-xs font-bold uppercase tracking-widest underline underline-offset-4"
      >
        {open ? 'Hide retrieval detail' : 'How were these found?'}
      </button>
      {open ? (
        <div className="mt-3 space-y-3">
          <p className="text-xs">
            Two searches ran over your transactions and their rankings were fused with
            Reciprocal Rank Fusion (k={retrieval.rrf_k}): a semantic vector search and a
            keyword full-text search. {byArm.both || 0} row(s) were found by both,{' '}
            {byArm.semantic_only || 0} by semantic search alone and {byArm.keyword_only || 0} by
            keyword alone.
          </p>
          <div className="overflow-x-auto">
            <table className="nb-table nb-block-flat text-xs">
              <thead>
                <tr>
                  <th scope="col">Score</th>
                  <th scope="col">Semantic</th>
                  <th scope="col">Keyword</th>
                  <th scope="col">Transaction</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {retrieval.results.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">{r.rrf_score?.toFixed(5)}</td>
                    <td className="whitespace-nowrap">{r.dense_rank ?? '—'}</td>
                    <td className="whitespace-nowrap">{r.lexical_rank ?? '—'}</td>
                    <td>{r.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function AssistantPanel() {
  const [configured, setConfigured] = useState(null); // null = still checking
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState(null);
  const [asked, setAsked] = useState(null);
  const [error, setError] = useState(null);
  const [backfill, setBackfill] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .get('/assistant/status')
      .then((res) => {
        if (alive) setConfigured(Boolean(res.data?.configured));
      })
      // A failed status check means the assistant is not usable, which is the same
      // outcome as not configured — so hide, rather than show a broken panel.
      .catch(() => {
        if (alive) setConfigured(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const submit = useCallback(
    async (text) => {
      const q = (text ?? question).trim();
      if (!q || asking) return;
      setAsking(true);
      setError(null);
      setResult(null);
      setAsked(q);
      try {
        const res = await api.post('/assistant/ask', { question: q });
        setResult(res.data);
      } catch (err) {
        setError(
          err.response?.data?.error ||
            'Could not reach the assistant. The AI service may still be waking up.'
        );
      } finally {
        setAsking(false);
      }
    },
    [question, asking]
  );

  const runBackfill = useCallback(async () => {
    setBackfill({ running: true });
    try {
      const res = await api.post('/assistant/reindex');
      setBackfill({ running: false, ...res.data });
    } catch (err) {
      setBackfill({
        running: false,
        error: err.response?.data?.error || 'Could not index your history.',
      });
    }
  }, []);

  // Still checking, or genuinely unavailable: render nothing at all.
  if (configured !== true) return null;

  return (
    <section>
      <div className="mb-3">
        <h2 className="text-xl uppercase tracking-tight">Ask about your money</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Answers come from your own transactions. Totals are read straight from the database,
          never estimated.
        </p>
        <hr className="nb-rule mt-2" />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-wrap gap-2"
      >
        <label className="sr-only" htmlFor="assistant-question">
          Your question
        </label>
        <input
          id="assistant-question"
          type="text"
          maxLength={1000}
          placeholder="How much did I spend on food this month?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="nb-input min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={asking || !question.trim()}
          className="nb-btn nb-btn-primary"
        >
          {asking ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setQuestion(s);
              submit(s);
            }}
            disabled={asking}
            className="nb-btn nb-block-flat px-3 py-1 text-xs"
          >
            {s}
          </button>
        ))}
      </div>

      {error ? (
        <div className="nb-block mt-4 p-3" style={{ background: 'var(--color-acc-coral)' }}>
          <p className="text-sm">{error}</p>
        </div>
      ) : null}

      {/* The question, aligned right with a flipped shadow. */}
      {asked && (asking || result) ? (
        <div className="mt-4 flex justify-end">
          <div className="nb-block nb-block-mine nb-block-flat max-w-[85%] px-3 py-2">
            <p className="text-sm">{asked}</p>
          </div>
        </div>
      ) : null}

      {asking ? (
        <p className="mt-4 text-sm text-ink-soft">
          Searching your transactions…{' '}
          <span className="text-xs">(the first question after a quiet spell is slow)</span>
        </p>
      ) : null}

      {result ? (
        <div className="nb-block mt-4 p-4">
          {/* Shown above the answer, not instead of it. The one case where the model
              invented a figure must not be the case the user never hears about. */}
          {result.grounded === false ? (
            <div
              className="nb-block nb-block-flat mb-3 p-3"
              style={{ background: 'var(--color-acc-coral)' }}
            >
              <p className="nb-label mb-1">Check this one</p>
              <p className="text-xs">
                The answer mentions {result.ungrounded_numbers?.join(', ')}, which did not come
                from your transactions or your totals. Trust the dashboard figures over this.
              </p>
            </div>
          ) : null}

          <p className="whitespace-pre-wrap text-sm">{result.answer}</p>

          {result.notes?.some((n) => n.includes('no indexed history')) ? (
            <div className="nb-block nb-block-flat mt-3 p-3">
              <p className="text-xs">
                None of your transactions are indexed for search yet, so this answer used your
                totals only.
              </p>
              <button
                type="button"
                onClick={runBackfill}
                disabled={backfill?.running}
                className="nb-btn mt-2 px-3 py-1 text-xs"
              >
                {backfill?.running ? 'Indexing…' : 'Index my history'}
              </button>
              {backfill && !backfill.running ? (
                <p className="mt-2 text-xs">
                  {backfill.error ? (
                    <span className="nb-tag nb-tag-coral">{backfill.error}</span>
                  ) : (
                    `Indexed ${backfill.indexed} of ${backfill.transactions} transactions. Ask again.`
                  )}
                </p>
              ) : null}
            </div>
          ) : null}

          <CitationList citations={result.citations} />
          <RetrievalDetail retrieval={result.retrieval} />
        </div>
      ) : null}
    </section>
  );
}
