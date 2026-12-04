"""The DSN that Prisma and psycopg have to share.

One DATABASE_URL serves the Node API (Prisma) and this service (psycopg), and
DEPLOYMENT.md tells the operator to use Supabase's transaction-pooler URL, which ends
`?pgbouncer=true`. libpq rejects any parameter it does not recognise, so without the
normalisation below psycopg fails before it dials — which is exactly how the deployed
assistant came to answer 502 on every question on 2026-12-04.
"""

from __future__ import annotations

import pytest
from psycopg import conninfo

from rag.settings import is_transaction_pooler, normalise_dsn

SUPABASE_TXN = (
    "postgresql://postgres.abc:secret@aws-0-ap-northeast-2.pooler.supabase.com"
    ":6543/postgres?pgbouncer=true"
)
SUPABASE_SESSION = (
    "postgresql://postgres.abc:secret@aws-0-ap-northeast-2.pooler.supabase.com"
    ":5432/postgres"
)


def test_the_real_supabase_url_is_rejected_by_libpq_before_normalisation():
    """The negative control for the whole module: if this ever stops raising, the
    normalisation below is no longer load-bearing and can go."""
    with pytest.raises(Exception, match="pgbouncer"):
        conninfo.conninfo_to_dict(SUPABASE_TXN)


@pytest.mark.parametrize("dsn", [SUPABASE_TXN, SUPABASE_SESSION])
def test_normalised_dsn_is_accepted_by_libpq(dsn):
    conninfo.conninfo_to_dict(normalise_dsn(dsn))


def test_normalisation_keeps_everything_that_identifies_the_database():
    out = normalise_dsn(SUPABASE_TXN)
    assert "pgbouncer" not in out
    for part in ("postgres.abc", "secret", "pooler.supabase.com", "6543", "/postgres"):
        assert part in out, part


def test_parameters_libpq_does_understand_survive():
    dsn = normalise_dsn(
        "postgresql://u:p@h:5432/db?sslmode=require&pgbouncer=true&connect_timeout=10"
    )
    parsed = conninfo.conninfo_to_dict(dsn)
    assert parsed["sslmode"] == "require"
    assert parsed["connect_timeout"] == "10"


def test_a_dsn_with_no_query_string_is_untouched():
    assert normalise_dsn(SUPABASE_SESSION) == SUPABASE_SESSION


@pytest.mark.parametrize(
    "dsn,expected",
    [
        (SUPABASE_TXN, True),            # port 6543 and an explicit pgbouncer flag
        (SUPABASE_SESSION, False),       # 5432 session pooler keeps prepared statements
        ("postgresql://u:p@h:6543/db", True),
        ("postgresql://u:p@h:5432/db?pgbouncer=true", True),
        ("postgresql://allowance:x@127.0.0.1:5433/allowanceai", False),
    ],
)
def test_transaction_pooler_detection(dsn, expected):
    """Drives whether prepared statements are disabled. Getting it wrong the permissive
    way yields an intermittent `prepared statement "_pg3_0" does not exist` — the kind
    that passes a smoke test and fails during a demo."""
    assert is_transaction_pooler(dsn) is expected
