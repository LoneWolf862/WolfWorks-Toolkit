"""Readable working for validated results. Use the calculator's own numbers and rounding."""


def explain(template, result, form):
    v = {k: format(n, ".10g") if isinstance(n, float) else n for k, n in result.items()}

    def steps(*rows):
        return [(title, expression.format_map(v)) for title, expression in rows]

    if template == "ohms_law":
        known = "".join(c for c, key in zip("VIRP", ("voltage", "current", "resistance", "power"))
                        if form.get(key, "").strip())
        resistance = ("R = V / I", "{voltage} ÷ {current} = {resistance} Ω")
        current = ("I = V / R", "{voltage} ÷ {resistance} = {current} A")
        power = ("P = V × I", "{voltage} × {current} = {power} W")
        pairs = {
            "VI": (resistance, power),
            "VR": (current, power),
            "VP": (("I = P / V", "{power} ÷ {voltage} = {current} A"), resistance),
            "IR": (("V = I × R", "{current} × {resistance} = {voltage} V"), power),
            "IP": (("V = P / I", "{power} ÷ {current} = {voltage} V"), resistance),
            "RP": (("V = √(P × R)", "√({power} × {resistance}) = {voltage} V"), current),
        }
        return steps(*pairs[known])
    if template == "voltage_divider":
        return steps(
            ("Series resistance", "{resistor_1} + {resistor_2} = {total_resistance} Ω"),
            ("I = Vin / (R1 + R2)", "{input_voltage} ÷ {total_resistance} = {current} A"),
            ("Unloaded Vout = I × R2", "{current} × {resistor_2} = {output_voltage} V"),
            ("Power in each resistor, P = I²R", "{current}² × {resistor_1} = {power_r1} W, {current}² × {resistor_2} = {power_r2} W"),
        )
    if template == "resistance":
        values = [format(n, ".10g") for n in result["resistors"]]
        answer = v["equivalent_resistance"]
        if result["configuration"] == "series":
            return [("Series resistance, R = Σ Ri", " + ".join(values) + f" = {answer} Ω")]
        terms = " + ".join("1/" + n for n in values)
        return [("Parallel resistance, 1/R = Σ (1/Ri)", f"1 ÷ ({terms}) = {answer} Ω")]
    if template == "analog_scaling":
        v["fraction"] = format(result["percentage"] / 100, ".10g")
        return steps(
            ("Fraction = (input − start) / input span", "({input_value} − {input_min}) ÷ ({input_max} − {input_min}) = {fraction}"),
            ("Output = start + fraction × output span", "{output_min} + {fraction} × ({output_max} − {output_min}) = {output_value}"),
        )
    if template == "adc_dac":
        rows = steps(
            ("Maximum code = 2ⁿ − 1", "2^{bits} − 1 = {max_count}"),
            ("Voltage per step = span / maximum code", "({max_voltage} − {min_voltage}) ÷ {max_count} ≈ {lsb} V"),
        )
        if "input_voltage" in result:
            rows += steps(
                ("Nearest code, ties to even", "round(({input_voltage} − {min_voltage}) ÷ {lsb}) = {digital_count}"),
                ("Quantized voltage", "{min_voltage} + {digital_count} × {lsb} ≈ {quantized_voltage} V"),
            )
        else:
            rows += steps(("Output = minimum + code × step", "{min_voltage} + {digital_count} × {lsb} ≈ {output_voltage} V"))
        return rows

    mode = result["mode"]
    if mode == "frequency_period":
        if result["direction"] == "period_to_frequency":
            return steps(("f = 1 / T", "1 ÷ {period} ≈ {frequency} Hz"))
        return steps(("T = 1 / f", "1 ÷ {frequency} ≈ {period} s"))
    if mode == "cycles_time":
        if result["direction"] == "time_to_cycles":
            return steps(("Cycles = clock × time", "{clock_frequency} × {time} ≈ {cycles} cycles"))
        return steps(("Time = cycles / clock", "{cycles} ÷ {clock_frequency} ≈ {time} s"))
    if mode == "clock_divider":
        return steps(
            ("Ideal divider = source / target", "{source_frequency} ÷ {target_frequency} ≈ {ideal_divider}"),
            ("Choose the integer giving the closest frequency", "{source_frequency} ÷ {divider} ≈ {actual_frequency} Hz"),
        )
    if mode == "timer":
        return steps(
            ("Round clock × delay to at least one cycle", "max(1, round({clock_frequency} × {target_time})) = {cycles}"),
            ("Zero-based terminal count", "{cycles} − 1 = {terminal_count}"),
            ("Actual delay", "{cycles} ÷ {clock_frequency} ≈ {actual_time} s"),
        )
    if mode == "pwm":
        return steps(
            ("Choose the period count giving the closest frequency", "{clock_frequency} ÷ {target_frequency} ≈ {ideal_period_counts} → {period_counts} counts"),
            ("Actual frequency = clock / counts", "{clock_frequency} ÷ {period_counts} ≈ {actual_frequency} Hz"),
            ("High counts = round(counts × duty / 100)", "round({period_counts} × {target_duty_cycle} ÷ 100) = {high_counts}"),
            ("Actual duty cycle", "{high_counts} ÷ {period_counts} × 100 ≈ {actual_duty_cycle}%"),
        )
    return steps(
        ("Ideal baud divider", "{clock_frequency} ÷ ({oversampling} × {target_baud}) ≈ {ideal_divider}"),
        ("Baud with the closest integer divider", "{clock_frequency} ÷ ({oversampling} × {divider}) ≈ {actual_baud} Bd"),
        ("Frame time = bits / actual baud", "{bits_per_frame} ÷ {actual_baud} ≈ {frame_time} s"),
    )
