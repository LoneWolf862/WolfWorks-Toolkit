import {decodeRegister, orders, toggleBit} from "./registers.mjs";
import {convertUnits, quantities} from "./units.mjs";

const id = key => document.getElementById(key);
const form = id("local-form");
const output = id("live-output");
const decoder = !!id("register_value");
const example = decoder
    ? {width: "32", representation: "hex", byte_order: "ABCD", register_value: "41 48 00 00"}
    : {quantity: "Pressure", input_value: "100", from_unit: "psi", to_unit: "bar"};
let result;

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function loadOptions() {
    if (decoder) {
        const width = Number(id("width").value);
        const select = id("byte_order");
        const previous = select.selectedIndex;
        select.replaceChildren(...Array.from(orders(width), ([code, label]) => new Option(code + " · " + label, code)));
        if (previous >= 0 && previous < select.length) select.selectedIndex = previous;
        id("representation").querySelector('[value="float"]').disabled = width === 16;
        if (width === 16 && id("representation").value === "float") id("representation").value = "hex";
    } else {
        const units = Object.keys(quantities[id("quantity").value] || {});
        for (const field of ["from_unit", "to_unit"]) id(field).replaceChildren(...units.map(u => new Option(u, u)));
        id("to_unit").selectedIndex = 1;
    }
}

function reading(label, text) {
    const card = element("div", null, decoder ? "reading register-reading" : "reading");
    const value = element("strong", text);
    value.dataset.copy = "";
    card.append(element("span", label), value);
    return card;
}

function metrics(rows) {
    const list = element("dl", null, "metrics");
    for (const [label, text] of rows) {
        const row = element("div");
        const value = element("dd", text);
        value.dataset.copy = "";
        row.append(element("dt", label), value);
        list.append(row);
    }
    return list;
}

function showRegister(data) {
    const cards = element("div", null, "reading-grid");
    cards.append(reading("Signed", data.signed), reading("Unsigned", data.unsigned));
    if (data.float !== null) cards.append(reading("Float" + data.width, data.float));
    const bits = element("div", null, "bit-grid");
    for (const [i, digit] of Array.from(data.binary.replaceAll(" ", "")).entries()) {
        const position = data.width - i - 1;
        const button = element("button");
        button.type = "button";
        button.dataset.position = position;
        button.setAttribute("aria-label", "Bit " + position);
        button.setAttribute("aria-pressed", String(digit === "1"));
        button.append(element("small", position), digit);
        bits.append(button);
    }
    output.append(cards, metrics([["Hex", data.hex], ["Binary", data.binary],
        ["Wire bytes", data.wire], ["Wire words", data.words]]),
        element("p", "Decoded bits · select to toggle", "bit-label"), bits);
}

function render() {
    const expanded = output.querySelector("details")?.open;
    output.replaceChildren();
    const fields = Object.fromEntries(new FormData(form));
    result = null;
    try {
        if (decoder) {
            id("format-hint").textContent = ["integer", "float"].includes(fields.representation)
                ? "Enter the desired number to get the wire bytes."
                : "Enter data in wire order. A is the most significant byte.";
            result = decodeRegister(fields);
            showRegister(result);
        } else {
            result = convertUnits(fields);
            output.append(reading("Converted value", result.answer),
                metrics([["Input", fields.input_value.trim() + " " + fields.from_unit], ["Base unit", result.base]]));
        }
        const details = element("details", null, "formula");
        details.open = !!expanded;
        const steps = element("ol");
        for (const [title, text] of result.steps) {
            const item = element("li");
            item.append(element("strong", title), element("span", text));
            steps.append(item);
        }
        details.append(element("summary", "How it’s calculated"), steps);
        output.append(details);
        id("local-status").textContent = decoder ? "Hex " + result.hex : result.answer;
        window.addCopyButtons(output);
    } catch (err) {
        output.replaceChildren(element("p", err.message, "error"));
        id("local-status").textContent = err.message;
    }
}

function restore(fields) {
    const key = decoder ? "width" : "quantity";
    id(key).value = fields[key] ?? "";
    if (id(key).value) loadOptions();
    for (const name of Object.keys(example)) id(name).value = fields[name] ?? "";
    render();
}

if (!decoder) {
    id("quantity").replaceChildren(...Object.keys(quantities).sort().map(q => new Option(q, q)));
    id("swap-units").addEventListener("click", () => {
        const from = id("from_unit");
        const to = id("to_unit");
        [from.value, to.value] = [to.value, from.value];
        if (result) id("input_value").value = String(result.result);
        render();
    });
}
output.addEventListener("click", event => {
    const button = event.target.closest("[data-position]");
    if (!button || !result) return;
    const index = Number(button.dataset.position);
    id("register_value").value = toggleBit(result, id("byte_order").value, index);
    id("representation").value = "hex";
    render();
    output.querySelector('[data-position="' + index + '"]').focus({preventScroll: true});
});
form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("input", event => {
    if (event.target.matches("#width, #quantity")) loadOptions();
    render();
});
form.addEventListener("restore-inputs", event => restore(event.detail));
id("example").addEventListener("click", () => restore(example));
restore(example);
