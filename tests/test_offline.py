"""Exercise the same anonymous GETs used by the optional offline download."""

import json
import re
import struct

import pytest

from wolfworks.core.offline import ASSETS, PAGES


INSTALL = {"X-Toolkit-Offline": "install"}


def test_web_app_manifest_and_icons(client):
    manifest = client.get("/manifest.webmanifest")
    assert manifest.mimetype == "application/manifest+json"
    data = json.loads(manifest.data)
    assert data["scope"] == data["start_url"] == "/"
    assert data["display"] == "standalone"
    assert {icon["sizes"] for icon in data["icons"]} == {"192x192", "512x512"}
    for icon in data["icons"]:
        response = client.get(icon["src"])
        assert response.mimetype == icon["type"] == "image/png"
        width, height = struct.unpack(">II", response.data[16:24])
        assert icon["sizes"] == f"{width}x{height}"
        assert icon["src"].removeprefix("/static/") in ASSETS


def test_offline_package_contains_only_fixed_anonymous_pages_and_assets(client):
    worker = client.get("/service-worker.js")
    assert worker.mimetype == "application/javascript"
    assert worker.cache_control.no_store
    assert worker.data == client.get("/service-worker.js").data
    pages = json.loads(re.search(r"const pages = (.*);", worker.text)[1])
    assets = json.loads(re.search(r"const assets = (.*);", worker.text)[1])
    assert pages == list(PAGES)
    assert assets == ["/static/" + name for name in ASSETS] + ["/manifest.webmanifest"]
    assert len(pages + assets) == len(set(pages + assets))
    assert all("?" not in path or path in ("/?view=favorites", "/?view=recent") for path in pages)
    assert {"/offline/", "/projects/", "/plc/", "/electrical/unit-converter/",
            "/plc/register-decoder/", "/electrical/analog-scaling/"} <= set(pages)
    for path in pages:
        ordinary = client.get(path)
        assert ordinary.cache_control.no_store
        assert "X-Toolkit-Offline" not in ordinary.headers
        response = client.get(path, headers=INSTALL)
        assert response.status_code == 200 and response.mimetype == "text/html", path
        assert response.data == ordinary.data
        assert response.headers["X-Toolkit-Offline"] == "shell"
        assert "X-Toolkit-Offline" in response.vary
        assert response.cache_control.private and response.cache_control.must_revalidate
        assert "Set-Cookie" not in response.headers
        references = re.findall(r'(?:src|href)="(/static/[^"]+)"', response.text)
        assert set(references) <= set(assets), path
    mimes = {
        "svg": {"image/svg+xml"}, "webp": {"image/webp"}, "png": {"image/png"},
        "css": {"text/css"}, "webmanifest": {"application/manifest+json"},
        "mjs": {"text/javascript", "application/javascript"}, "js": {"text/javascript", "application/javascript"},
    }
    for url in assets:
        response = client.get(url, headers=INSTALL)
        assert response.status_code == 200 and response.mimetype in mimes[url.rsplit(".", 1)[1]], url
        assert "X-Toolkit-Offline" not in response.headers


@pytest.mark.parametrize("url", [
    "/?view=other", "/projects/?name=private", "/offline/?file=private",
    "/electrical/analog-scaling/?signal_min=12", "/networking/", "/server-tools/",
])
def test_unlisted_gets_remain_private_even_with_the_install_header(client, url):
    response = client.get(url, headers=INSTALL)
    assert response.cache_control.private and response.cache_control.no_store
    assert "X-Toolkit-Offline" not in response.headers


def test_no_user_requests_or_results_are_eligible_for_download(client):
    result = client.post("/electrical/analog-scaling/", headers=INSTALL, data={
        "direction": "signal_to_engineering", "value_to_convert": "12",
        "signal_min": "4", "signal_max": "20", "signal_unit": "mA",
        "engineering_min": "0", "engineering_max": "100", "engineering_unit": "private-unit",
    })
    assert "private-unit" in result.text
    auth = client.get("/projects/", headers={**INSTALL, "Authorization": "test"})
    client.set_cookie("profile", "test")
    cookie = client.get("/projects/", headers=INSTALL)
    for response in (result, auth, cookie):
        assert response.status_code == 200 and response.cache_control.no_store
        assert "X-Toolkit-Offline" not in response.headers


def test_offline_setup_and_unified_workspace_controls(client):
    page = client.get("/offline/").text
    assert 'id="enable-offline"' in page and 'id="disable-offline"' in page
    assert 'id="install-app"' in page
    assert 'href="/manifest.webmanifest"' in page
    assert 'href="/offline/"' in client.get("/").text
    projects = client.get("/projects/").text
    for control in ("templates", "save-template", "io-lists", "add-list", "full-backup", "original-plc"):
        assert f'id="{control}"' in projects
    plc = client.get("/plc/").text
    assert 'id="list-folder"' in plc and 'id="view-project" href="/projects/"' in plc
