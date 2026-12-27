"""Deployment behavior independent of whether the frontend was built before pytest."""

from fastapi import FastAPI
from fastapi.testclient import TestClient

from atlas.server import WebFiles


def test_fingerprinted_assets_can_be_cached_and_video_can_be_scrubbed(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<h1>Apollo 13</h1>")
    (tmp_path / "archive.json").write_text("[]")
    (tmp_path / "assets" / "tour-v1.mp4").write_bytes(b"0123456789")
    site = FastAPI()
    site.mount("/", WebFiles(directory=tmp_path, html=True))
    with TestClient(site) as client:
        for path in ["/", "/archive.json"]:
            response = client.get(path)
            assert response.headers["cache-control"] == "no-cache"
            cached = client.get(path, headers={"If-None-Match": response.headers["etag"]})
            assert cached.status_code == 304
            assert cached.headers["cache-control"] == "no-cache"
        media = client.get("/assets/tour-v1.mp4", headers={"Range": "bytes=3-5"})
        assert media.status_code == 206
        assert media.content == b"345"
        assert media.headers["accept-ranges"] == "bytes"
        assert media.headers["content-type"] == "video/mp4"
        assert media.headers["cache-control"] == "public, max-age=31536000, immutable"
