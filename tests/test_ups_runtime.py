"""Verify the manufacturer examples, custom battery data and rack-to-UPS form."""

from decimal import Decimal as D
from html.parser import HTMLParser

import pytest

from wolfworks.servertools.routes import UPS_DEFAULTS
from wolfworks.servertools.ups import (
    MAX_CURVE_LENGTH, MAX_LOAD, MAX_POINTS, PROFILES, calculate_ups, parse_curve,
)


URL = "/server-tools/ups-runtime/"
CUSTOM = {
    "profile": "curve", "rated_w": "1000", "rated_va": "1250",
    "typical": "500", "peak": "880", "power_factor": ".88", "headroom": "15",
    "curve": "250,40\n500,18\n1000,8", "reduction": "20", "shutdown": "10",
}
ENERGY = {
    **CUSTOM, "profile": "energy", "battery_wh": "250", "efficiency": "90",
    "curve": "ignored when using usable energy",
}


def test_runtime_working_uses_actual_interpolation_points_or_energy(client):
    curve = client.post(URL, data=CUSTOM).text
    assert "Runtime curve lookup" in curve
    assert "18 + (8 − 18) × (880 − 500) ÷ (1000 − 500)" in curve
    assert "Apply runtime reduction" in curve
    energy = client.post(URL, data=ENERGY).text
    assert "Output energy × 60 / load" in energy
    assert "Interpolate between runtime points" not in energy


