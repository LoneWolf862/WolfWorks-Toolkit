const inputLabels = {
    typical: "Typical load (W)", peak: "Peak load (W)", watts: "Typical power (W)",
    voltage: "Voltage (V)", hours: "Hours per day", rate: "Rate ($/kWh)",
    limit_percent: "Circuit target (%)", circuit_amps: "Circuit rating (A)", headroom: "Headroom (%)",
    rated_va: "Rating (VA)", rated_w: "Rating (W)", battery_wh: "Usable energy (Wh)",
    shutdown: "Shutdown (min)", reduction: "Reduction (%)", efficiency: "Efficiency (%)",
    curve: "Load (W), runtime (min)", growth: "Device growth (%)", vlan_id: "VLAN ID",
    value_to_convert: "Input value", target_baud: "Target baud rate", duty_cycle: "Duty cycle (%)",
    input_voltage: "Input voltage (V)", resistor_1: "R1 (Ω)", resistor_2: "R2 (Ω)",
    resistance: "Resistance (Ω)", resistors: "Resistors (Ω)", current: "Current (A)", power: "Power (W)",
};

// Preserve repeated equipment rows, units, and repeated labels such as UART
// baud error. Use the occurrence number to align them across two calculations.
export function values(item, section) {
    const seen = new Map();
    const rows = new Map();
    for (const [key, value] of item[section]) {
        const label = section === "results" ? key :
            inputLabels[key] || key.replaceAll("_", " ").replace(/^./, c => c.toUpperCase());
        const count = (seen.get(label) || 0) + 1;
        seen.set(label, count);
        rows.set(count === 1 ? label : label + " (" + count + ")", value);
    }
    if (item.tool === "networking.hosts" && section === "inputs" && !rows.has("Gateway")) rows.set("Gateway", "no");
    return rows;
}

const assumptions = {
    "electrical.voltage_divider": "Assumes an unloaded output across R2.",
    "electrical.adc_dac": "Both endpoints are included. ADC codes round to the nearest integer with ties to even.",
    "electrical.analog_scaling": "Linear interpolation between the configured endpoints.",
    "plc.register_decoder": "Hex, binary and register words are entered in wire order. Decimal inputs specify a numeric value.",
    "networking.hosts": "Conventional LAN with network and broadcast addresses reserved.",
    "networking.vlans": "Each VLAN reserves a gateway, network address and broadcast address.",
    "servertools.index": "Single-phase planning estimate with a common power factor. Headroom is applied to peak load.",
    "servertools.ups_runtime": "Planning estimate for typical and peak loads. Battery condition and actual load can change runtime.",
};

function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (className) el.className = className;
    return el;
}

function rows(item, section) {
    const table = node("table");
    const body = node("tbody");
    table.append(node("caption", section === "inputs" ? "Inputs" : item.updated ? "Saved results" : "Results"), body);
    for (const [key, text] of values(item, section)) {
        if (!text) continue;
        const tr = node("tr");
        const th = node("th", key);
        th.scope = "row";
        tr.append(th, node("td", text));
        body.append(tr);
    }
    return table;
}

function resultTable(source, title) {
    const table = node("table", null, "report-data");
    table.append(node("caption", title));
    const head = table.createTHead();
    const body = table.createTBody();
    for (const row of source.rows) {
        const tr = (row.parentElement === source.tHead ? head : body).insertRow();
        for (const cell of row.cells) {
            const value = Array.from(cell.childNodes, child => child.textContent.trim()).filter(Boolean).join(" ");
            tr.append(node(cell.localName, value));
        }
    }
    return table;
}

// Only live results have a diagram and verified working. Saved and imported
// readings are snapshots. Render every user-supplied string as plain text.
function working(output, part) {
    const steps = node("ol");
    for (const step of output.querySelectorAll("details.formula li")) {
        if (step.closest("[hidden], [inert]")) continue;
        const li = node("li");
        li.append(node("b", step.firstElementChild.textContent), node("span", step.lastElementChild.textContent));
        steps.append(li);
    }
    if (steps.childElementCount) part.append(node("h3", "Calculation steps"), steps);
    const schematic = output.querySelector("figure.schematic");
    if (schematic && !schematic.closest("[hidden]")) part.append(schematic.cloneNode(true));
    const tables = [
        [".split-table", "Subnets on the current page"],
        [".vlan-table", "VLAN address allocation"],
        ["#scale-reference:not([hidden]) table", "Reference points"],
        [".ups-ratings", "UPS utilization"],
        [".circuit-figures", "Circuit utilization"],
    ];
    for (const [selector, title] of tables) {
        const source = output.querySelector(selector);
        if (source) part.append(resultTable(source, title));
    }
    const rack = output.id === "rack-results" && document.querySelector("#rack-breakdown:not([inert]) .equipment-totals");
    if (rack) part.append(resultTable(rack, "Power and energy by equipment group"));
    // The UPS chart lives below both columns, outside the primary result.
    const curve = output.id === "ups-output" && document.querySelector("#ups-curve:not([inert]) .curve-chart");
    if (curve) {
        const figure = node("figure", null, "report-curve");
        figure.append(curve.cloneNode(true), node("figcaption", "Runtime before reduction and shutdown reserve · Round marker for typical load, square for peak"));
        part.append(figure);
    }
}

