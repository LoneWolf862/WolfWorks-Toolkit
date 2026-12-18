"""Worked single-phase examples and the public rack planner form."""

from decimal import Decimal as D

import pytest

from wolfworks.servertools.calculations import MAX_ROWS, calculate_plan, display
from wolfworks.servertools.routes import DEFAULTS, EXAMPLE


PATH = "/server-tools/"
BASE = {
    "voltage": "120", "circuit_amps": "15", "power_factor": "1",
    "limit_percent": "80", "headroom": "0", "rate": "0.12",
}


def device(watts="100", *, name="Server", quantity="1", peak="", hours="24"):
    return dict(name=name, quantity=quantity, watts=watts, peak=peak, hours=hours)


def form(*rows, **changes):
    rows = rows or [device()]
    return {**BASE, **{key: [row[key] for row in rows] for key in rows[0]}, **changes}


def test_quantity_and_schedule_are_independent_of_circuit_planning():
    rows = [
        device("150", quantity="2", peak="225", hours="24"),
        device("400", name="Lab PC", peak="550", hours="6"),
    ]
    plan = calculate_plan(rows, dict(BASE, headroom="20", power_factor=".8", rate=".15"))
    assert plan.running_watts == 700
    assert plan.peak_watts == 1000
    assert plan.reserve_watts == 200
    assert plan.planned_watts == 1200
    assert plan.planned_va == 1500
    assert plan.amps(plan.planned_watts) == D("12.5")
    assert plan.target_amps == 12
    assert plan.target_watts == 1152
    assert plan.margin_watts == -48
    assert plan.capacity_status == "Above target"
    assert plan.daily_kwh == D("9.6")
    assert plan.energy_costs == [
        ("Day", D("9.6"), D("1.44")),
        ("Avg. month", D("292"), D("43.8")),
        ("Year", D("3504"), D("525.60")),
    ]
    assert abs(plan.running_heat - D("2388.50")) < D("0.01")
    assert abs(plan.peak_heat - D("3412.14")) < D("0.01")


def test_example_matches_displayed_values():
    plan = calculate_plan(EXAMPLE, DEFAULTS)
    assert (plan.running_watts, plan.peak_watts, plan.planned_watts) == (750, 1330, 1596)
    assert plan.amps(plan.planned_watts) == 14
    assert plan.utilization(plan.planned_watts) == 70
    assert plan.target_amps == 16
    assert plan.margin_watts == 228
    assert plan.daily_kwh == 14
    assert plan.energy_costs[1][2] == D("51.10")
    assert plan.energy_costs[2][2] == D("613.20")


def test_custom_voltage_and_power_factor_change_current_not_energy_or_heat():
    rows = [device("960", peak="1440")]
    first = calculate_plan(rows, BASE)
    custom = calculate_plan(rows, dict(BASE, voltage="200", power_factor="0.8", headroom="25"))
    assert [v for v, *_ in first.voltage_comparison] == [120, 208, 230, 240]
    assert [v for v, *_ in custom.voltage_comparison] == [120, 200, 208, 230, 240]
    assert custom.voltage_comparison[1] == (200, 6, 9, D("11.25"))
    assert custom.voltage_comparison[0][-1] == 2 * custom.voltage_comparison[-1][-1]
    assert first.energy_costs == custom.energy_costs
    assert first.peak_heat == custom.peak_heat
    assert first.running_heat == custom.running_heat


@pytest.mark.parametrize("peak, reserve, status", [
    ("1439.9999", "0", "Below target"),
    ("1440", "0", "At target"),
    ("1440.0001", "0", "Above target"),
    ("1200", "20", "At target"),
    ("1800", "0", "Above target"),
    ("1800", "1", "Plan exceeds rating"),
    ("1800.0001", "0", "Peak exceeds rating"),
    ("2100", "50", "Peak exceeds rating"),
])
def test_no_rounding_before_capacity_decision(peak, reserve, status):
    plan = calculate_plan([device("1100", peak=peak)], dict(BASE, headroom=reserve))
    assert plan.capacity_status == status


def test_blank_peaks_default_to_typical_and_zero_hours_still_count_for_capacity():
    plan = calculate_plan([device("50.25", name="", quantity="4", hours="0")], BASE)
    assert plan.equipment[0].name == "Device 1"
    assert plan.peak_watts == plan.running_watts == 201
    assert plan.daily_kwh == 0
    assert plan.energy_costs[-1][2] == 0


def test_fractional_hours_flat_rate_and_zero_cost():
    rows = [device("32.5", quantity="3", hours="8.5")]
    plan = calculate_plan(rows, dict(BASE, rate=".14753"))
    assert plan.daily_kwh == D("0.82875")
    assert plan.energy_costs[-1][2] == D("0.82875") * 365 * D(".14753")
    assert display(D("1.005")) == "1.01"
    assert display(D("1234.5")) == "1,234.50"
    assert calculate_plan(rows, dict(BASE, rate="0")).energy_costs[-1][2] == 0


def test_monthly_cost_rounds_only_after_applying_rate(client):
    # $4.38 per year / 12 = $0.365, even though 18.25 kWh / 12 repeats.
    response = client.post(PATH, data=form(device("50", hours="1"), rate="0.24"))
    assert "$0.37" in response.text and "$4.38" in response.text


