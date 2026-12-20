import {test} from "node:test";
import assert from "node:assert/strict";
import {decodeRegister, orders, toggleBit} from "../wolfworks/static/js/registers.mjs";
import {convertUnits, quantities} from "../wolfworks/static/js/units.mjs";
import {values} from "../wolfworks/static/js/reports.mjs";

const decode = (register_value, representation = "hex", byte_order = "ABCD") =>
    decodeRegister({register_value, representation, byte_order, width: byte_order.length * 8});

test("all 32-bit byte orders decode the same float and encode wire bytes", () => {
    for (const [order, input] of Object.entries({
        ABCD: "41 48 00 00", BADC: "48 41 00 00", CDAB: "00 00 41 48", DCBA: "00 00 48 41",
    })) {
        const d = decode(input, "hex", order);
        assert.equal(d.float, "12.5");
        assert.equal(d.hex, "41 48 00 00");
        assert.equal(d.wire, input);
        assert.equal(decode("12.5", "float", order).wire, input);
        assert.equal(decode(d.words, "words", order).float, "12.5");
        assert.equal(decode(toggleBit(d, order, 31), "hex", order).float, "-12.5");
        assert.ok(d.steps.at(-1)[1].endsWith("12.5"));
    }
});

test("16-bit words support signed values, prefixes, binary and bit editing", () => {
    assert.equal(decode("0x0080", "hex", "BA").signed, "-32768");
    assert.equal(decode("0b1111_1111 1111_1111", "binary", "AB").signed, "-1");
    const d = decode("-1", "integer", "AB");
    assert.equal(d.words, "65535");
    assert.equal(d.float, null);
    assert.equal(toggleBit(d, "AB", 0), "FF FE");
    assert.throws(() => toggleBit(d, "AB", 16));
});

test("64-bit values preserve all bits across byte permutations and signed boundaries", () => {
    for (const order of orders(64).keys()) {
        const d = decode("18446744073709551615", "integer", order);
        assert.equal(d.signed, "-1");
        assert.equal(d.unsigned, "18446744073709551615");
        assert.equal(d.float, "NaN");
        assert.equal(decode("-9223372036854775808", "integer", order).hex, "80 00 00 00 00 00 00 00");
        const f = decode(String(Math.PI), "float", order);
        assert.equal(decode(f.wire, "hex", order).float, String(Math.PI));
    }
});

test("IEEE 754 special values are readable without accepting nonfinite numeric inputs", () => {
    assert.equal(decode("7f800000").float, "Infinity");
    assert.equal(decode("ff800000").float, "-Infinity");
    assert.equal(decode("80000000").float, "-0");
    assert.equal(decode("1").float, String(2 ** -149));
    assert.equal(decode("-0", "float").hex, "80 00 00 00");
});

test("decoder rejects overflow, partial words, invalid orders and malformed inputs", () => {
    for (const args of [
        ["FFFFFFFFF"], ["-1"], ["0x"], ["G"], ["0b102", "binary"], ["1", "words"],
        ["65536 0", "words"], ["-32769", "integer", "AB"], ["65536", "integer", "AB"],
        ["18446744073709551616", "integer", "ABCDEFGH"], ["1.1", "integer"], ["NaN", "float"],
        ["1e40", "float"], ["1e-50", "float"], ["0", "float", "AB"], ["0", "hex", "AAAA"],
    ]) assert.throws(() => decode(...args), args.join(" "));
});

const convert = (quantity, input, from_unit, to_unit) =>
    convertUnits({quantity, input_value: String(input), from_unit, to_unit});
const close = (n, expected) => assert.ok(Math.abs(n - expected) <= Math.max(1, Math.abs(expected)) * 1e-12, n + " ≠ " + expected);

test("known engineering conversions use the selected scale and dimension", () => {
    for (const [quantity, n, from, to, expected] of [
        ["Voltage", "2.5e-3", "V", "mV", 2.5], ["Current", 4, "mA", "A", .004],
        ["Resistance", 10, "MΩ", "kΩ", 10000], ["Pressure", 100, "psi", "bar", 6.894757293168],
        ["Power", 1, "hp (mechanical)", "W", 745.69987158227], ["Energy", 1, "kWh", "MJ", 3.6],
        ["Length", 1, "in", "mm", 25.4], ["Volume flow", 1, "US gal/min", "L/min", 3.785411784],
        ["Frequency", 60, "rpm", "Hz", 1], ["Torque", 12, "lbf·in", "lbf·ft", 1],
    ]) close(convert(quantity, n, from, to).result, expected);
});

test("absolute temperatures and differences have separate rules", () => {
    assert.equal(convert("Temperature", 32, "°F", "°C").answer, "0 °C");
    assert.equal(convert("Temperature", -40, "°C", "°F").answer, "-40 °F");
    assert.equal(convert("Temperature", -459.67, "°F", "K").answer, "0 K");
    assert.equal(convert("Temperature difference", -10, "Δ°C", "Δ°F").answer, "-18 Δ°F");
    assert.throws(() => convert("Temperature", -273.151, "°C", "K"), /absolute zero/);
});

test("all offered unit pairs round-trip and display working", () => {
    for (const [quantity, options] of Object.entries(quantities)) {
        for (const from of Object.keys(options)) for (const to of Object.keys(options)) {
            const forward = convert(quantity, 123.456, from, to);
            assert.equal(forward.steps.length, 2);
            close(convert(quantity, forward.result, to, from).result, 123.456);
        }
    }
});

test("invalid input and incompatible units fail closed", () => {
    assert.equal(convert("Length", "1.", "m", "m").result, 1);
    for (const input of ["", "0x1", "Infinity", "1e999", "1e-999", "1e-323"]) {
        assert.throws(() => convert("Length", input, "mm", "km"));
    }
    assert.throws(() => convert("Current", 10, "A", "kV"));
    assert.throws(() => convert("constructor", 10, "A", "kV"));
    assert.throws(() => convert("Pressure", 1e308, "psi", "Pa"));
});

test("report rows preserve repeated equipment fields and text-only labels", () => {
    const item = {tool: "servertools.index", inputs: [["name", "NAS"], ["name", "Switch"]],
        results: [["Power", "5 W"], ["Power", "8 W"]]};
    assert.deepEqual([...values(item, "inputs")], [["Name", "NAS"], ["Name (2)", "Switch"]]);
    assert.deepEqual([...values(item, "results")], [["Power", "5 W"], ["Power (2)", "8 W"]]);
    assert.equal(values({tool: "networking.hosts", inputs: []}, "inputs").get("Gateway"), "no");
});
