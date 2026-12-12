"""Cross-implementation parity for the level book.

The same fixture is asserted against the TypeScript canonical reduction
(`riseAndFall` in `src/lib/engine/leveling.ts`) in
`src/lib/engine/__tests__/canonicalConsolidation.test.ts`. Keeping the values
here locks the worker and the client engine to one numeric answer.

Fixture: start RL 100.000, staff readings BS 1.500, FS 1.700, BS 1.300,
FS 1.100. ΣBS = ΣFS = 2.800 and the final RL returns to 100.000.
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


def run(params):
    return asyncio.run(main.levelling_closure(params))


def test_matches_typescript_canonical_fixture():
    result = run({"observations": BOOK, "start_rl": 100, "closing_rl": 100, "total_distance_m": 1000})

    # Reduced levels, in order, are the same sequence the TS engine produces.
    assert [row["rl"] for row in result["results"]] == [100, 99.8, 99.8, 100]
    # Rise/fall on the two foresight rows.
    assert result["results"][1]["fall"] == pytest.approx(0.2)
    assert result["results"][3]["rise"] == pytest.approx(0.2)

    assert result["sums"]["sum_bs"] == pytest.approx(2.8)
    assert result["sums"]["sum_fs"] == pytest.approx(2.8)
    assert result["sums"]["sum_rise"] == pytest.approx(0.2)
    assert result["sums"]["sum_fall"] == pytest.approx(0.2)
    assert result["sums"]["arithmetic_agree"] is True
    assert result["closure_mm"] == 0
    assert result["closure_status"] == "acceptable"
