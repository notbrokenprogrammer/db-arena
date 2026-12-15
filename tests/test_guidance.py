"""Teaching material must match the served archive and the selected scenario."""

import json
from itertools import product
from pathlib import Path

import pytest

from arena import mentor
from arena.catalog import CASES, ORDERS
from arena.guidance import all_guidance, guidance


def read_js(file, name):
    script = (Path(__file__).parents[1] / "docs" / file).read_text(encoding="utf-8")
    return json.loads(script.split(f"window.{name} = ", 1)[1].rstrip(";\n"))


DATA = read_js("data.js", "ARENA")
TASKS = read_js("tasks.js", "TASKS")


def test_lesson_evidence():
    # The first decision must be based on two reads before either team writes.
    serial = DATA["records"]["booking/0/serial"]["events"]
    parallel = DATA["records"]["booking/0/ab"]["events"]
    assert [e["rows"] for e in serial if e["kind"] == "query"] == [[], [[7, "A"]]]
    assert [(e["kind"], e["who"], e["rows"]) for e in parallel[:2]] == [
        ("query", "A", []),
        ("query", "B", []),
    ]
    assert parallel[-1]["rows"] == [[7, "A"], [7, "B"]]
    for order, winner in [("ab", "A"), ("ba", "B")]:
        fixed = DATA["records"][f"booking/2/{order}"]["events"]
        assert fixed[4]["kind"] == "skip" and fixed[4]["sql"].startswith("INSERT")
        assert fixed[-1]["rows"] == [[7, winner]]


def test_material_in_sync():
    assert DATA["cases"] == json.loads(json.dumps(CASES))
    assert DATA["guidance"] == all_guidance()
    assert DATA["guidance"].keys() == DATA["records"].keys()
    for case, lesson in CASES.items():
        assert lesson["example"].strip()
        tasks = [task for task in TASKS if task["case"] == case]
        assert len(tasks) == 2
        for task in tasks:
            assert all(
                task[field].strip()
                for field in ("story", "rule", "focus", "ask", "why")
            )
            assert task["answer"] in range(len(task["options"]))
        # In deadlocks the strategy changes the lock order, not the locking rule.
        scenarios = [guidance(case, v, order) for v, order in product(range(3), ORDERS)]
        assert len({(n["rule"], n["sequence"]) for n in scenarios}) == 9


@pytest.mark.parametrize("case,variant,order", product(CASES, range(3), ORDERS))
def test_challenge_explains_selected_run(monkeypatch, case, variant, order):
    """The model picks parameters only. Use the same rule as the lab."""
    monkeypatch.setattr(
        mentor,
        "completion",
        lambda messages: json.dumps(dict(variant=variant, order=order)),
    )

    def execute(spec):
        return DATA["records"][f"{spec.case}/{spec.variant}/{spec.order}"]

    source = next(task for task in TASKS if task["case"] == case)
    task = mentor.generate(source, execute)
    key = f"{case}/{variant}/{order}"
    notes = DATA["guidance"][key]
    assert all(task[field] == notes[field] for field in ("rule", "sequence", "focus"))
    assert task["answer"] == DATA["records"][key]["answer"]
    assert notes["why"] in task["why"]
