"""Guard the boundary between public calculations and browser-specific data."""

import pytest
from sqlalchemy import event

from wolfworks.extensions import db
from wolfworks.servertools.routes import DEFAULTS, EXAMPLE, UPS_DEFAULTS


def assert_private(response):
    assert response.cache_control.private and response.cache_control.no_store
    assert response.headers["Referrer-Policy"] == "no-referrer"
    assert "Set-Cookie" not in response.headers


def test_public_pages_and_calculations_never_use_the_database(app):
    # Attach after fixture schema creation. Any ORM or raw SQL via the app's
    # engine, including reads of another visitor's legacy rows, fails this test.
    with app.app_context():
        engine = db.engine

    def reject_sql(*args):
        pytest.fail("A web request tried to access the database")

    event.listen(engine, "before_cursor_execute", reject_sql)
    try:
        first, second = app.test_client(), app.test_client()
        for rule in app.url_map.iter_rules():
            if rule.endpoint == "static":
                continue
            url = rule.rule.replace("<format_id>", "json")
            page = first.get(url)
            assert page.status_code == 200, url
            assert_private(page)
            if "POST" in rule.methods:
                assert_private(first.post(url, data={}))

        marker = "Bench-43872-Private"
        scale = dict(value_to_convert="12", signal_min="4", signal_max="20", signal_unit="mA",
                     engineering_min="0", engineering_max="100", engineering_unit=marker)
        vlans = dict(network="10.0.0.0/24", growth="0", vlan_id="10", name=marker, devices="5")
        rack = {**DEFAULTS, **EXAMPLE[0], "name": marker}
        cases = [
            ("/electrical/analog-scaling/", scale, "text/html"),
            ("/networking/vlans/", vlans, "text/html"),
            ("/networking/vlans/", dict(vlans, export="csv"), "text/csv"),
            ("/server-tools/", rack, "text/html"),
            ("/server-tools/", dict(rack, export="json"), "application/json"),
        ]
        for url, fields, mimetype in cases:
            response = first.post(url, data=fields)
            assert response.status_code == 200 and response.mimetype == mimetype
            assert marker in response.text
            assert_private(response)
            assert marker not in second.get(url).text
            assert marker not in first.get(url).text
        assert_private(first.post("/server-tools/ups-runtime/", data=UPS_DEFAULTS))
        assert_private(first.post("/electrical/ohms-law/", data={"voltage": "5", "resistance": "10"},
                                  headers={"X-Toolkit-Result": "1"}))
        assert_private(first.get("/missing-page"))
        for path in ("/plc/", "/projects/"):
            assert marker not in second.get(path).text
    finally:
        event.remove(engine, "before_cursor_execute", reject_sql)


@pytest.mark.parametrize("path", [
    "/projects/", "/plc/", "/plc/register-decoder/", "/electrical/unit-converter/",
    "/file-formats/json/", "/file-formats/csv/",
])
def test_local_tools_block_data_submissions(client, path):
    page = client.get(path)
    policy = page.headers["Content-Security-Policy"]
    assert "connect-src 'none'" in policy
    assert "frame-ancestors 'none'" in policy and "base-uri 'none'" in policy
    assert ("form-action 'self'" if path == "/projects/" else "form-action 'none'") in policy
    assert "js/auto_update.js" not in page.text and "js/calculator.js" not in page.text
    rejected = client.post(path, data={"notes": "Private"})
    assert rejected.status_code == 405
    assert_private(rejected)
