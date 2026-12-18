"""Single-phase AC planning with wall power in watts and energy in kWh."""

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
import re


MAX_ROWS = 64
BTU_PER_HOUR_PER_WATT = Decimal("3.412141633")
COMMON_VOLTS = (120, 208, 230, 240)
NUMBER = re.compile(r"(?:[0-9]{1,12}(?:\.[0-9]{0,6})?|\.[0-9]{1,6})")


def number(raw, label, low, high):
    text = str(raw).strip()
    if not NUMBER.fullmatch(text):
        raise ValueError(f"Enter {label} as a number with up to six decimal places.")
    value = Decimal(text)
    if not Decimal(str(low)) <= value <= high:
        raise ValueError(f"Enter {label} between {low} and {high:,}.")
    return value


def display(value, places=2):
    """Round only at display time. Retain significant small nonzero readings."""
    value = Decimal(value)
    unit = Decimal(1).scaleb(-places)
    rounded = value.quantize(unit, rounding=ROUND_HALF_UP)
    if value and not rounded:
        return f"{value:.2g}"
    return f"{rounded:,.{places}f}"


@dataclass(frozen=True)
class Equipment:
    name: str
    quantity: int
    watts: Decimal
    peak: Decimal
    hours: Decimal

    @property
    def running_watts(self):
        return self.quantity * self.watts

    @property
    def peak_watts(self):
        return self.quantity * self.peak

    @property
    def daily_kwh(self):
        return self.running_watts * self.hours / 1000


def parse_equipment(rows):
    if not 1 <= len(rows) <= MAX_ROWS:
        raise ValueError(f"Use between 1 and {MAX_ROWS} equipment rows.")
    items = []
    for i, row in enumerate(rows, 1):
        prefix = f"Row {i}"
        name = str(row["name"]).strip() or f"Device {i}"
        if not name.isprintable() or len(name) > 60:
            raise ValueError(f"{prefix} needs a single-line equipment name of up to 60 characters.")
        quantity = str(row["quantity"]).strip()
        if not re.fullmatch(r"[0-9]{1,5}", quantity) or not 1 <= int(quantity) <= 10000:
            raise ValueError(f"{prefix} needs a whole quantity between 1 and 10,000.")
        watts = number(row["watts"], f"typical watts for row {i}", 0, 1000000)
        peak = watts if not str(row["peak"]).strip() else number(
            row["peak"], f"peak watts for row {i}", 0, 1000000
        )
        if peak < watts:
            raise ValueError(f"{prefix} peak watts must be at least the typical watts.")
        hours = number(row["hours"], f"hours per day for row {i}", 0, 24)
        items.append(Equipment(name, int(quantity), watts, peak, hours))
    return items


@dataclass(frozen=True)
class RackPlan:
    equipment: list[Equipment]
    voltage: Decimal
    circuit_amps: Decimal
    limit_percent: Decimal
    power_factor: Decimal
    headroom: Decimal
    rate: Decimal

    @property
    def running_watts(self):
        return sum(item.running_watts for item in self.equipment)

    @property
    def peak_watts(self):
        return sum(item.peak_watts for item in self.equipment)

    @property
    def reserve_watts(self):
        return self.peak_watts * self.headroom / 100

    @property
    def planned_watts(self):
        return self.peak_watts + self.reserve_watts

    @property
    def planned_va(self):
        return self.planned_watts / self.power_factor

    @property
    def rated_watts(self):
        return self.circuit_amps * self.voltage * self.power_factor

    @property
    def target_amps(self):
        return self.circuit_amps * self.limit_percent / 100

    @property
    def target_watts(self):
        return self.rated_watts * self.limit_percent / 100

    @property
    def margin_watts(self):
        return self.target_watts - self.planned_watts

    @property
    def capacity_status(self):
        # Compare watts before rounding or dividing. A close overload must stay visible.
        if self.peak_watts > self.rated_watts:
            return "Peak exceeds rating"
        if self.planned_watts > self.rated_watts:
            return "Plan exceeds rating"
        if self.margin_watts < 0:
            return "Above target"
        return "At target" if self.margin_watts == 0 else "Below target"

    def amps(self, watts, voltage=None):
        return watts / ((self.voltage if voltage is None else voltage) * self.power_factor)

    def utilization(self, watts):
        return 100 * watts / self.rated_watts

    @property
    def voltage_comparison(self):
        return [
            (v, self.amps(self.running_watts, v), self.amps(self.peak_watts, v),
             self.amps(self.planned_watts, v))
            for v in sorted(set(COMMON_VOLTS) | {self.voltage})
        ]

    @property
    def daily_kwh(self):
        # Each row has its own duty schedule. Reserve and peak power are not billed.
        return sum(item.daily_kwh for item in self.equipment)

    @property
    def energy_costs(self):
        day = self.daily_kwh
        year = day * 365
        # Divide the cost last so repeating monthly kWh cannot move a half-cent tie.
        annual_cost = year * self.rate
        return [
            ("Day", day, day * self.rate),
            ("Avg. month", year / 12, annual_cost / 12),
            ("Year", year, annual_cost),
        ]

    @property
    def running_heat(self):
        return self.running_watts * BTU_PER_HOUR_PER_WATT

    @property
    def peak_heat(self):
        return self.peak_watts * BTU_PER_HOUR_PER_WATT


def calculate_plan(rows, settings):
    """Check all numeric inputs before calculating a single shared circuit."""
    return RackPlan(
        equipment=parse_equipment(rows),
        voltage=number(settings["voltage"], "supply voltage", 1, 1000),
        circuit_amps=number(settings["circuit_amps"], "circuit amps", 0.01, 10000),
        limit_percent=number(settings["limit_percent"], "target percentage", 0.01, 100),
        power_factor=number(settings["power_factor"], "power factor", 0.01, 1),
        headroom=number(settings["headroom"], "headroom percentage", 0, 200),
        rate=number(settings["rate"], "electricity rate", 0, 1000),
    )
