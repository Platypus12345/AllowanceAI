"""Configuration for the RAG subsystem.

Read from the environment via one place, so no module reaches for os.getenv on its own
and no secret is ever a literal in the source (Rules.md golden rule 1).
"""

from __future__ import annotations

import os
from dataclasses import dataclass

# The local docker-compose Postgres is mapped to host 5433, because a native Postgres
# often already owns 5432 on a dev machine. Only ever a fallback for local runs and CI;
# production supplies DATABASE_URL.
LOCAL_COMPOSE_DSN = "postgresql://allowance:allowance_dev_secret@127.0.0.1:5433/allowanceai"

# Pinned by approved proposal P2 (docs/TechSpec.md 3.1). 384 dimensions, which is what
# documents.embedding is declared as. Changing this means a migration AND a full re-embed
# of every existing row, so it is deliberately not configurable from the environment.
EMBEDDING_MODEL = "BAAI/bge-small-en-v1.5"
EMBEDDING_DIMS = 384

# Reciprocal Rank Fusion constant. 60 is the value from the original RRF paper and the one
# every reference implementation uses; it is here as a named constant rather than a magic
# number in the SQL so the eval can sweep it later if the corpus ever wants something else.
RRF_K = 60


# Query parameters that belong to an ORM rather than to libpq. The project shares one
# DATABASE_URL between Prisma (Node) and psycopg (Python), and DEPLOYMENT.md tells the
# operator to use the Supabase transaction-pooler URL, which ends `?pgbouncer=true`.
# libpq rejects any parameter it does not recognise outright:
#
#   ProgrammingError: invalid URI query parameter: "pgbouncer"
#
# so psycopg fails before it dials. Stripping them is the difference between one env var
# that works for both services and a second, near-identical one that drifts.
_NON_LIBPQ_PARAMS = frozenset({"pgbouncer", "connection_limit", "pool_timeout", "schema"})


def normalise_dsn(url: str) -> str:
    """Drop ORM-only query parameters so libpq will accept the DSN."""
    from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if not parts.query:
        return url

    kept = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
            if k.lower() not in _NON_LIBPQ_PARAMS]
    return urlunsplit(parts._replace(query=urlencode(kept)))


def is_transaction_pooler(url: str) -> bool:
    """Whether this DSN goes through PgBouncer in transaction-pooling mode.

    It matters because psycopg automatically starts using server-side prepared
    statements after a few executions, and under transaction pooling a later execute
    can land on a different server connection that never saw the PREPARE — surfacing as
    an intermittent `prepared statement "_pg3_0" does not exist`. Intermittent, so it
    would pass a smoke test and fail during a demo.
    """
    from urllib.parse import parse_qsl, urlsplit

    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    if any(k.lower() == "pgbouncer" for k, _ in parse_qsl(parts.query or "")):
        return True
    # Supabase: 6543 is the transaction pooler, 5432 the session pooler.
    return parts.port == 6543


@dataclass(frozen=True)
class Settings:
    database_url: str
    llm_api_key: str | None
    llm_base_url: str | None
    llm_model: str
    environment: str

    @property
    def llm_configured(self) -> bool:
        """Whether generation can run at all.

        Retrieval never needs this: embeddings are local and the fusion is SQL. So the
        service stays useful — and testable, and CI-green — with no key present.
        """
        return bool(self.llm_api_key)


def load_settings() -> Settings:
    return Settings(
        database_url=normalise_dsn(os.getenv("DATABASE_URL") or LOCAL_COMPOSE_DSN),
        # OPENROUTER_API_KEY first: it is the swappable-provider path from P6, and an
        # OpenRouter key is what this project actually has configured.
        llm_api_key=os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY") or None,
        llm_base_url=os.getenv("OPENAI_BASE_URL") or None,
        llm_model=os.getenv("OPENAI_MODEL") or "openai/gpt-4o-mini",
        environment=os.getenv("ENVIRONMENT") or "development",
    )
