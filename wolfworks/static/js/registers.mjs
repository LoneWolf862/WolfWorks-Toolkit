// Hex, binary and register lists are in wire order. Numeric inputs are the
// desired decoded value. The four byte permutations are their own inverses.
export function orders(width) {
    if (![16, 32, 64].includes(width)) throw new Error("Choose 16, 32 or 64 bits.");
    const bytes = "ABCDEFGH".slice(0, width / 8);
    const words = bytes.match(/../g);
    const swap = s => s.replace(/(.)(.)/g, "$2$1");
    const result = new Map([[bytes, "High byte first"], [swap(bytes), "Swap bytes in each word"]]);
    if (width > 16) {
        result.set(words.reverse().join(""), "Reverse word order");
        result.set(swap(words.join("")), "Reverse all bytes");
    }
    return result;
}

function reorder(bytes, order) {
    return Uint8Array.from(order, letter => bytes[letter.charCodeAt(0) - 65]);
}

const hex = bytes => Array.from(bytes, n => n.toString(16).toUpperCase().padStart(2, "0")).join(" ");
const group = (s, size) => s.match(new RegExp(".{1," + size + "}", "g")).join(" ");

export function decodeRegister({width, representation, byte_order: order, register_value: value}) {
    width = Number(width);
    const choices = orders(width);
    if (!choices.has(order)) throw new Error("Choose a byte order for this width.");
    const input = value.trim();
    if (!input || input.length > 160) throw new Error("Enter a register value up to 160 characters.");
    const bits = BigInt(width);
    const limit = 1n << bits;
    let number;
    let raw = true;
    if (representation === "hex" || representation === "binary") {
        const binary = representation === "binary";
        const digits = input.replace(binary ? /^0b/i : /^0x/i, "").replace(/[\s_]/g, "");
        if (!(binary ? /^[01]+$/ : /^[a-f\d]+$/i).test(digits)) {
            throw new Error(binary ? "Use only zeros and ones." : "Use hexadecimal digits 0–9 and A–F.");
        }
        if (digits.length > width / (binary ? 1 : 4)) throw new Error("The input exceeds " + width + " bits.");
        number = BigInt((binary ? "0b" : "0x") + digits);
    } else if (representation === "words") {
        const words = input.split(/\s*,\s*|\s+/);
        if (words.length !== width / 16 || words.some(s => !/^\d+$/.test(s) || Number(s) > 65535)) {
            throw new Error("Enter " + width / 16 + " unsigned 16-bit word(s) from 0 to 65535, separated by spaces.");
        }
        number = words.reduce((n, word) => (n << 16n) + BigInt(word), 0n);
    } else if (representation === "integer") {
        if (!/^[+-]?\d+$/.test(input)) throw new Error("Enter a whole decimal number.");
        number = BigInt(input);
        if (number < -(limit / 2n) || number >= limit) {
            throw new Error("Enter an integer from " + -(limit / 2n) + " to " + (limit - 1n) + ".");
        }
        raw = false;
    } else if (representation === "float") {
        if (width === 16) throw new Error("Select 32 or 64 bits for floating point.");
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(input)) throw new Error("Enter a decimal floating-point number.");
        const buffer = new DataView(new ArrayBuffer(width / 8));
        if (width === 32) buffer.setFloat32(0, Number(input));
        else buffer.setFloat64(0, Number(input));
        const stored = width === 32 ? buffer.getFloat32(0) : buffer.getFloat64(0);
        if (!Number.isFinite(stored) || (stored === 0 && /[1-9]/.test(input.split(/e/i)[0]))) {
            throw new Error("The value is outside the representable floating-point range.");
        }
        number = width === 32 ? BigInt(buffer.getUint32(0)) : buffer.getBigUint64(0);
        raw = false;
    } else throw new Error("Choose an input format.");

    const bytes = Uint8Array.from({length: width / 8}, (_, i) =>
        Number((number >> BigInt(width - 8 * (i + 1))) & 255n));
    const ordered = raw ? reorder(bytes, order) : bytes;
    const wire = raw ? bytes : reorder(bytes, order);
    const unsigned = BigInt("0x" + hex(ordered).replaceAll(" ", ""));
    const signed = BigInt.asIntN(width, unsigned);
    const view = new DataView(ordered.buffer);
    const real = width === 32 ? view.getFloat32(0) : width === 64 ? view.getFloat64(0) : null;
    const binary = unsigned.toString(2).padStart(width, "0");
    const words = Array.from({length: width / 16}, (_, i) => wire[2 * i] * 256 + wire[2 * i + 1]);
    const steps = [
        ["Wire bytes → numeric bytes", order + " → " + choices.keys().next().value + "   ·   " + hex(wire) + " → " + hex(ordered)],
        ["Unsigned integer", "Read the ordered bits as a base-2 number. 0x" + unsigned.toString(16).toUpperCase() + " = " + unsigned],
        ["Signed integer", signed < 0n ? "Sign bit is 1. " + unsigned + " − 2^" + width + " = " + signed
            : "Sign bit is 0. The signed value is also " + signed + "."],
    ];
    if (real !== null) {
        const e = width === 32 ? 8 : 11;
        const bias = 2 ** (e - 1) - 1;
        const exponent = parseInt(binary.slice(1, e + 1), 2);
        const fraction = parseInt(binary.slice(e + 1), 2) / 2 ** (width - e - 1);
        const significand = exponent ? 1 + fraction : fraction;
        steps.push(["IEEE 754 floating point", Number.isFinite(real)
            ? "(−1)^" + binary[0] + " × " + significand + " × 2^(" + ((exponent || 1) - bias) + ") = " + (Object.is(real, -0) ? "−0" : real)
            : "All exponent bits are set. The fraction is " + (fraction ? "nonzero (NaN)." : "zero (infinity).")]);
    }
    return {width, wire: hex(wire), hex: hex(ordered), words: words.join(", "), binary: group(binary, 4),
        unsigned: String(unsigned), signed: String(signed), float: real === null ? null : Object.is(real, -0) ? "-0" : String(real), steps};
}

export function toggleBit(decoded, order, position) {
    if (!Number.isInteger(position) || position < 0 || position >= decoded.width) throw new Error("Invalid bit.");
    const updated = BigInt(decoded.unsigned) ^ (1n << BigInt(position));
    return decodeRegister({width: decoded.width, byte_order: order, representation: "integer", register_value: String(updated)}).wire;
}