export function calibrationRows(point) {
    const value = (key, t) => {
        const start = point[key + "_min"], end = point[key + "_max"];
        const measured = start * (1 - t) + end * t;
        return Number(measured.toPrecision(10)) + " " + point[key + "_unit"];
    };
    return [0, .25, .5, .75, 1].map(t => [t * 100 + "%", value("signal", t), value("engineering", t), ""]);
}

function listReport(list) {
    const part = node("section", null, "report-entry");
    part.append(node("h2", list.name), node("p", "PLC I/O · " + list.group, "report-meta"));
    function table(title, headings, data) {
        const result = node("table", null, "report-data");
        result.append(node("caption", title));
        const heading = result.createTHead().insertRow();
        for (const label of headings) heading.append(node("th", label));
        const body = result.createTBody();
        for (const fields of data) {
            const row = body.insertRow();
            for (const text of fields) row.append(node("td", text));
        }
        part.append(result);
    }
    if (!list.points.length) part.append(node("p", "No points assigned."));
    else table("I/O assignments", ["Tag", "Type", "Address", "Description"],
        list.points.map(p => [p.tag_name, p.io_type, p.address, p.description]));
    for (const p of list.points) {
        if (p.io_type === "AI" || p.io_type === "AO") {
            table("Calibration reference · " + p.tag_name, ["Span", "Signal", "Engineering", "Measured"], calibrationRows(p));
        }
    }
    return part;
}

export function previewReport(title, entries, notes = "", lists = []) {
    if ((!entries.length && !lists.length) || document.getElementById("report-view")) return;
    const origin = document.activeElement;
    const scroll = window.scrollY;
    const view = node("section");
    view.id = "report-view";
    view.setAttribute("aria-label", "PDF report preview");
    const controls = node("div", null, "report-controls");
    const back = node("button", "Back");
    const print = node("button", "Print / Save PDF");
    back.type = print.type = "button";
    const help = node("p", "Select Save as PDF in the print dialog. Report edits apply only to this copy.");
    const heading = node("input");
    heading.id = "report-title";
    heading.maxLength = 120;
    heading.autocomplete = "off";
    heading.value = title;
    const comment = node("textarea");
    comment.id = "report-notes";
    comment.rows = 2;
    comment.maxLength = 2000;
    comment.autocomplete = "off";
    comment.value = notes;
    const label = node("label", "Report title");
    const memo = node("label", "Notes and assumptions");
    label.htmlFor = heading.id;
    memo.htmlFor = comment.id;
    const bar = node("div", null, "report-bar");
    bar.append(back, node("b", "PDF preview"), print);
    controls.append(bar, help, label, heading, memo, comment);
    const paper = node("article", null, "report-sheet");
    const header = node("div", null, "report-brand");
    const logo = document.querySelector(".brand img").cloneNode();
    header.append(logo, node("b", "WolfWorks Engineering Toolkit"), node("time", new Date().toLocaleDateString()));
    const name = node("h1", title);
    const note = node("p", notes, "report-note");
    const counts = [];
    if (entries.length) counts.push(entries.length + (entries.length === 1 ? " calculation" : " calculations"));
    if (lists.length) counts.push(lists.length + (lists.length === 1 ? " I/O list" : " I/O lists"));
    counts.push(entries[0]?.output ? "Current results" : "Saved project data");
    paper.append(header, name, node("p", counts.join(" · ")), note);
    for (const list of lists) paper.append(listReport(list));
    const privateNotes = [];
    for (const item of entries) {
        const part = node("section", null, "report-entry");
        const meta = [item.label];
        if (item.name && item.name !== title) part.append(node("h2", item.name));
        if (item.group) meta.push(item.group);
        if (item.updated) meta.push("Saved " + new Date(item.updated).toLocaleString());
        if (meta.length > 1 || title !== item.label) part.append(node("p", meta.join(" · "), "report-meta"));
        if (item.notes) {
            const saved = node("p", item.notes, "report-note");
            part.append(saved);
            privateNotes.push(saved);
        }
        part.append(rows(item, "inputs"), rows(item, "results"));
        if (assumptions[item.tool]) part.append(node("p", assumptions[item.tool]));
        if (item.output) working(item.output, part);
        paper.append(part);
    }
    if (privateNotes.length) {
        const include = node("input");
        include.type = "checkbox";
        include.checked = true;
        const toggle = node("label");
        toggle.append(include, " Include saved calculation notes");
        include.addEventListener("change", () => {
            for (const p of privateNotes) p.hidden = !include.checked;
        });
        controls.append(toggle);
    }
    heading.addEventListener("input", () => { name.textContent = heading.value.trim() || title; });
    comment.addEventListener("input", () => { note.textContent = comment.value; });
    print.addEventListener("click", () => window.print());
    function close() {
        view.remove();
        document.body.classList.remove("reporting");
        origin.focus({preventScroll: true});
        window.scrollTo(0, scroll);
    }
    back.addEventListener("click", close);
    view.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            event.preventDefault();
            close();
        }
    });
    view.append(controls, paper);
    document.body.append(view);
    document.body.classList.add("reporting");
    window.scrollTo(0, 0);
    back.focus();
}
