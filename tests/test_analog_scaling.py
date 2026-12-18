import pytest

from wolfworks.electrical.calculations import calculate_linear_scaling


@pytest.mark.parametrize("direction, value, maximum, expected", [
    ("signal_to_engineering", "12", "100", "50 %"),
    ("engineering_to_signal", "50", "100", "12 mA"),
    ("engineering_to_signal", "-75", "-100", "16 mA"),
    ("signal_to_engineering", "4", "100", "0 %"),
])
def test_scale_saved_ranges_in_both_directions(client, direction, value, maximum, expected):
    response = client.post("/electrical/analog-scaling/", data={
        "direction": direction, "value_to_convert": value,
        "signal_min": "4", "signal_max": "20", "signal_unit": "mA",
        "engineering_min": "0", "engineering_max": maximum, "engineering_unit": "%",
    })
    assert response.status_code == 200
    assert f"<strong>{expected}</strong>" in response.text
    assert f'name="engineering_max" value="{maximum}"' in response.text
    assert 'id="range-source"' not in response.text


def test_scaling_error_keeps_custom_ranges(client):
    response = client.post("/electrical/analog-scaling/", data={
        "direction": "signal_to_engineering", "value_to_convert": "31",
        "signal_min": "1", "signal_max": "5", "signal_unit": "V",
        "engineering_min": "-10", "engineering_max": "80", "engineering_unit": "psi",
    })
    assert 'role="alert"' in response.text and "within the configured input range" in response.text
    assert 'name="engineering_unit" value="psi"' in response.text
    assert 'name="signal_min" value="1"' in response.text


def test_4_20ma_to_0_300psi():
    result = calculate_linear_scaling(
        14,
        4,
        20,
        0,
        300,
    )

    assert result["output_value"] == pytest.approx(187.5)
    assert result["percentage"] == pytest.approx(62.5)


def test_0_10v_to_0_100_percent():
    result = calculate_linear_scaling(
        5,
        0,
        10,
        0,
        100,
    )

    assert result["output_value"] == pytest.approx(50)
    assert result["percentage"] == pytest.approx(50)


def test_zero_percent():
    result = calculate_linear_scaling(
        4,
        4,
        20,
        0,
        300,
    )

    assert result["output_value"] == pytest.approx(0)
    assert result["percentage"] == pytest.approx(0)


def test_one_hundred_percent():
    result = calculate_linear_scaling(
        20,
        4,
        20,
        0,
        300,
    )

    assert result["output_value"] == pytest.approx(300)
    assert result["percentage"] == pytest.approx(100)


def test_reverse_scaling():
    result = calculate_linear_scaling(
        187.5,
        0,
        300,
        4,
        20,
    )

    assert result["output_value"] == pytest.approx(14)
    assert result["percentage"] == pytest.approx(62.5)


def test_negative_range():
    result = calculate_linear_scaling(
        0,
        -10,
        10,
        0,
        100,
    )

    assert result["output_value"] == pytest.approx(50)
    assert result["percentage"] == pytest.approx(50)


def test_raw_plc_counts():
    result = calculate_linear_scaling(
        16383.5,
        0,
        32767,
        0,
        100,
    )

    assert result["output_value"] == pytest.approx(50)
    assert result["percentage"] == pytest.approx(50)


def test_below_range_raises_error():
    with pytest.raises(
        ValueError,
        match="Input value must be within",
    ):
        calculate_linear_scaling(
            2,
            4,
            20,
            0,
            100,
        )


def test_above_range_raises_error():
    with pytest.raises(
        ValueError,
        match="Input value must be within",
    ):
        calculate_linear_scaling(
            22,
            4,
            20,
            0,
            100,
        )


def test_equal_input_limits_raise_error():
    with pytest.raises(ValueError):
        calculate_linear_scaling(
            5,
            10,
            10,
            0,
            100,
        )
