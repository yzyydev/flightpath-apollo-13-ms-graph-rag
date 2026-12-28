"""Offline contracts for the five paired trials. No LLM server or model files needed."""

import csv
from collections import Counter
from types import SimpleNamespace

import pytest

from atlas import excerpts, llama
from scripts.slm import selection as bench
from scripts.slm import selection_review as review

CASE = bench.Case("z01", "Which two items?", ("First. Another.", "Second.", "Third."))
MODEL = "test"


def test_identical_question_and_evidence_and_unmodified_current_payload(monkeypatch):
    server = llama.Llama(0, "test", MODEL)
    monkeypatch.setattr(server, "request", lambda _, args: args)
    single = bench.payload(CASE, MODEL, "single", 41)
    multi = bench.payload(CASE, MODEL, "multi", 41)
    assert single == server.generate(
        **excerpts.selection_request(CASE.question, CASE.lines()), seed=41
    )
    assert single["messages"][1] == multi["messages"][1]
    assert multi["messages"][0]["content"] == bench.PROMPT
    assert multi["max_tokens"] == 12 and single["max_tokens"] == 4
    assert multi["temperature"] == single["temperature"] == 0
    assert multi["seed"] == 41 and not multi["chat_template_kwargs"]["enable_thinking"]
    assert '","' in multi["grammar"] and '","' not in single["grammar"]
    probe = bench.payload(CASE, MODEL, "multi", 41, hint=True)
    assert probe["messages"][0]["content"] == bench.PROMPT + bench.FORMAT_HINT
    assert probe["messages"][1] == multi["messages"][1]


def test_multi_decoding_and_replay_keep_source_order_and_reject_bad_choices():
    def reply(content, status="stop"):
        response = {
            "choices": [{"message": {"content": content}, "finish_reason": status}],
            "timings": {"cache_n": 0},
            "usage": {"completion_tokens": 6},
        }
        server = SimpleNamespace(model=MODEL, request=lambda route, args: response)
        return dict(zip(bench.FIELDS, bench.infer(server, CASE, 1, "multi"), strict=True))

    for value in ("A", "B,D", "D,C,A", "X"):
        assert reply(value)["choice"] == value.replace(",", "")
    for value in ("", "A,B,B", "X,C", "A,D,E", "A,B,C,D", "AB", ",C", "A, B", "B,", "None"):
        assert reply(value)["status"] == "invalid" and not reply(value)["choice"]
    assert reply("A,B", "length")["choice"] == ""
    assert review.draft(CASE, "proposed", "DCA") == "First. Second. Third."
    assert review.draft(CASE, "proposed", "X") == excerpts.MISSING
    assert review.variants("multi", "AB") == ("proposed",)
    with pytest.raises(ValueError):
        review.draft(CASE, "same_rules", "AB")


def test_reorder_maps_back_to_original_line_identity():
    assert CASE.reordered(3)[1] == "DCAB"
    assert review.restore(CASE, 3, "CA") == "AD"
    assert review.restore(CASE, 3, "X") == "X"
    for trial in range(1, 6):
        shown, permutation = CASE.reordered(trial)
        for letter, line in zip(permutation, shown.lines(), strict=True):
            assert CASE.lines()[excerpts.LETTERS.index(letter)].text == line.text
    repeated = bench.Case("z02", "Who?", ("Sam\nCall now.", "Lee\nCall now."))
    assert repeated.reordered(3)[1] == "BA"


def test_question_weighting_and_incomplete_control():
    raw = [
        {"id": CASE.key, "run": "1", "current": "good", "same_rules": "good"},
        {"id": CASE.key, "run": "2", "current": "good", "same_rules": "good"},
        {"id": CASE.key, "run": "3", "current": "bad"},
    ]
    paired = review.paired_results({CASE.key: CASE}, raw, {"good": "G", "bad": "P"})
    assert paired[CASE.key] == {"current": 0.5}


def test_review_rejects_bad_rows_and_incomplete_pairs(tmp_path):
    path = tmp_path / "run1.csv"
    first, second = bench.schedule({CASE.key: CASE}, 1)
    original = [CASE.key, "1", first[1], "A", "100", "2", "0", "stop"]
    other = [*original[:2], second[1], *original[3:]]
    for index, value in [
        (0, "unknown"),
        (2, second[1]),
        (3, "AX"),
        (4, "nan"),
        (5, "0"),
        (6, "1"),
        (7, "length"),
    ]:
        values = original.copy()
        values[index] = value
        with path.open("w", newline="") as out:
            csv.writer(out).writerows([bench.FIELDS, values, other])
        with pytest.raises(ValueError):
            list(review.read_rows({CASE.key: CASE}, 1, tmp_path))
    for rows in ([original], [original, other, other]):
        with path.open("w", newline="") as out:
            csv.writer(out).writerows([bench.FIELDS, *rows])
        with pytest.raises(ValueError):
            list(review.read_rows({CASE.key: CASE}, 1, tmp_path))


def test_recorded_schedules_have_no_cache_hits_or_duplicate_choices():
    for trial in range(1, 6):
        with (review.REPORT / f"run{trial}.csv").open() as stream:
            rows = list(csv.DictReader(stream))
        assert len(rows) == 400
        assert Counter(r["method"] for r in rows[::2]) == {"single": 100, "multi": 100}
        assert all(r["cache"] == "0" and r["status"] == "stop" for r in rows)
        assert len({(r["id"], r["method"]) for r in rows}) == 400