@pytest.mark.parametrize("key, page, rated, first, half, full", [
    ("9px1500", 3, 1500, 145, 14, 5),
    ("9px1500-1", 4, 1500, 542, 55, 25),
    ("9px2200", 5, 2200, 120, 10, D("3.5")),
    ("9px2200-1", 6, 2200, 562, 52, 23),
])
def test_manufacturer_ratings_and_reference_points(key, page, rated, first, half, full):
    profile = PROFILES[key]
    assert profile.source.endswith(f".pdf#page={page}")
    assert profile.watts == profile.va == rated
    assert len(profile.curve) == 11
    assert profile.curve[0] == (rated // 20, first)
    assert profile.curve[5] == (rated // 2, half)
    assert profile.curve[-1] == (rated, full)
    for watts, time in profile.curve:
        plan = calculate_ups(dict(UPS_DEFAULTS, profile=key, typical=str(watts),
                                  peak="", power_factor="1"))
        assert plan.runtimes[0].minutes == time
        assert plan.runtimes[0].points == ((watts, time),)


def test_example_calculates_between_neighbors_at_both_loads():
    plan = calculate_ups(UPS_DEFAULTS)
    running, peak = plan.runtimes
    assert running.points == ((660, 19), (880, D("13.5")))
    assert running.minutes == D("16.75") and running.available == D("11.75")
    assert peak.points == ((1320, D("7.5")), (1540, 6))
    assert abs(peak.minutes - D("7.43181818")) < D("0.00000001")
    assert peak.available == peak.minutes - 5
    assert plan.capacity[-1].watts == 1596 and plan.capacity[-1].va == 1680


def test_headroom_changes_only_the_capacity_check():
    with_reserve = calculate_ups(CUSTOM)
    without_reserve = calculate_ups(dict(CUSTOM, headroom="0"))
    assert with_reserve.runtimes == without_reserve.runtimes
    assert not any(row.exceeded for row in without_reserve.capacity)
    planned = with_reserve.capacity[-1]
    assert planned.watts == 1012 and planned.va == 1150
    assert planned.watts_percent == D("101.2") and planned.va_percent == 92
    assert planned.exceeded == "W"


def test_reduction_before_shutdown_budget_and_shortfall():
    running, peak = calculate_ups(CUSTOM).runtimes
    assert running.nominal == 18 and running.minutes == D("14.4")
    assert running.available == D("4.4") and running.shortfall == 0
    assert peak.nominal == D("10.4") and peak.minutes == D("8.32")
    assert peak.available == 0 and peak.shortfall == D("1.68")
    exact = calculate_ups(dict(CUSTOM, shutdown="14.4")).runtimes[0]
    assert exact.available == exact.shortfall == 0
    assert calculate_ups(dict(CUSTOM, shutdown="0")).runtimes[0].available == running.minutes


@pytest.mark.parametrize("factor, watts, limit", [
    ("1", "1000", ""), (".8", "1000", ""), (".8", "1000.000001", "W and VA"),
    (".799999", "1000", "VA"), ("1", "1000.000001", "W"),
    (".65", "880", "VA"), ("1", "1500", "W and VA"),
])
def test_rating_checks_are_independent_and_use_unrounded_inputs(factor, watts, limit):
    plan = calculate_ups(dict(ENERGY, power_factor=factor, peak=watts))
    assert plan.capacity[1].exceeded == limit
    assert plan.runtimes[0].minutes is not None
    if limit:
        assert plan.runtimes[1].minutes is None
        assert plan.runtimes[1].available is None
        assert limit in plan.runtimes[1].issue
    else:
        assert plan.runtimes[1].minutes > 0


def test_energy_in_wh_is_adjusted_once_and_divided_by_real_power():
    plan = calculate_ups(ENERGY)
    assert plan.profile.output_wh == 225
    assert plan.runtimes[0].nominal == 27
    assert plan.runtimes[0].minutes == D("21.6")
    assert plan.runtimes[0].available == D("11.6")
    ac_wh = calculate_ups(dict(ENERGY, battery_wh="225", efficiency="100", power_factor="1"))
    assert ac_wh.runtimes[0].minutes == plan.runtimes[0].minutes


def test_custom_table_order_decimals_ties_and_pasted_columns():
    curve = "900\t8.25\r\n 500  18.50\n\n250.25, 18.5"
    plan = calculate_ups(dict(CUSTOM, curve=curve, typical="250.25", peak="700"))
    assert plan.profile.curve == ((D("250.25"), D("18.5")), (500, D("18.5")), (900, D("8.25")))
    assert plan.runtimes[0].nominal == D("18.5")
    assert plan.runtimes[1].nominal == D("13.375")


def test_no_extrapolation_inside_the_ratings_but_beyond_either_end():
    result = calculate_ups(dict(CUSTOM, curve="200,20\n600,5", typical="199.999999", peak="601"))
    for sample in result.runtimes:
        assert sample.issue == "Outside runtime table"
        assert sample.nominal is None and sample.minutes is None


@pytest.mark.parametrize("settings", [CUSTOM, ENERGY, UPS_DEFAULTS])
def test_zero_load_is_not_infinite_and_does_not_erase_a_real_peak(settings):
    running, peak = calculate_ups(dict(settings, typical="0")).runtimes
    assert running.issue == "No load" and running.minutes is None
    assert peak.minutes > 0


@pytest.mark.parametrize("curve", [
    "", "100,8", "100,10\n100.0,5", "100,5\n200,6", "0,10\n500,4", "100,10\n500,0",
    "100,10\n1001,1", "100 20\n200 -1", "watts,minutes\n500,1", "100 10 3\n500 6",
    "100,10\n,5", "100,10\n500,inf", "1e2 50\n150 40", "1,1\n2,1" + "x" * MAX_CURVE_LENGTH,
    "\n".join(f"{i + 1} 100" for i in range(MAX_POINTS + 1)),
])
def test_malformed_inconsistent_or_unbounded_curves(curve):
    with pytest.raises(ValueError):
        parse_curve(curve, D(1000))


@pytest.mark.parametrize("changes", [
    {"profile": "unknown"}, {"profile": ""}, {"typical": "-1"}, {"typical": str(MAX_LOAD + 1)},
    {"typical": "Infinity"}, {"peak": "499.999999"}, {"peak": "NaN"}, {"headroom": "201"},
    {"power_factor": "0"}, {"power_factor": "1.001"}, {"reduction": "101"}, {"reduction": "-1"},
    {"shutdown": "-0.1"}, {"rated_w": "0"}, {"rated_va": "999"}, {"rated_va": ""},
    {"battery_wh": ""}, {"battery_wh": "0"}, {"efficiency": "0"}, {"efficiency": "100.01"},
])
def test_invalid_ups_inputs(changes):
    with pytest.raises(ValueError):
        calculate_ups({**ENERGY, **changes})


class TransferFields(HTMLParser):
    def __init__(self):
        super().__init__()
        self.collect = False
        self.fields = {}

    def handle_starttag(self, tag, attrs):
        field = dict(attrs)
        if tag == "form" and field.get("action") == URL:
            assert field["target"] == "_blank" and "noopener" in field["rel"]
            self.collect = True
        if tag == "input" and self.collect:
            self.fields[field["name"]] = field["value"]

    def handle_endtag(self, tag):
        if tag == "form":
            self.collect = False


def test_rack_transfer_only_carries_load_totals_and_assumptions(client):
    rack = client.post("/server-tools/", data={
        "name": "Private server", "quantity": "4", "watts": "125.125", "peak": "220",
        "hours": "3", "power_factor": ".88", "headroom": "15", "limit_percent": "80",
        "rate": ".15", "voltage": "120", "circuit_amps": "20",
    })
    parser = TransferFields()
    parser.feed(rack.text)
    assert parser.fields == {
        "from_rack": "1", "typical": "500.500", "peak": "880", "power_factor": "0.88", "headroom": "15",
    }
    result = client.post(URL, data=parser.fields)
    assert result.status_code == 200 and result.cache_control.no_store
    assert "Loaded your rack totals" in result.text and "Private server" not in result.text
    assert "13.50" in result.text and "1,150" in result.text
    assert "Loaded your rack totals" not in client.get(URL).text
    # Global search always links to the estimator. Only a populated rack
    # should offer a form that sends load data to it.
    empty = client.get("/server-tools/?empty=1").text
    assert f'href="{URL}"' in empty
    assert f'action="{URL}"' not in empty


def test_get_defaults_and_routes_are_stateless(client):
    response = client.get(URL)
    assert response.status_code == 200 and response.cache_control.no_store
    assert all(text in response.text for text in (
        "UPS Runtime Estimator", "16.75", "11.75", "7.43", "Within ratings", "All 11 data points",
        "ups.css", "ups.js", "Eaton data (PDF)", "id=\"ups-curve\"",
    ))
    assert 'role="alert"' in client.post(URL, data={}).text
    assert client.post(URL, data={"curve": "0" * (16 * 1024)}).status_code == 413


def test_custom_curve_and_energy_pages_do_not_show_stale_data(client):
    result = client.post(URL, data=CUSTOM)
    assert result.status_code == 200 and "1.68 min short" in result.text
    assert "Insufficient headroom" in result.text and "All 3 data points" in result.text
    assert "Eaton data (PDF)" not in result.text
    energy = client.post(URL, data=dict(ENERGY, power_factor=".65"))
    assert "Exceeds VA rating" in energy.text and "21.60" in energy.text
    assert 'id="ups-curve"' not in energy.text


def test_invalid_table_is_escaped_and_preserved_for_correction(client):
    response = client.post(URL, data=dict(CUSTOM, curve="100,5\n</textarea><b>oops</b>"))
    assert response.status_code == 200 and 'role="alert"' in response.text
    assert "line 2" in response.text and "&lt;/textarea&gt;&lt;b&gt;" in response.text
    assert "<b>oops" not in response.text and 'id="ups-results"' not in response.text


@pytest.mark.parametrize("values", [
    dict(UPS_DEFAULTS, reduction="100"), dict(CUSTOM, typical="0", peak="0"),
    dict(ENERGY, typical="0.000001", battery_wh="100000000", efficiency="100"),
    dict(CUSTOM, typical=str(MAX_LOAD), peak="", power_factor="0.01", headroom="200"),
])
def test_extreme_but_valid_requests_render_without_dividing_by_zero(client, values):
    response = client.post(URL, data=values)
    assert response.status_code == 200 and 'id="ups-results"' in response.text
    assert "Infinity" not in response.text and "NaN" not in response.text
