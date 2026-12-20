import math

from flask import render_template, request

from . import calculations as calc
from . import electrical_bp
from .explanations import explain
from .inputs import parse_integer, parse_number


def _number(field, unit=None, label=None):
    return parse_number(request.form.get(field, ""), label or field.replace("_", " "), unit)


def _integer(field, label, default=""):
    return parse_integer(request.form.get(field, default), label)


def _calculator(template, compute, **context):
    result = error = None
    if request.method == "POST":
        try:
            values = compute()
            if any(isinstance(v, float) and not math.isfinite(v) for v in values.values()):
                raise ValueError("Result is outside the supported numeric range.")
            result = values
        except ValueError as exc:
            error = str(exc)
        except ArithmeticError:
            error = "These values are outside the supported numeric range."

    return render_template(
        f"electrical/{template}.html", result=result, error=error,
        steps=explain(template, result, request.form) if result else [], **context
    )


@electrical_bp.get("/")
def index():
    return render_template("electrical/index.html")


@electrical_bp.get("/unit-converter/")
def unit_converter():
    return render_template("local_calculator.html", decoder=False)


@electrical_bp.route("/ohms-law/", methods=["GET", "POST"])
def ohms_law():
    def compute():
        units = {"voltage": "V", "current": "A", "resistance": "Ω", "power": "W"}
        known = {
            field: _number(field, unit)
            for field, unit in units.items() if request.form.get(field, "").strip()
        }
        return calc.calculate_ohms_law(**known)

    return _calculator("ohms_law", compute)


@electrical_bp.route("/voltage-divider/", methods=["GET", "POST"])
def voltage_divider():
    def compute():
        return calc.calculate_voltage_divider(
            _number("input_voltage", "V"),
            _number("resistor_1", "Ω", "R1"),
            _number("resistor_2", "Ω", "R2"),
        )

    return _calculator("voltage_divider", compute)


@electrical_bp.route("/resistance/", methods=["GET", "POST"])
def resistance():
    def compute():
        tokens = request.form.get("resistors", "").replace(",", " ").split()
        values = [
            parse_number(token, f"resistor {i}", "Ω")
            for i, token in enumerate(tokens, start=1)
        ]
        return calc.calculate_resistance(values, request.form.get("configuration", ""))

    return _calculator("resistance", compute)


@electrical_bp.route("/adc-dac/", methods=["GET", "POST"])
def adc_dac():
    kind = request.form.get("calculation_type")

    def compute():
        if kind not in ("adc", "dac"):
            raise ValueError("Invalid calculation type.")
        low = _number(f"{kind}_min_voltage", label="minimum voltage")
        high = _number(f"{kind}_max_voltage", label="maximum voltage")
        bits = _integer(f"{kind}_bits", "resolution")
        if kind == "adc":
            return calc.calculate_adc(_number("adc_input_voltage", label="input voltage"), low, high, bits)
        return calc.calculate_dac(_integer("dac_digital_count", "digital count"), low, high, bits)

    return _calculator(
        "adc_dac", compute, calculation_type=kind, max_resolution=calc.MAX_RESOLUTION
    )


@electrical_bp.route("/analog-scaling/", methods=["GET", "POST"])
def analog_scaling():
    direction = request.form.get("direction", "signal_to_engineering")

    def compute():
        value = _number("value_to_convert", label="value to convert")
        signal = (_number("signal_min"), _number("signal_max"))
        engineering = (_number("engineering_min"), _number("engineering_max"))
        if direction == "signal_to_engineering":
            return calc.calculate_linear_scaling(value, *signal, *engineering)
        if direction == "engineering_to_signal":
            return calc.calculate_linear_scaling(value, *engineering, *signal)
        raise ValueError("Invalid scaling direction.")

    return _calculator(
        "analog_scaling", compute, direction=direction,
        signal_unit=request.form.get("signal_unit", "").strip(),
        engineering_unit=request.form.get("engineering_unit", "").strip(),
    )


def _frequency(field):
    return calc.frequency_to_hz(_number(field), request.form.get(field + "_unit", "Hz"))


def _seconds(field):
    return calc.time_to_seconds(_number(field), request.form.get(field + "_unit", "s"))


def _timing_result():
    mode = request.form.get("mode", "frequency_period")
    if mode == "frequency_period":
        direction = request.form.get("direction", "frequency_to_period")
        if direction == "frequency_to_period":
            frequency = _frequency("frequency")
            period = calc.calculate_period(frequency)
        elif direction == "period_to_frequency":
            period = _seconds("period")
            frequency = calc.calculate_frequency(period)
        else:
            raise ValueError("Invalid conversion direction.")
        return dict(mode=mode, direction=direction, frequency=frequency, period=period)

    if mode == "cycles_time":
        direction = request.form.get("direction", "cycles_to_time")
        clock = _frequency("clock_frequency")
        if direction == "cycles_to_time":
            cycles = _number("cycles", label="clock cycles")
            time = calc.calculate_cycles_to_time(clock, cycles)
        elif direction == "time_to_cycles":
            time = _seconds("time")
            cycles = calc.calculate_time_to_cycles(clock, time)
        else:
            raise ValueError("Invalid conversion direction.")
        return dict(mode=mode, direction=direction, clock_frequency=clock, cycles=cycles, time=time)

    if mode == "clock_divider":
        source = _frequency("source_frequency")
        target = _frequency("target_frequency")
        return dict(mode=mode, source_frequency=source, target_frequency=target,
                    **calc.calculate_clock_divider(source, target))

    if mode == "timer":
        clock = _frequency("clock_frequency")
        delay = _seconds("target_time")
        result = calc.calculate_timer(clock, delay)
        return dict(mode=mode, clock_frequency=clock, target_time=delay,
                    terminal_count=result["cycles"] - 1, **result)

    if mode == "pwm":
        clock = _frequency("clock_frequency")
        target = _frequency("target_frequency")
        duty = _number("duty_cycle")
        return dict(mode=mode, clock_frequency=clock, target_frequency=target,
                    target_duty_cycle=duty, **calc.calculate_pwm(clock, target, duty))

    if mode == "uart":
        clock = _frequency("uart_clock_frequency")
        target = _number("target_baud")
        oversampling = _integer("oversampling", "oversampling", "16")
        data_bits = _integer("data_bits", "data bits", "8")
        parity = request.form.get("parity", "none")
        stop_bits = parse_number(request.form.get("stop_bits", "1"), "stop bits")
        if (oversampling not in (4, 8, 16) or not 5 <= data_bits <= 9
                or parity not in ("none", "odd", "even") or stop_bits not in (1, 1.5, 2)):
            raise ValueError("Choose valid UART settings.")
        baud = calc.uart_baud_rate(clock, target, oversampling)
        frame = calc.uart_frame_timing(baud["actual_baud"], data_bits, parity != "none", stop_bits)
        return dict(mode=mode, clock_frequency=clock, target_baud=target, oversampling=oversampling,
                    data_bits=data_bits, parity=parity, stop_bits=stop_bits, **baud, **frame)

    raise ValueError("Invalid clock calculation mode.")


@electrical_bp.route("/clock-timing/", methods=["GET", "POST"])
def clock_timing():
    return _calculator("clock_timing", _timing_result)
