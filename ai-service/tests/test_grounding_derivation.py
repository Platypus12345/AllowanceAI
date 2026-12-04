"""The grounding check must not cry wolf on correct arithmetic.

Reported from production on 2026-12-04. Asked "I will spend 4000 tomorrow so plan a new
budget", the assistant correctly answered that 9,800 - 4,000 leaves 5,800, and the panel
told the user to distrust it, because 5,800 appeared in neither FACTS nor HISTORY.

A warning that fires on right answers is worse than no warning: it trains the reader to
dismiss the one case it exists for.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from rag.graph import AssistantState, answer_is_grounded

FACTS = {
    "known": True,
    "as_of": "2026-12-04T00:00:00+00:00",
    "month": {"start": "2026-12-01T00:00:00+00:00", "end": "2027-01-01T00:00:00+00:00"},
    "spend": {"month": 200.0, "today": 200.0, "transactions": 2},
    "days_left": 28,
    "allowance": 10000.0,
    "remaining": 9800.0,
    "by_category": [],
    "budgets": [],
    "goals": [],
}


# The two transactions the real account actually had when this was reported. Carried in
# the fixture because the ₹100.00 they contribute is a legitimate seed for the answer's
# arithmetic, and leaving them out made an earlier version of these tests pass or fail
# for reasons production would never see.
HISTORY = [
    SimpleNamespace(
        chunk_text="2026-12-04 · debit ₹100.00 · food · Food · source=manual",
        found_by="semantic",
        source_id="t1",
    ),
    SimpleNamespace(
        chunk_text="2026-12-04 · debit ₹100.00 · swiggy · Food · source=manual",
        found_by="semantic",
        source_id="t2",
    ),
]


def state(question: str, retrieved=None) -> AssistantState:
    return AssistantState(
        user_id="u",
        question=question,
        facts=FACTS,
        retrieved=HISTORY if retrieved is None else retrieved,
    )


def test_the_exact_production_answer_is_no_longer_flagged():
    """Negative control: delete `_is_derivable` from answer_is_grounded and this fails."""
    s = state("i will spend 4000 tommrow so plan a new budget for the rest of the month")
    answer = (
        "Your allowance is ₹10,000.00 and you have spent ₹200.00, leaving ₹9,800.00. "
        "If you spend ₹4,000.00 tomorrow you will have ₹5,800.00 left."
    )
    grounded, missing = answer_is_grounded(answer, s)
    assert grounded, f"flagged correct arithmetic: {missing}"


def test_a_per_day_split_of_the_remaining_balance_is_grounded():
    """9,800 over 28 days is 350. The denominator comes from FACTS.days_left, which is
    why that field had to exist before a plan could be asked for at all."""
    s = state("how much can i spend per day for the rest of the month?")
    grounded, missing = answer_is_grounded(
        "That leaves ₹350.00 a day for the 28 days remaining.", s
    )
    assert grounded, missing


@pytest.mark.parametrize(
    "answer,invented",
    [
        ("You spent ₹7,431.00 at Dominos last week.", "7431.00"),
        ("Your rent of ₹18,250.00 is due.", "18250.00"),
    ],
)
def test_a_figure_that_is_simply_invented_is_still_caught(answer, invented):
    """The loosening must not swallow the failure the check exists for. Neither figure
    is one operation away from anything the model was given."""
    grounded, missing = answer_is_grounded(answer, state("what did i spend?", retrieved=[]))
    assert not grounded
    assert invented in missing


def test_two_steps_of_arithmetic_are_still_reported():
    """Deliberately one step, not a search. 9,800 - 4,000 = 5,800 passes; halving that
    again to 2,900 does not, because at two removes a coincidence becomes likely and the
    check stops being evidence of anything."""
    s = state("i will spend 4000 tomorrow, then split what is left between me and my flatmate")
    grounded, missing = answer_is_grounded("You would each get ₹2,900.00.", s)
    assert not grounded
    assert "2900.00" in missing


def test_amounts_the_user_stated_are_grounded_even_though_the_database_never_saw_them():
    """The hypothetical in the question is a legitimate source for the answer's maths."""
    s = state("if i spend 4000 tomorrow what happens")
    grounded, _ = answer_is_grounded("Spending ₹4,000.00 would leave ₹5,800.00.", s)
    assert grounded


# ── shown working ────────────────────────────────────────────────────────────────────────


def test_a_chain_the_answer_shows_and_gets_right_is_trusted_all_the_way_down():
    """The real planning answer from gpt-4o-mini, which derives 5,800 then 207.14 then
    107.14 — two and three steps out from FACTS, each one shown.

    Negative control: delete the `_verified_by_shown_working` line from
    answer_is_grounded and this fails on 207.14."""
    s = state("i will spend 4000 tommrow so plan a new budget for the rest of the month")
    answer = (
        "₹9,800.00 - ₹4,000.00 = ₹5,800.00.\n"
        "With 28 days left: ₹5,800.00 ÷ 28 = ₹207.14 per day.\n"
        "- Food: ₹100.00 per day\n"
        "- Other expenses: ₹107.14 per day"
    )
    grounded, missing = answer_is_grounded(answer, s)
    assert grounded, f"flagged shown, correct working: {missing}"


def test_working_that_is_shown_but_WRONG_is_caught():
    """A failure the old check could not detect at all: the arithmetic is displayed,
    looks authoritative, and does not hold. 9,800 - 4,000 is not 6,800."""
    s = state("i will spend 4000 tomorrow, what is left?")
    grounded, missing = answer_is_grounded(
        "₹9,800.00 - ₹4,000.00 = ₹6,800.00, so you are fine.", s
    )
    assert not grounded
    assert "6800.00" in missing


def test_an_invented_number_cannot_launder_itself_through_a_sum():
    """Both operands must already be trusted, or a model could write
    "7,431.00 + 0 = 7,431.00" and promote its own fabrication."""
    s = state("what did i spend at dominos?")
    grounded, missing = answer_is_grounded(
        "You spent ₹7,431.00 at Dominos. ₹7,431.00 + ₹0.00 = ₹7,431.00.", s
    )
    assert not grounded
    assert "7431.00" in missing
