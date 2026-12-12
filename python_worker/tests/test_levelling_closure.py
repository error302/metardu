"""Regression tests for the levelling_closure worker task.

Level book (start RL 100.000): ΣBS = 2.800, ΣFS = 2.800 and the final RL is
100.000, so a closing RL of 100.000 is a known-answer complete closure.
"""

import asyncio
import sys
from pathlib import Path

import pytest

WORKER_ROOT = Path(__file__).resolve().parents[1]
if str(WORKER_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKER_ROOT))

import main  # noqa: E402

BOOK = [
    {"station": "BM1", "backsight": 1.5},
    {"station": "TP1", "foresight": 1.7},
    {"station": "TP1", "backsight": 1.3},
    {"station": "TP2", "foresight": 1.1},
]

BOOK_WITH_IS = [
    {"station": "BM1", "backsight": 1.5},
    {"station": "IS1", "intermediate": 1.2},
    {"station": "TP1", "foresight": 1.7},
    {"station": "TP1", "backsight": 1.3},
    {"station": "TP2", "foresight": 1.1},
]


def run(params):
    return asyncio.run(main.levelling_closure(params))


def test_complete_closure_passes():
    result = run({"observations": BOOK, "start_rl": 100, "closing_rl": 100, "total_distance_m": 1000})
    assert result["passes"] is True
    assert result["closure_status"] == "acceptable"
    assert result["closure_mm"] == 0
    assert result["tolerance_mm"] == 10
    assert result["not_evaluated_reason"] is None
    assert result["results"][-1]["rl"] == 100


def test_missing_closing_rl_is_not_evaluated():
    result = run({"observations": BOOK, "start_rl": 100, "total_distance_m": 1000})
    assert result["passes"] is None
    assert result["closure_status"] == "not_evaluated"
    assert result["closure_mm"] is None
    assert result["not_evaluated_reason"]


def test_excessive_closure_fails():
    result = run({"observations": BOOK, "start_rl": 100, "closing_rl": 100.05, "total_distance_m": 1000})
    assert result["passes"] is False
    assert result["closure_status"] == "excessive"
    assert result["closure_mm"] == pytest.approx(50)


def test_intermediate_sight_does_not_alter_closure():
    without_is = run({"observations": BOOK, "start_rl": 100, "closing_rl": 100, "total_distance_m": 1000})
    with_is = run({"observations": BOOK_WITH_IS, "start_rl": 100, "closing_rl": 100, "total_distance_m": 1000})

    # An IS is reduced from the instrument height but is not a turning point.
    assert with_is["results"][1]["rl"] == pytest.approx(100.3)
    turning_point = with_is["results"][2]
    assert turning_point["station"] == "TP1"
    assert turning_point["rl"] == pytest.approx(99.8) 

    assert with_is["closure_mm"] == without_is["closure_mm"]
    assert with_is["passes"] is True
    assert with_is["sums"]["sum_bs"] == without_is["sums"]["sum_bs"]
    assert with_is["sums"]["sum_fs"] == without_is["sums"]["sum_fs"]
    # The IS contributes to rise/fall but not to ΣBS − ΣFS.
    assert with_is["sums"]["check_bs_minus_fs"] == without_is["sums"]["check_bs_minus_fs"]
    assert with_is["sums"]["arithmetic_agree"] is True


def test_missing_readings_stay_explicit():
    result = run({"observations": [{"station": "BM1", "backsight": 1.5}, {"station": "X"}],
                  "start_rl": 100, "total_distance_m": 1000})
    assert result["results"][1]["bs"] is None
    assert result["results"][1]["is"] is None
    assert result["results"][1]["fs"] is None


def test_foresight_without_instrument_height_is_not_evaluated():
    result = run({"observations": [{"station": "X", "foresight": 1.2}],
                  "start_rl": 100, "closing_rl": 100, "total_distance_m": 1000})
    assert result["passes"] is None
    assert result["closure_status"] == "not_evaluated"
    assert result["closure_mm"] is None
