"""The public deployment allows anonymous visits while protecting API requests."""

from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from atlas import hosted
from atlas.web import BoundedJSON, WebFiles

ORIGIN = "https://demo.example"


@pytest.fixture
def demo(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "sample.mp4").write_bytes(b"0123456789")
    (tmp_path / "index.html").write_text("<h1>The mission</h1>")
    (tmp_path / "archive.json").write_text('["Evidence"]')
    (tmp_path / "graph.json").write_text("{}")
    site = FastAPI()
    site.add_middleware(BoundedJSON)
    site.add_middleware(hosted.HostedSite)
    site.state.warm = Mock()

    @site.post("/api/ask")
    def ask():
        return {"answer": "Evidence"}

    site.mount("/", WebFiles(directory=tmp_path, html=True))
    with TestClient(site, base_url=ORIGIN, follow_redirects=False) as client:
        yield client


def test_saved_runs_belong_to_the_application_even_if_home_changes(tmp_path, monkeypatch):
    root, home = tmp_path / "app", tmp_path / "provider"
    home.mkdir()
    monkeypatch.setattr(hosted, "ROOT", root)
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.chdir(home)
    (home / "examples.json").write_text('{"wrong": true}', encoding="utf-8")
    assert hosted.load_examples() == {}
    target = root / "artifacts" / "warm"
    target.mkdir(parents=True)
    (target / "examples.json").write_text('{"test": {"local": {}}}', encoding="utf-8")
    assert hosted.load_examples() == {"test": {"local": {}}}


@pytest.mark.parametrize("path", ["/", "/index.html", "/graph.json"])
def test_opening_the_site_warms_search_without_a_session(demo, path):
    response = demo.get(path)
    assert response.status_code == 200 and not demo.cookies
    if path != "/graph.json":
        assert "The mission" in response.text
    assert "no-cache" in response.headers["cache-control"]
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    assert "x-robots-tag" not in response.headers
    demo.app.state.warm.assert_called_once_with()


def test_public_files_and_video_seeking(demo):
    assert demo.get("/archive.json").json() == ["Evidence"]
    movie = demo.get("/assets/sample.mp4", headers={"Range": "bytes=3-5"})
    assert movie.status_code == 206 and movie.content == b"345"
    assert "immutable" in movie.headers["cache-control"]
    assert demo.get("/artifacts/warm/examples.json").status_code == 404
    demo.app.state.warm.assert_not_called()


def test_api_is_open_without_cookies_and_rejects_cross_origin_posts(demo):
    for headers in [{}, {"origin": ORIGIN}, {"cookie": "__Host-flightpath=expired"}]:
        response = demo.post("/api/ask", json={}, headers=headers)
        assert response.json() == {"answer": "Evidence"}
        assert response.headers["cache-control"] == "no-store"
        assert not demo.cookies
    for headers in [{"origin": "https://elsewhere.test"}, {"sec-fetch-site": "cross-site"}]:
        response = demo.post("/api/ask", json={}, headers=headers)
        assert response.status_code == 403
        assert response.headers["x-content-type-options"] == "nosniff"
    assert demo.post("/api/ask", json={"question": "q" * 8000}).status_code == 413
    assert demo.post("/api/ask", content=b"bad").status_code == 415
    for path in ["/session", "/sign-out"]:
        assert demo.post(path, json={}).status_code in {404, 405}
    assert not demo.cookies
