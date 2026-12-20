"""Shared navigation, calculator output fragments and data boundaries."""

import pytest


def test_workspace_and_collections_use_the_same_catalog(client):
    home = client.get("/").text
    assert home.count('class="tool-card"') == 19
    assert home.count('class="tool-section"') == 5
    assert home.count('data-star="') == 19
    for choice in ("light", "dark", "system"):
        assert f'data-theme-choice="{choice}"' in home
    for view in ("favorites", "recent"):
        html = client.get("/", query_string={"view": view}).text
        assert f'data-view="{view}"' in html
        assert 'id="empty-collection"' in html
        assert html.count('class="tool-card"') == 19
    assert 'data-view="all"' in client.get("/?view=unknown").text


@pytest.mark.parametrize("path, fields, result", [
    ("ohms-law", {"voltage": "12", "resistance": "1k"}, "144 mW"),
    ("voltage-divider", {"input_voltage": "12", "resistor_1": "1k", "resistor_2": "2k"}, "8 V"),
    ("resistance", {"configuration": "parallel", "resistors": "1k,1k"}, "500 Ω"),
    ("adc-dac", {"calculation_type": "adc", "adc_bits": "12", "adc_input_voltage": "2.5",
                 "adc_min_voltage": "0", "adc_max_voltage": "5"}, "2048"),
    ("adc-dac", {"calculation_type": "dac", "dac_bits": "12", "dac_digital_count": "4095",
                 "dac_min_voltage": "0", "dac_max_voltage": "5"}, "5 V"),
    ("clock-timing", {"mode": "pwm", "clock_frequency": "50000000",
                      "target_frequency": "20000", "duty_cycle": "25"}, "625 counts high"),
])
def test_live_result_matches_full_submission(client, path, fields, result):
    url = f"/electrical/{path}/"
    full = client.post(url, data=fields).text
    live = client.post(url, data=fields, headers={"X-Toolkit-Result": "1"}).text.strip()
    assert 'data-output' in live and 'data-copy' in live and result in live
    assert '<details class="formula">' in live and "How it’s calculated" in live
    assert '<form' not in live and '<script' not in live
    assert live in full
    assert 'js/calculator.js' in full


@pytest.mark.parametrize("inputs,working", [
    ({"voltage": "12 V", "resistance": "1 kΩ"}, "12 ÷ 1000 = 0.012 A"),
    ({"voltage": "12", "current": "20mA"}, "12 ÷ 0.02 = 600 Ω"),
    ({"voltage": "12", "power": "6"}, "6 ÷ 12 = 0.5 A"),
    ({"current": "3", "resistance": "4"}, "3 × 4 = 12 V"),
    ({"current": "3", "power": "36"}, "36 ÷ 3 = 12 V"),
    ({"resistance": "4", "power": "36"}, "√(36 × 4) = 12 V"),
])
def test_working_follows_the_two_known_values(client, inputs, working):
    html = client.post("/electrical/ohms-law/", data=inputs).text
    assert working in html


def test_live_error_returns_no_stale_values(client):
    html = client.post("/electrical/ohms-law/", data={"voltage": "1", "resistance": "0"},
                       headers={"X-Toolkit-Result": "1"}).text
    assert 'role="alert"' in html and "data-copy" not in html
    assert '<details class="formula">' not in html


@pytest.mark.parametrize("path", ["/plc/", "/file-formats/json/", "/file-formats/csv/",
                                  "/electrical/analog-scaling/"])
def test_local_previews_never_load_live_post_scripts(client, path):
    html = client.get(path).text
    assert "js/auto_update.js" not in html and "js/calculator.js" not in html
    assert "js/theme.js" in html and "js/tool_search.js" in html


@pytest.mark.parametrize("path", ["/networking/", "/networking/subnets/", "/networking/hosts/",
                                  "/networking/vlans/", "/server-tools/", "/server-tools/ups-runtime/"])
def test_planners_require_opt_in_for_live_updates(client, path):
    html = client.get(path).text
    assert 'role="switch" aria-checked="false"' in html
    assert "js/auto_update.js" in html and "js/results.js" in html
