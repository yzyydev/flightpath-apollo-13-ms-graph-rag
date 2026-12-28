"""Sanity checks for the shareable, offline benchmark report."""

import json

import pytest

from scripts import foundry_report as report


def test_viewer_rejects_simulated_results(monkeypatch):
    monkeypatch.setattr(report, "fingerprint", lambda: "fixture")
    monkeypatch.setattr(report, "passages", list)
    monkeypatch.setattr(report, "panel", lambda _: [])
    monkeypatch.setattr(report, "check_baseline", lambda _: None)
    with pytest.raises(ValueError, match="live paired run"):
        report.viewer_data(
            {
                "format": report.FORMAT,
                "fingerprint": "fixture",
                "baseline": {"rows": []},
                "foundry": {"live": False},
            }
        )


def test_standalone_viewer_escapes_transcript_markup(monkeypatch, tmp_path):
    payload = "</script><script>alert('source')</script> & <b>oxygen</b>"
    source = tmp_path / "baseline.json"
    source.write_text("{}", encoding="utf-8")
    monkeypatch.setattr(report, "viewer_data", lambda _: {"text": payload})
    html = report.write_report(tmp_path, baseline=True).read_text(encoding="utf-8")
    assert payload not in html
    decoded = json.loads(html.split('id="data">', 1)[1].split("</script>", 1)[0])
    assert decoded == {"sha": report.file_hash(source), "text": payload}


@pytest.mark.parametrize("baseline", [False, True])
def test_report_requires_the_requested_arms(tmp_path, baseline):
    path = tmp_path / ("baseline.json" if baseline else "benchmark.json")
    path.write_text('{"foundry":{}}' if baseline else "{}", encoding="utf-8")
    with pytest.raises(ValueError, match="requested comparison"):
        report.write_report(tmp_path, baseline=baseline)
    assert not list(tmp_path.glob("*.html"))


def test_reading_ratings_are_bound_to_every_answer(tmp_path, monkeypatch):
    question = {"question": "When?"}
    row = {"run": 1, "q": "When?", "mode": "local", "blocks": [{"text": "April 17"}]}
    second = {**row, "run": 2}
    data = {"repeats": 2, "cases": [question], "arms": [{"rows": [row, second]}]}
    monkeypatch.setattr(report, "ROOT", tmp_path)
    monkeypatch.setattr(
        report, "REVIEWED_BLOCKS", report.digest([("When?", "local", row["blocks"])])
    )
    (tmp_path / "docs").mkdir()
    path = tmp_path / "docs" / "foundry-review.csv"
    path.write_text("Question,Local\nWhen?,Direct\n", encoding="utf-8")
    assert report.reading_review(data)[0]["Local"] == "Direct"
    second["blocks"] = []
    assert report.reading_review(data) is None
    second["blocks"] = row["blocks"]
    question["question"] = "Where?"
    with pytest.raises(ValueError, match="questions disagree"):
        report.reading_review(data)
