// The first entry in each group is its base unit. Each factor is the number
// of base units per named unit. US liquid measures and mechanical hp are explicit.
export const quantities = {
    Voltage: {V: 1, "µV": 1e-6, mV: .001, kV: 1000, MV: 1e6},
    Current: {A: 1, nA: 1e-9, "µA": 1e-6, mA: .001, kA: 1000},
    Resistance: {"Ω": 1, "mΩ": .001, "kΩ": 1000, "MΩ": 1e6},
    Capacitance: {F: 1, pF: 1e-12, nF: 1e-9, "µF": 1e-6, mF: .001},
    Inductance: {H: 1, nH: 1e-9, "µH": 1e-6, mH: .001},
    Frequency: {Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9, rpm: 1/60, "rad/s": 1/(2*Math.PI)},
    Time: {s: 1, ns: 1e-9, "µs": 1e-6, ms: .001, min: 60, h: 3600, d: 86400},
    Power: {W: 1, mW: .001, kW: 1000, MW: 1e6, "hp (mechanical)": 745.69987158227, "BTU (IT)/h": 1055.05585262/3600},
    Energy: {J: 1, kJ: 1000, MJ: 1e6, Wh: 3600, kWh: 3.6e6, "BTU (IT)": 1055.05585262},
    Temperature: {K: 1, "°C": 1, "°F": 5/9, "°R": 5/9},
    "Temperature difference": {K: 1, "Δ°C": 1, "Δ°F": 5/9},
    Pressure: {Pa: 1, kPa: 1000, MPa: 1e6, bar: 1e5, mbar: 100, psi: 6894.757293168, atm: 101325, Torr: 101325/760},
    Length: {m: 1, "µm": 1e-6, mm: .001, cm: .01, km: 1000, in: .0254, ft: .3048, yd: .9144, mi: 1609.344, mil: .0000254},
    Area: {"m²": 1, "mm²": 1e-6, "cm²": .0001, "in²": .0254**2, "ft²": .3048**2},
    Volume: {"m³": 1, mL: 1e-6, L: .001, "in³": .0254**3, "ft³": .3048**3, "US gal": .003785411784},
    "Volume flow": {"m³/s": 1, "m³/h": 1/3600, "L/s": .001, "L/min": .001/60, "US gal/min": .003785411784/60, "ft³/min": .3048**3/60},
    Mass: {kg: 1, mg: 1e-6, g: .001, lb: .45359237, oz: .45359237/16, t: 1000},
    Speed: {"m/s": 1, "km/h": 1/3.6, "ft/s": .3048, mph: .44704},
    Force: {N: 1, kN: 1000, lbf: 4.4482216152605, kgf: 9.80665},
    Torque: {"N·m": 1, "N·cm": .01, "lbf·ft": 4.4482216152605*.3048, "lbf·in": 4.4482216152605*.0254},
};
const zero = {"°C": -273.15, "°F": -459.67, K: 0, "°R": 0};
const display = n => String(Number(n.toPrecision(12)));

export function convertUnits({quantity, input_value, from_unit: from, to_unit: to}) {
    if (!Object.hasOwn(quantities, quantity)) throw new Error("Choose a quantity.");
    const units = quantities[quantity];
    if (!Object.hasOwn(units, from) || !Object.hasOwn(units, to)) throw new Error("Choose units for this quantity.");
    const text = input_value.trim();
    const value = Number(text);
    if (text.length > 64 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)
        || !Number.isFinite(value) || (value === 0 && /[1-9]/.test(text.split(/e/i)[0]))) {
        throw new Error("Enter a finite decimal value, such as 12.5 or 4.7e-3.");
    }
    const temp = quantity === "Temperature";
    const a = temp ? zero[from] : 0;
    const b = temp ? zero[to] : 0;
    if (temp && value < a) throw new Error("Temperature cannot be below absolute zero (" + a + " " + from + ").");
    const baseUnit = Object.keys(units)[0];
    const base = (value - a) * units[from];
    let result = from === to ? value : base / units[to] + b;
    if (temp && from !== to && b && Math.abs(result) <= 2 * Math.abs(b) * Number.EPSILON) result = 0;
    if (!Number.isFinite(base) || !Number.isFinite(result) || (!temp && result === 0 && value !== 0)) {
        throw new Error("This conversion is outside the supported numeric range.");
    }
    const steps = [
        ["Convert " + from + " to " + baseUnit, (a ? "(" + text + " + " + -a + ")" : text)
            + " × " + display(units[from]) + " ≈ " + display(base) + " " + baseUnit],
        ["Convert " + baseUnit + " to " + to, display(base) + " ÷ " + display(units[to])
            + (b ? " − " + -b : "") + " ≈ " + display(result) + " " + to],
    ];
    return {result, answer: display(result) + " " + to, base: display(base) + " " + baseUnit, steps};
}
