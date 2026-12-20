import {scalingFields} from "./plc_projects.mjs";
import {STORAGE_KEY} from "./calculations.mjs";

const byId = id => document.getElementById(id);
const preset = byId("signal_preset");
const form = preset.form;
const min = byId("signal_min");
const max = byId("signal_max");
const unit = byId("signal_unit");

// This preset picker is also used by the PLC point editor.
function syncPreset() {
    const match = Array.from(preset.options).find(({dataset}) =>
        min.valueAsNumber === Number(dataset.min) &&
        max.valueAsNumber === Number(dataset.max) &&
        unit.value.trim() === dataset.unit
    );
    preset.value = match ? match.value : "custom";
}

preset.addEventListener("change", () => {
    if (preset.value === "custom") return;
    const range = preset.selectedOptions[0].dataset;
    min.value = range.min;
    max.value = range.max;
    unit.value = range.unit;
});

for (const field of [min, max, unit]) field.addEventListener("input", syncPreset);
form.addEventListener("reset", () => queueMicrotask(syncPreset));

function copyRanges() {
    const message = byId("range-source");
    if (!message || !location.hash.startsWith("#io_type=")) return;
    const params = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname + location.search);
    message.hidden = false;
    try {
        const {io_type, ...ranges} = scalingFields(Object.fromEntries(params));
        if (/^[a-f0-9]{32}$/.test(params.get("folder"))) {
            try { sessionStorage.setItem(STORAGE_KEY + ".selected", params.get("folder")); } catch { /* Optional. */ }
        }
        for (const [name, value] of Object.entries(ranges)) byId(name).value = value;
        form.elements.direction.value = io_type === "AI" ? "signal_to_engineering" : "engineering_to_signal";
        message.textContent = "Copied " + io_type + " ranges. Changes here leave your PLC point unchanged. " +
            "Scale Value sends the displayed values and units to the calculator server.";
        byId("value_to_convert").focus({preventScroll: true});
    } catch {
        message.className = "error";
        message.textContent = "Could not load those ranges. Enter both ranges before calculating.";
        for (const field of [min, max, byId("engineering_min"), byId("engineering_max")]) field.value = "";
    }
}

// Keep the preview local, including when ranges came from a PLC project.
function previewScale(input, output, inputUnit, outputUnit, forward, valid) {
    const panel = byId("scale-preview");
    const meter = panel.querySelector("progress");
    const value = byId("value_to_convert").valueAsNumber;
    const [low, high] = input;
    const fraction = (value - low) / (high - low);
    const result = output[0] + fraction * (output[1] - output[0]);
    const note = byId("preview-note");
    const formula = panel.querySelector(".formula");
    formula.hidden = true;
    panel.hidden = false;
    panel.querySelector("strong").hidden = meter.hidden = true;
    byId("preview-heading").textContent = forward ? "Engineering value" : "Signal value";
    note.classList.remove("error");
    if (!valid) {
        note.textContent = "Enter two distinct, finite endpoints for each range.";
        note.classList.add("error");
    } else if (!Number.isFinite(value)) {
        note.textContent = "Enter a value between " + Math.min(low, high) + " and " + Math.max(low, high) + " " + inputUnit + ".";
    } else if (value < Math.min(low, high) || value > Math.max(low, high) || !Number.isFinite(result)) {
        note.textContent = "Use a value within the configured input range.";
        note.classList.add("error");
    } else {
        byId("scale-value").textContent = Number(result.toPrecision(6)) + " " + outputUnit;
        panel.querySelector("strong").hidden = meter.hidden = false;
        meter.value = fraction * 100;
        const ratio = Number(fraction.toPrecision(10));
        byId("fraction-step").textContent = "(" + value + " − " + low + ") ÷ (" + high + " − " + low + ") ≈ " + ratio;
        byId("output-step").textContent = output[0] + " + " + ratio + " × (" + output[1] + " − " + output[0] + ") ≈ " + Number(result.toPrecision(10));
        formula.hidden = false;
        note.textContent = Number(meter.value.toPrecision(4)) + "% of the input range.";
    }
}

function updateReference(preview) {
    const signalUnit = unit.value.trim();
    const engineeringUnit = byId("engineering_unit").value.trim();
    const forward = form.elements.direction.value === "signal_to_engineering";
    const inputUnit = forward ? signalUnit : engineeringUnit;
    byId("input-unit").textContent = inputUnit ? "(" + inputUnit + ")" : "";

    const signal = [min.valueAsNumber, max.valueAsNumber];
    const engineering = [byId("engineering_min").valueAsNumber, byId("engineering_max").valueAsNumber];
    const valid = ([low, high]) => low !== high && Number.isFinite(high - low);
    const panel = byId("scale-reference");
    panel.hidden = !valid(signal) || !valid(engineering);
    if (preview) previewScale(forward ? signal : engineering, forward ? engineering : signal,
        inputUnit, forward ? engineeringUnit : signalUnit, forward, !panel.hidden);
    if (panel.hidden) return;
    byId("signal-label").textContent = signalUnit || "Signal";
    byId("engineering-label").textContent = engineeringUnit || "Engineering";
    const body = byId("reference-values");
    body.replaceChildren();
    for (const percent of [0, 25, 50, 75, 100]) {
        const row = body.insertRow();
        row.insertCell().textContent = percent + "%";
        for (const [low, high] of [signal, engineering]) {
            const value = percent === 100 ? high : low + (high - low) * (percent / 100);
            row.insertCell().textContent = Number(value.toPrecision(6));
        }
    }
}

if (form.id === "scale-form") {
    copyRanges();
    const previous = document.querySelector("#scaling-output > .scaling-result:not(#scale-preview), #scaling-output > .error");
    updateReference(!previous);
    function changed() {
        if (previous && !previous.hidden) {
            if (previous.querySelector("details.formula[open]")) byId("scale-preview").querySelector("details.formula").open = true;
            previous.hidden = true;
        }
        updateReference(true);
    }
    form.addEventListener("input", changed);
    preset.addEventListener("change", changed);
}
syncPreset();
