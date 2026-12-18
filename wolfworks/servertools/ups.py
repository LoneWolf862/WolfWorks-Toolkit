"""UPS output capacity and constant-load runtime estimates."""

from dataclasses import dataclass
from decimal import Decimal

from .calculations import MAX_ROWS, number


MAX_POINTS = 32
MAX_CURVE_LENGTH = 2048
MAX_LOAD = MAX_ROWS * 10000 * 1000000  # Same limit as the rack inventory.
EATON_CHARTS = (
    "https://www.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/"
    "backup-power-ups/eaton-9px-ups/eaton-9px-1-3k-timecurrentcurves-en.pdf"
)


@dataclass(frozen=True)
class Profile:
    label: str
    watts: Decimal
    va: Decimal
    curve: tuple[tuple[Decimal, Decimal], ...] = ()
    output_wh: Decimal | None = None
    source: str | None = None


def _eaton(rating, page, times):
    """Eaton 9PX 1–3 kVA, pages 3–6. The horizontal axis is percent of rated load."""
    percentages = (5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100)
    points = tuple((Decimal(pct * rating) / 100, Decimal(minutes))
                   for pct, minutes in zip(percentages, times, strict=True))
    battery = "internal battery" if page in (3, 5) else "1 external module"
    return Profile(f"Eaton 9PX {rating} · {battery}", Decimal(rating), Decimal(rating),
                   curve=points, source=f"{EATON_CHARTS}#page={page}")


PROFILES = {
    "9px2200": _eaton(2200, 5, [120, 59, 29, 19, "13.5", 10, "7.5", 6, 5, 4, "3.5"]),
    "9px2200-1": _eaton(2200, 6, [562, 281, 141, 92, 67, 52, 42, 35, 30, 26, 23]),
    "9px1500": _eaton(1500, 3, [145, 74, 38, 25, 19, 14, "10.5", "8.5", 7, 6, 5]),
    "9px1500-1": _eaton(1500, 4, [542, 274, 142, 96, 71, 55, 45, 38, 32, 28, 25]),
}


def parse_curve(raw, rating):
    """Accept two columns copied from a data sheet, including descending tables."""
    if len(raw) > MAX_CURVE_LENGTH:
        raise ValueError(f"Keep the runtime table within {MAX_CURVE_LENGTH:,} characters.")
    points = {}
    for line_number, line in enumerate(raw.splitlines(), 1):
        if not line.strip():
            continue
        fields = line.split(",") if "," in line else line.split()
        if len(fields) != 2:
            raise ValueError(f"Enter watts and minutes on line {line_number}, for example 500, 18.")
        watts = number(fields[0], f"watts on line {line_number}", 0.000001, rating)
        minutes = number(fields[1], f"minutes on line {line_number}", 0.000001, 100000)
        if watts in points:
            raise ValueError(f"Line {line_number} repeats a load. Use one runtime per wattage.")
        points[watts] = minutes
    if not 2 <= len(points) <= MAX_POINTS:
        raise ValueError(f"Enter 2 to {MAX_POINTS} load and runtime pairs.")
    ordered = tuple(sorted(points.items()))
    if any(t2 > t1 for (_, t1), (_, t2) in zip(ordered, ordered[1:])):
        raise ValueError("Check the runtime table. Minutes cannot increase as watts increase.")
    return ordered


def get_profile(data):
    key = data.get("profile")
    if key in PROFILES:
        return PROFILES[key]
    if key not in ("curve", "energy"):
        raise ValueError("Choose a UPS example, a custom runtime table or usable battery energy.")
    watts = number(data.get("rated_w"), "UPS watts", 0.01, 10000000)
    va = number(data.get("rated_va"), "UPS VA", 0.01, 10000000)
    if watts > va:
        raise ValueError("The UPS watt rating cannot exceed its VA rating. Check both ratings.")
    if key == "curve":
        return Profile("Custom runtime table", watts, va, curve=parse_curve(data.get("curve", ""), watts))
    usable_wh = number(data.get("battery_wh"), "usable battery energy in Wh", 0.01, 100000000)
    efficiency = number(data.get("efficiency"), "net efficiency", 0.01, 100)
    return Profile("Usable battery energy", watts, va, output_wh=usable_wh * efficiency / 100)


