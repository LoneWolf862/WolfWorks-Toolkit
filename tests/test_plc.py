"""Public routes must never read or change the retired shared I/O list."""

import json

import pytest

from wolfworks.extensions import db
from wolfworks.plc.models import IOPoint


@pytest.fixture()
def legacy_point(app):
    with app.app_context():
        point = IOPoint(
            tag_name="Private_Transducer",
            io_type="AI",
            address="Example:0:1",
            description="Private example",
            signal_min=4,
            signal_max=20,
            signal_unit="mA",
            engineering_min=0,
            engineering_max=100,
            engineering_unit="%",
        )
        db.session.add(point)
        db.session.commit()
        return point.id


def test_plc_page_loads_without_database(client, app):
    with app.app_context():
        db.drop_all()
    response = client.get("/plc/")
    assert response.status_code == 200
    assert "PLC I/O Configurator" in response.text
    assert 'method="dialog"' in response.text
    assert 'method="POST"' not in response.text
    assert "form-action 'none'" in response.headers["Content-Security-Policy"]
    assert "connect-src 'none'" in response.headers["Content-Security-Policy"]
    assert "no-store" in response.headers["Cache-Control"]
    assert "Export JSON" in response.text and "Import JSON" in response.text
    assert 'data-scaling-url="/electrical/analog-scaling/"' in response.text


def test_no_browser_can_open_legacy_data(app, legacy_point):
    for browser in [app.test_client(), app.test_client()]:
        assert "Private_Transducer" not in browser.get("/plc/").text
        assert browser.get(f"/plc/point/{legacy_point}/edit/").status_code == 404
        assert browser.get("/plc/export-legacy/").status_code == 404


@pytest.mark.parametrize("url, status", [
    ("/plc/", 405),
    ("/plc/point/{id}/edit/", 404),
    ("/plc/point/{id}/delete/", 404),
])
def test_retired_writes_leave_legacy_data_intact(client, app, legacy_point, url, status):
    response = client.post(
        url.format(id=legacy_point),
        data={"tag_name": "Changed", "io_type": "DI", "address": "Test:1"},
    )
    assert response.status_code == status
    with app.app_context():
        point = IOPoint.query.one()
        assert point.tag_name == "Private_Transducer"
        assert point.address == "Example:0:1"


def test_cli_export_preserves_ranges_and_never_overwrites(app, tmp_path, legacy_point):
    path = tmp_path / "backup.json"
    runner = app.test_cli_runner()
    args = ["plc", "export-legacy", str(path)]
    result = runner.invoke(args=args)
    assert result.exit_code == 0, result.output
    project = json.loads(path.read_text(encoding="utf-8"))
    assert project["version"] == 1
    assert project["points"] == [{
        "tag_name": "Private_Transducer", "io_type": "AI",
        "address": "Example:0:1", "description": "Private example",
        "signal_min": 4, "signal_max": 20, "signal_unit": "mA",
        "engineering_min": 0, "engineering_max": 100, "engineering_unit": "%",
    }]
    with app.app_context():
        assert IOPoint.query.one().id == legacy_point
    path.write_text("existing file", encoding="utf-8")
    assert runner.invoke(args=args).exit_code != 0
    assert path.read_text(encoding="utf-8") == "existing file"


@pytest.mark.parametrize("script", ["plc_projects.mjs", "plc_io.js", "analog_scaling.js"])
def test_editor_scripts_served_as_javascript(client, script):
    response = client.get("/static/js/" + script)
    try:
        assert response.status_code == 200
        assert "javascript" in response.mimetype
    finally:
        response.close()
