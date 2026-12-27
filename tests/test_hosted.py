"""The private entrypoint guards the entire origin, before request bodies or caches."""

import asyncio
import secrets
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from atlas import hosted
from atlas.hosted import COOKIE, MAX_AGE, PrivateSite
from atlas.server import BoundedJSON, WebFiles

ORIGIN = "https://demo.example"


@pytest.fixture
def password():
    return secrets.token_urlsafe(18)


@pytest.fixture
def demo(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "sample.mp4").write_bytes(b"0123456789")
    (tmp_path / "index.html").write_text("<h1>The mission</h1>")
    (tmp_path / "archive.json").write_text('["Evidence"]')

    def make(password):
        site = FastAPI()
        site.add_middleware(BoundedJSON)
        site.add_middleware(PrivateSite, password=password)
        site.state.warmed = False

        def warm():
            site.state.warmed = True
            return asyncio.create_task(asyncio.sleep(0))

        site.state.warm = warm

        @site.post("/api/ask")
        def ask():
            return {"answer": "Evidence"}

        site.mount("/", WebFiles(directory=tmp_path, html=True))
        return TestClient(site, base_url=ORIGIN, follow_redirects=False)

    return make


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


def sign_in(client, password):
    return client.post("/session", data={"password": password}, headers={"origin": ORIGIN})


@pytest.mark.parametrize("configured", ["", " ", "too short", " " * 24])
def test_closed_without_a_strong_secret(demo, configured):
    with demo(configured) as client:
        for response in [client.get("/"), sign_in(client, configured), client.get("/archive.json")]:
            assert response.status_code == 503
            assert "no-store" in response.headers["cache-control"]
            assert not client.cookies
        assert not client.app.state.warmed


def test_private_landing_page_and_all_routes_are_protected(demo, password):
    with demo(password) as client:
        form = client.get("/")
        assert form.status_code == 200 and 'type="password"' in form.text
        assert password not in form.text and "The mission" not in form.text
        assert "noindex" in form.headers["x-robots-tag"]
        assert "frame-ancestors 'none'" in form.headers["content-security-policy"]
        assert form.headers["cache-control"] == "private, no-store"
        assert client.head("/archive.json").status_code == 401
        assert client.post("/api/ask", json={}).status_code == 401
        assert client.post("/api/compare", json={}).status_code == 401
        for path in [
            "/archive.json",
            "/assets/sample.mp4",
            "/index.html",
            "/api/health",
            "/openapi.json",
        ]:
            response = client.get(path, headers={"Range": "bytes=3-5"})
            assert response.status_code == 401
            assert "Evidence" not in response.text
            assert "private" in response.headers["cache-control"]
        assert not client.app.state.warmed


def test_rejected_logins_dont_reflect_input_or_start_search(demo, password):
    with demo(password) as client:
        wrong = password + "<script>"
        for response in [
            sign_in(client, wrong),
            sign_in(client, "x" * 1500),
            client.post("/session", json={"password": password}),
            client.post("/session", data={"password": [password, password]}),
            client.post("/session?password=" + password),
        ]:
            assert response.status_code == 401 and "Incorrect password" in response.text
            assert password not in response.text
            assert not client.cookies
        for headers in [{"origin": "https://other.example"}, {"sec-fetch-site": "cross-site"}]:
            assert (
                client.post("/session", data={"password": password}, headers=headers).status_code
                == 403
            )
        assert not client.app.state.warmed


def test_cookie_protects_assets_and_api_and_signout_clears_session(demo, password):
    with demo(password) as client:
        reply = sign_in(client, password)
        assert reply.status_code == 303 and reply.headers["location"] == "/"
        cookie = reply.headers["set-cookie"]
        assert password not in cookie
        for attribute in ["Secure", "HttpOnly", "SameSite=lax", "Path=/", f"Max-Age={MAX_AGE}"]:
            assert attribute in cookie
        assert "Domain=" not in cookie
        assert "The mission" in client.get("/").text
        assert client.get("/archive.json").json() == ["Evidence"]
        movie = client.get("/assets/sample.mp4", headers={"Range": "bytes=3-5"})
        assert movie.status_code == 206 and movie.content == b"345"
        assert movie.headers["cache-control"] == "private, no-store"
        assert client.post("/api/ask", json={}).json() == {"answer": "Evidence"}
        assert client.post("/api/ask", content="bad").status_code == 415
        assert client.post("/sign-out", headers={"sec-fetch-site": "cross-site"}).status_code == 403
        assert client.get("/archive.json").status_code == 200
        goodbye = client.post("/sign-out", headers={"origin": ORIGIN})
        assert goodbye.status_code == 303 and goodbye.headers["location"] == "/"
        assert not client.cookies
        assert client.get("/archive.json").status_code == 401


def test_expiry_tampering_and_password_rotation(demo, password):
    with demo(password) as client:
        sign_in(client, password)
        token = client.cookies[COOKIE]
        with patch("atlas.hosted.time.time", return_value=int(token[:10]) + 1):
            assert client.get("/archive.json").status_code == 401
        for cookie in ["", "invalid", "0" + token[1:], token[:-1] + "z", token + "extra"]:
            assert (
                client.get("/archive.json", headers={"Cookie": COOKIE + "=" + cookie}).status_code
                == 401
            )
    with demo(secrets.token_urlsafe(18)) as client:
        assert (
            client.get("/archive.json", headers={"Cookie": COOKIE + "=" + token}).status_code == 401
        )
