import math

import pytest

from wolfworks.electrical import calculations as calc
from wolfworks.electrical.inputs import parse_number


@pytest.mark.parametrize("raw,unit,value", [
    ("4.7kΩ", "Ω", 4700), ("1K", "Ω", 1000), ("2.2 MOhms", "Ω", 2.2e6),
    ("50m", "Ω", 0.05), ("5e-3", "V", 0.005), (" 20mA ", "A", 0.02),
    ("300uA", "A", 0.0003), ("300µA", "A", 0.0003), ("3.3 V", "V", 3.3),
])
def test_engineering_notation(raw, unit, value):
    assert parse_number(raw, "input", unit) == pytest.approx(value)


@pytest.mark.parametrize("raw", ["", "4.7kV", "nan", "Infinity", "1e999", "20pA", "4k7"])
def test_bad_resistance_is_rejected(raw):
    with pytest.raises(ValueError):
        parse_number(raw, "resistance", "Ω")


def test_ohms_law_zero_power_does_not_crash_or_clear_input(client):
    response = client.post("/electrical/ohms-law/", data={"voltage": "12", "power": "0"})
    assert response.status_code == 200
    assert "No finite resistance" in response.text
    assert 'value="12"' in response.text
    assert 'value="0"' in response.text
    assert 'class="result"' not in response.text


@pytest.mark.parametrize("fields,expected", [
    ({"voltage": "12", "current": "2"}, ["6 Ω", "24 W"]),
    ({"voltage": "12 V", "current": "20mA"}, ["600 Ω", "240 mW"]),
    ({"resistance": "4.7kΩ", "power": "0"}, ["0 V", "0 A"]),
    ({"voltage": "-12", "current": "-2"}, ["6 Ω", "24 W"]),
])
def test_ohms_law_valid_inputs(client, fields, expected):
    html = client.post("/electrical/ohms-law/", data=fields).text
    for display in expected:
        assert display in html


@pytest.mark.parametrize("path,data", [
    ("ohms-law", {"voltage": "-12", "current": "2"}),
    ("ohms-law", {"voltage": "1e309", "current": "2"}),
    ("ohms-law", {"current": "2", "power": "0"}),
    ("voltage-divider", {"input_voltage": "5"}),
    ("voltage-divider", {"input_voltage": "4", "resistor_1": "NaN", "resistor_2": "10"}),
    ("resistance", {"resistors": "1k, bad", "configuration": "parallel"}),
    ("analog-scaling", {"value_to_convert": "1", "signal_min": "nan"}),
    ("adc-dac", {"calculation_type": "adc", "adc_bits": "9999999", "adc_input_voltage": "0.5",
                 "adc_min_voltage": "0", "adc_max_voltage": "1"}),
    ("adc-dac", {"calculation_type": "dac", "dac_digital_count": "3.5",
                 "dac_bits": "12", "dac_min_voltage": "0", "dac_max_voltage": "5"}),
    ("clock-timing", {"mode": "cycles_time", "clock_frequency": "50", "cycles": ""}),
    ("clock-timing", {"mode": "timer", "target_time": "1e300", "clock_frequency": "1e300"}),
    ("clock-timing", {"mode": "frequency_period", "frequency": "1e308", "frequency_unit": "GHz"}),
    ("clock-timing", {"mode": "uart", "target_baud": "9600", "uart_clock_frequency": "1e6", "parity": "bad"}),
])
def test_invalid_inputs_return_readable_errors(client, path, data):
    response = client.post(f"/electrical/{path}/", data=data)
    assert response.status_code == 200
    assert 'role="alert"' in response.text
    assert "could not convert" not in response.text
    assert 'class="result"' not in response.text


def test_resistance_prefixes_and_divider_form(client):
    html = client.post("/electrical/resistance/", data={
        "resistors": "4.7kΩ, 4700", "configuration": "parallel",
    }).text
    assert "2.35 kΩ" in html
    html = client.post("/electrical/voltage-divider/", data={
        "input_voltage": "12V", "resistor_1": "1k", "resistor_2": "2kΩ",
    }).text
    assert "8 V" in html and "4 mA" in html
    assert html.count("<form ") == html.count("</form>") == 1


@pytest.mark.parametrize("bits", [0, 1.5, 33, 10000000, True])
def test_resolution_checked_before_exponentiation(bits):
    with pytest.raises(ValueError):
        calc.calculate_adc(1, 0, 5, bits)
    with pytest.raises(ValueError):
        calc.calculate_dac(1, 0, 5, bits)


def test_32_bit_endpoints():
    count = 2**32 - 1
    assert calc.calculate_adc(5, 0, 5, 32)["digital_count"] == count
    assert calc.calculate_dac(count, 0, 5, 32)["output_voltage"] == 5


@pytest.mark.parametrize("bad", [math.inf, -math.inf, math.nan])
def test_nonfinite_values_rejected_in_calculation_layer(bad):
    for function, args in [
        (calc.calculate_ohms_law, (bad, 1)),
        (calc.calculate_linear_scaling, (bad, 0, 10, 0, 1)),
        (calc.calculate_voltage_divider, (1, bad, 10)),
        (calc.calculate_resistance, ([1, bad], "series")),
        (calc.calculate_adc, (1, 0, bad, 12)),
        (calc.calculate_dac, (0, 0, bad, 12)),
        (calc.calculate_clock_divider, (100, bad)),
        (calc.calculate_pwm, (100, 5, bad)),
        (calc.uart_baud_rate, (bad, 100)),
    ]:
        with pytest.raises(ValueError):
            function(*args)


@pytest.mark.parametrize("source,target,divider", [
    (50e6, 20e6, 3), (12, 5, 3), (12, 5.5, 2), (1, 1, 1), (14, 10, 2),
])
def test_dividers_minimize_actual_frequency_error(source, target, divider):
    assert calc.calculate_clock_divider(source, target)["divider"] == divider
    assert calc.calculate_pwm(source, target, 50)["period_counts"] == divider
    assert calc.uart_baud_rate(16 * source, target, 16)["divider"] == divider


def test_uart_rejects_above_max_even_when_divider_rounds_to_one():
    with pytest.raises(ValueError):
        calc.uart_baud_rate(16e6, 1.1e6, 16)


def test_clock_cycles_mode_marks_one_direction(client):
    page = client.post("/electrical/clock-timing/", data={
        "mode": "cycles_time", "clock_frequency": 50, "clock_frequency_unit": "MHz",
        "direction": "time_to_cycles", "time": 250, "time_unit": "us",
    })
    assert page.text.count("checked") == 1
    assert "12500" in page.text
    assert 'data-direction="time_to_cycles"' in page.text
