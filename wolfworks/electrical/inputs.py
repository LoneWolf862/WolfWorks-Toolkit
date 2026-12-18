"""Parse user-entered quantities, keeping SI prefixes case sensitive."""

import math
import re

PREFIXES = {
    "p": 1e-12, "n": 1e-9, "u": 1e-6, "µ": 1e-6, "μ": 1e-6,
    "m": 1e-3, "": 1, "k": 1e3, "K": 1e3, "M": 1e6, "G": 1e9, "T": 1e12,
}
QUANTITY = re.compile(
    r"([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)"
    r"\s*([pnuµμmkKMGT]?)\s*([a-zA-ZΩΩ]*)"
)


def parse_number(raw, label, unit=None):
    """Use bare numbers for fields with a unit selector. Accept SI in fixed-unit fields."""
    raw = raw.strip()
    if not raw:
        raise ValueError(f"Enter a value for {label}.")
    match = QUANTITY.fullmatch(raw)
    if not match:
        raise ValueError(f"Enter a valid number for {label}.")
    magnitude, prefix, suffix = match.groups()
    allowed = {"Ω", "Ω", "ohm", "ohms"} if unit == "Ω" else {unit}
    if (prefix and not unit) or (suffix and suffix not in allowed and suffix.lower() not in allowed):
        expected = f" in {unit}" if unit else " without a unit suffix"
        raise ValueError(f"Enter {label}{expected}.")
    value = float(magnitude) * PREFIXES[prefix]
    if not math.isfinite(value):
        raise ValueError(f"Enter a finite value for {label}.")
    return value


def parse_integer(raw, label):
    try:
        return int(raw.strip())
    except ValueError:
        raise ValueError(f"Enter a whole number for {label}.") from None