def test_small_positive_costs_remain_distinct_from_free_energy(client):
    response = client.post(PATH, data=form(device("1", hours="1")))
    assert "&lt;$0.01" in response.text and "$0.04" in response.text


@pytest.mark.parametrize("change", [
    {"voltage": ""}, {"voltage": "0"}, {"voltage": "1001"}, {"voltage": "NaN"},
    {"power_factor": "0"}, {"power_factor": "-.1"}, {"power_factor": "1.01"},
    {"power_factor": "0.0000001"}, {"circuit_amps": "-1"}, {"circuit_amps": "0"},
    {"limit_percent": "0"}, {"limit_percent": "100.1"}, {"headroom": "-1"},
    {"headroom": "201"}, {"rate": "-0.01"}, {"rate": "Infinity"}, {"rate": "1e100000"},
])
def test_invalid_supply_settings(change):
    with pytest.raises(ValueError):
        calculate_plan([device()], {**BASE, **change})


@pytest.mark.parametrize("change", [
    {"name": "x" * 61}, {"name": "two\nlines"}, {"quantity": ""}, {"quantity": "0"},
    {"quantity": "-1"}, {"quantity": "1.5"}, {"quantity": "10001"}, {"watts": "1 MW"},
    {"watts": "-2"}, {"watts": "NaN"}, {"watts": ""}, {"watts": "9" * 5000},
    {"peak": "-1"}, {"peak": "99.99"}, {"hours": "24.01"}, {"hours": "-2"},
])
def test_invalid_row_points_to_the_affected_row(change):
    with pytest.raises(ValueError, match=r"(?i)row 2"):
        calculate_plan([device(), device(**change)], BASE)


def test_equipment_row_limits():
    assert len(calculate_plan([device()] * MAX_ROWS, BASE).equipment) == MAX_ROWS
    for rows in [[], [device()] * (MAX_ROWS + 1)]:
        with pytest.raises(ValueError):
            calculate_plan(rows, BASE)


def test_planner_example_and_empty_state(client):
    response = client.get(PATH)
    assert response.status_code == 200
    assert response.cache_control.private and response.cache_control.no_store
    assert all(item in response.text for item in (
        "Server &amp; Rack Power Planner", "14.00 A", "$51.10", "2,559", "228 W",
        "rack_power.mjs", "rack_power.css", "Start empty",
    ))
    empty = client.get(PATH + "?empty=1").text
    assert "Start a new plan" in empty and "Storage server" not in empty
    assert 'id="rack-summary"' not in empty


def test_overloaded_circuit_and_user_labels(client):
    response = client.post(PATH, data=form(
        device("250", name="Lab <A>"), device("550", peak="1650", name="Server & NAS")
    ))
    assert response.status_code == 200
    assert "Peak exceeds rating" in response.text
    assert "1,900" in response.text and "above the target" in response.text
    assert "Lab &lt;A&gt;" in response.text and "Server &amp; NAS" in response.text
    assert "Lab <A>" not in response.text
    assert "Lab &lt;A&gt;" not in client.get(PATH).text


def test_zero_watts_and_zero_rate(client):
    response = client.post(PATH, data=form(device("0"), rate="0"))
    assert response.status_code == 200
    assert "$0.00" in response.text and "0.00 A" in response.text
    assert "Below target" in response.text


@pytest.mark.parametrize("watts", ["100", "1900"])
def test_target_at_full_rating_uses_one_meter_marker(client, watts):
    response = client.post(PATH, data=form(device(watts), limit_percent="100"))
    assert "Target and rating 15 A" in response.text
    assert response.text.count('<i class="target-mark"') + response.text.count('<i class="rating-mark"') == 1


def test_bounded_extreme_values_still_render(client):
    response = client.post(PATH, data=form(
        *[device("1000000", quantity="10000")] * MAX_ROWS,
        power_factor="0.01", voltage="1", limit_percent="0.01", circuit_amps="0.01",
        headroom="200", rate="1000",
    ))
    assert response.status_code == 200 and "Peak exceeds rating" in response.text


def test_plan_export_preserves_order_decimals_and_blank_peak(client):
    rows = [device("45.50", name="Fan µ", quantity="2"), device("225", peak="325", hours="8.5")]
    response = client.post(PATH, data=form(*rows, export="json"))
    assert response.mimetype == "application/json"
    assert response.headers["Content-Disposition"] == 'attachment; filename="power-plan.rack.json"'
    assert response.cache_control.no_store
    assert response.get_json() == {
        "type": "wolfworks.rack", "version": 1, "equipment": rows, "settings": BASE,
    }


def test_invalid_post_keeps_inputs_without_stale_results_or_download(client):
    response = client.post(PATH, data=form(device("500", peak="300", name="Keep me"), export="json"))
    assert response.status_code == 200
    assert response.mimetype == "text/html"
    assert 'role="alert"' in response.text and "Row 1 peak" in response.text
    assert 'value="Keep me"' in response.text and 'value="300"' in response.text
    assert 'id="rack-summary"' not in response.text
    assert "Content-Disposition" not in response.headers


def test_malformed_or_oversized_form_rejected(client):
    data = form(device(), device())
    data["hours"] = ["24"]
    assert "complete equipment rows" in client.post(PATH, data=data).text
    assert 'role="alert"' in client.post(PATH, data={}).text
    assert client.post(PATH, data={"name": "X" * (128 * 1024)}).status_code == 413