@dataclass(frozen=True)
class Load:
    typical: Decimal
    peak: Decimal
    power_factor: Decimal
    headroom: Decimal
    shutdown: Decimal
    reduction: Decimal

    @property
    def planned(self):
        return self.peak * (1 + self.headroom / 100)


def get_load(data):
    typical = number(data.get("typical"), "typical watts", 0, MAX_LOAD)
    peak = number(data.get("peak") or typical, "peak watts", 0, MAX_LOAD)
    if peak < typical:
        raise ValueError("Peak watts must be at least the typical watts.")
    return Load(
        typical, peak,
        number(data.get("power_factor"), "load power factor", 0.01, 1),
        number(data.get("headroom"), "headroom", 0, 200),
        number(data.get("shutdown"), "shutdown time in minutes", 0, 100000),
        number(data.get("reduction"), "runtime reduction", 0, 100),
    )


@dataclass(frozen=True)
class Demand:
    label: str
    watts: Decimal
    va: Decimal
    watts_percent: Decimal
    va_percent: Decimal
    exceeded: str


def demand(label, watts, factor, profile):
    # Compare before division and rounding, including when PF is very close to the limit.
    limits = []
    if watts > profile.watts:
        limits.append("W")
    if watts > profile.va * factor:
        limits.append("VA")
    va = watts / factor
    return Demand(label, watts, va, 100 * watts / profile.watts, 100 * va / profile.va,
                  " and ".join(limits))


@dataclass(frozen=True)
class Runtime:
    demand: Demand
    issue: str = ""
    nominal: Decimal | None = None
    minutes: Decimal | None = None
    available: Decimal | None = None
    shortfall: Decimal | None = None
    # Adjacent data points let the user check the estimate against the source.
    points: tuple[tuple[Decimal, Decimal], ...] = ()


def estimate(row, load, profile):
    if row.exceeded:
        return Runtime(row, f"Exceeds {row.exceeded} rating")
    if not row.watts:
        return Runtime(row, "No load")
    points = ()
    if profile.output_wh is not None:
        minutes = 60 * profile.output_wh / row.watts
    else:
        curve = profile.curve
        if row.watts < curve[0][0] or row.watts > curve[-1][0]:
            return Runtime(row, "Outside runtime table")
        for i, (watts, time) in enumerate(curve):
            if row.watts == watts:
                minutes = time
                points = (curve[i],)
                break
            if row.watts < watts:
                lower, longer = curve[i - 1]
                minutes = longer + (time - longer) * (row.watts - lower) / (watts - lower)
                points = (curve[i - 1], curve[i])
                break
    reduced = minutes * (100 - load.reduction) / 100
    return Runtime(row, nominal=minutes, minutes=reduced, available=max(Decimal(0), reduced - load.shutdown),
                   shortfall=max(Decimal(0), load.shutdown - reduced), points=points)


@dataclass(frozen=True)
class UPSPlan:
    profile: Profile
    load: Load
    capacity: tuple[Demand, ...]
    runtimes: tuple[Runtime, ...]


def calculate_ups(data):
    load = get_load(data)
    profile = get_profile(data)
    capacity = tuple(demand(label, watts, load.power_factor, profile) for label, watts in (
        ("Typical", load.typical), ("Peak", load.peak), ("With headroom", load.planned)
    ))
    # Headroom is spare capacity. Only estimate runtime for actual loads.
    runtimes = tuple(estimate(row, load, profile) for row in capacity[:2])
    return UPSPlan(profile, load, capacity, runtimes)
