"""Postgres access for the RAG subsystem.

A small connection pool rather than a connection per request: Supabase's pooler and the
Render free tier both have low connection ceilings, and the Node API is already holding
some of them through Prisma.
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Iterator

from psycopg_pool import ConnectionPool
from psycopg.rows import dict_row

from .settings import is_transaction_pooler, load_settings

_pool: ConnectionPool | None = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        dsn = load_settings().database_url
        kwargs = {"row_factory": dict_row}

        # Behind PgBouncer's transaction pooling, psycopg's automatic server-side
        # prepared statements break: it prepares on one server connection and a later
        # execute can land on another that never saw the PREPARE. The symptom is an
        # intermittent `prepared statement "_pg3_0" does not exist` — intermittent
        # enough to pass a smoke test and fail during a demo. None disables them.
        if is_transaction_pooler(os.getenv("DATABASE_URL") or ""):
            kwargs["prepare_threshold"] = None

        # min_size=0 so importing this module never opens a socket — tests and `--help`
        # must not require a database. open=False + open() keeps psycopg 3.2 from warning
        # about implicit pool opening.
        _pool = ConnectionPool(dsn, min_size=0, max_size=4, kwargs=kwargs, open=False)
        _pool.open()
    return _pool


@contextmanager
def transaction() -> Iterator:
    """A cursor inside a transaction.

    Retrieval needs a real transaction, not autocommit: `SET LOCAL hnsw.iterative_scan`
    only takes effect within one, and SET LOCAL is the right scope precisely because it
    reverts when the transaction ends rather than leaking onto the next borrower of this
    pooled connection.
    """
    with get_pool().connection() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                yield cur


def describe_target() -> str:
    """host:port/dbname of the configured DSN, with no credentials in it.

    Safe to return from an unauthenticated health endpoint, and the single most
    useful thing to see when a deploy is pointed at the wrong database.
    """
    from urllib.parse import urlparse

    try:
        u = urlparse(load_settings().database_url)
        return f"{u.hostname or '?'}:{u.port or 5432}{u.path or ''}"
    except Exception:
        return "unparseable DSN"


def check() -> tuple[bool, str]:
    """Can we actually reach the database, and is the schema the one we expect?

    `SELECT 1` alone is not enough: the service can reach a database and still be
    useless if the hybrid-search migration never ran there. So this also asserts the
    generated column retrieval depends on, which is exactly the failure that would
    otherwise surface as an opaque 500 on the first question asked.
    """
    try:
        with transaction() as cur:
            cur.execute(
                """
                SELECT EXISTS (
                  SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'documents' AND column_name = 'chunk_tsv'
                ) AS ok
                """
            )
            if not cur.fetchone()["ok"]:
                return False, "connected, but documents.chunk_tsv is missing — run prisma migrate deploy"
        return True, "available"
    except Exception as exc:  # noqa: BLE001 - the reason is the whole point here
        return False, f"{type(exc).__name__}: {exc}"


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None
