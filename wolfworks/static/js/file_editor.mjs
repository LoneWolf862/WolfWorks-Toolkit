import {
    MAX_INPUT_BYTES, byteLength, decodeFile, formatJson, inspectTable, convertTable, makeDownload,
} from "./file_data.mjs";

const byId = id => document.getElementById(id);
const editor = document.querySelector(".file-editor");
const json = editor.dataset.editor === "json";
const source = byId("source");
const output = byId("output");
const picker = byId("file");
const target = byId("target");
const PAGE_SIZE = 25;
const sample = json
    ? '{"station":"Bench 01","enabled":true,"sensor":{"tag":"Pressure","unit":"kPa","value":101.3},"readings":[101.1,101.2,101.3]}'
    : 'Tag,Channel,Reading,Unit,Location\nPressure,01,101.3,kPa,"Bench 1, inlet"\nLevel,02,68,%,Tank A\nSpeed,03,1750,RPM,Motor B\nCurrent,04,4.25,A,Motor B';

let fileName = "";
let original = null;
let table = null;
let page = 0;
let showOutput = false;
let manualTarget = false;
let result = "";
let errorOffset = null;
let revision = 0;
let timer;

const plural = (n, word, many = word + "s") => n.toLocaleString() + " " + (n === 1 ? word : many);
const size = text => {
    const bytes = byteLength(text);
    return bytes < 1024 ? plural(bytes, "byte") : (bytes / 1024).toFixed(1) + " KiB";
};
const extension = () => json ? "json" : target.value;
const hasHeader = () => byId("header").checked;

function message(id, text = "") {
    const node = byId(id);
    node.hidden = !text;
    node.textContent = text;
}

function setOutput(text) {
    result = text;
    output.value = text;
    byId("copy").disabled = byId("download").disabled = !text;
    byId("download").textContent = "Download ." + extension();
    byId("output-info").textContent = text ? size(text) : "";
    if (!json) byId("view-output").disabled = !text;
}

function displaySummary(label, detail) {
    const badge = document.createElement("strong");
    badge.textContent = label;
    byId("summary").replaceChildren(badge, detail);
}

function resetResults() {
    table = null;
    errorOffset = null;
    byId("summary").replaceChildren();
    byId("problem").hidden = true;
    source.removeAttribute("aria-invalid");
    message("warning");
    message("output-error");
    setOutput("");
    if (!json) {
        byId("column-labels").replaceChildren();
        byId("records").replaceChildren();
        byId("preview-note").hidden = true;
        byId("formula-options").hidden = byId("pagination").hidden = byId("preview").hidden = true;
        byId("empty-table").hidden = false;
        byId("conversion-hint").textContent = "";
        setView(false);
    }
}

function report(error) {
    byId("problem").hidden = false;
    byId("message").textContent = error.message;
    errorOffset = error.offset;
    byId("jump").hidden = !Number.isInteger(errorOffset);
    if (Number.isInteger(errorOffset)) source.setAttribute("aria-invalid", "true");
}

function renderJson(text) {
    const styles = {two: "  ", four: "    ", tab: "\t", compact: ""};
    const data = formatJson(text, styles[byId("indent").value]);
    const detail = data.type === "Object" || data.type === "Array"
        ? data.type + " · " + plural(data.count, "top-level entry", "top-level entries")
        : data.type;
    displaySummary("Valid JSON", detail);
    if (data.duplicates) {
        message("warning", plural(data.duplicates, "repeated key") +
            " found. All are preserved here. Other readers may keep only the last value.");
    }
    setOutput(data.output);
}

function setView(converted) {
    showOutput = converted;
    byId("table-area").hidden = converted;
    output.hidden = !converted;
    byId("output-title").textContent = converted ? "Converted output" : "Table preview";
    byId("view-output").textContent = converted ? "View table" : "View output";
}

function renderPage() {
    const start = hasHeader() ? 1 : 0;
    const count = table.rows.length - start;
    const first = page * PAGE_SIZE;
    const end = Math.min(first + PAGE_SIZE, count);
    const head = byId("column-labels");
    const body = byId("records");
    const note = byId("preview-note");
    note.hidden = true;
    function preview(value, limit = 160) {
        if (value.length <= limit) return value;
        note.hidden = false;
        return value.slice(0, limit) + "…";
    }
    function heading(row, text, scope) {
        const th = document.createElement("th");
        th.scope = scope;
        th.textContent = text;
        row.append(th);
    }
    head.replaceChildren();
    heading(head, "#", "col");
    for (let col = 0; col < table.columns; col++) {
        const name = hasHeader() ? table.rows[0][col] : "";
        heading(head, name?.trim() ? preview(name, 48) : "Column " + (col + 1), "col");
    }

    body.replaceChildren();
    for (let index = first; index < end; index++) {
        const data = table.rows[index + start];
        const row = body.insertRow();
        if (data.length !== table.rows[0].length) row.className = "uneven";
        heading(row, index + 1, "row");
        for (let col = 0; col < table.columns; col++) {
            const cell = row.insertCell();
            if (col >= data.length) {
                cell.className = "missing";
                cell.textContent = "Missing";
            } else {
                cell.textContent = preview(data[col]);
            }
        }
    }
    byId("preview").hidden = false;
    byId("empty-table").hidden = true;
    byId("preview").parentElement.scrollTop = 0;
    byId("pagination").hidden = count <= PAGE_SIZE;
    byId("page-info").textContent = (first + 1) + "–" + end + " of " + count;
    byId("previous").disabled = first === 0;
    byId("next").disabled = end >= count;
}

function convert() {
    if (!table) return;
    const toJson = target.value === "json";
    output.wrap = toJson ? "soft" : "off";
    byId("formula-options").hidden = !table.formulas || toJson;
    byId("conversion-hint").textContent = toJson
        ? (hasHeader() ? "Objects with text values" : "Arrays of text values") : "All source rows";
    const warnings = [];
    if (table.uneven) {
        warnings.push(plural(table.uneven, "row") + " with a different width from the first row. " +
            "Check source row " + table.firstUneven + ".");
    }
    if (!toJson && table.formulas) {
        warnings.push(plural(table.formulas, "cell") + " may be read as a spreadsheet formula.");
    }
    message("warning", warnings.join(" "));
    message("output-error");
    try {
        setOutput(convertTable(table, target.value, {header: hasHeader(), protect: byId("protect").checked}));
    } catch (error) {
        setOutput("");
        setView(false);
        message("output-error", error.message);
    }
}

function renderTable() {
    page = 0;
    const format = {csv: "CSV", tsv: "TSV", semicolon: "Semicolon"}[table.format];
    const records = table.rows.length - (hasHeader() ? 1 : 0);
    displaySummary(format, plural(records, "data row") + " · " + plural(table.columns, "column") +
        " · " + plural(table.empty, "blank cell"));
    renderPage();
    convert();
}

function run() {
    clearTimeout(timer);
    resetResults();
    const text = original ?? source.value;
    const label = fileName || (original === sample ? "Example" : "");
    byId("source-info").textContent = (label ? label + " · " : "") + size(text);
    if (!text) {
        byId("summary").textContent = "Paste text, open a file or try the example.";
        return;
    }
    try {
        if (json) {
            renderJson(text);
        } else {
            const hint = fileName.toLowerCase().endsWith(".tsv") ? "tsv" : "";
            table = inspectTable(text, byId("separator").value, hint);
            if (!manualTarget) target.value = table.format === "csv" ? "tsv" : "csv";
            renderTable();
        }
    } catch (error) {
        report(error);
    }
}

function load(text, name = "") {
    revision++;
    fileName = name;
    original = text; // Keep quoted CRLFs from files intact until an edit in the textarea.
    source.value = text;
    if (!json) {
        byId("separator").value = "auto";
        byId("header").checked = byId("protect").checked = true;
        manualTarget = false;
    }
    run();
}

async function openFiles(files) {
    if (!files.length) return;
    const request = ++revision;
    clearTimeout(timer);
    const file = files[0];
    try {
        if (files.length !== 1) throw new Error("Open one file at a time.");
        if (file.size > MAX_INPUT_BYTES) throw new Error("Choose a file of 2 MiB or less.");
        const text = decodeFile(await file.arrayBuffer());
        if (request === revision) load(text, file.name);
    } catch (error) {
        if (request !== revision) return;
        resetResults();
        report(new Error("File not loaded. " + error.message));
    }
}

byId("open").addEventListener("click", () => picker.click());
picker.addEventListener("change", () => {
    openFiles([...picker.files]);
    picker.value = "";
});
editor.addEventListener("dragover", event => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    editor.classList.add("dragging");
});
editor.addEventListener("dragleave", event => {
    if (!editor.contains(event.relatedTarget)) editor.classList.remove("dragging");
});
editor.addEventListener("drop", event => {
    editor.classList.remove("dragging");
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    openFiles([...event.dataTransfer.files]);
});
byId("example").addEventListener("click", () => load(sample));
byId("clear").addEventListener("click", () => {
    load("");
    source.focus();
});
function runAndReveal() {
    run();
    if (window.matchMedia("(max-width: 950px)").matches && source.value) {
        const panel = byId("problem").hidden ? editor.querySelector(".result-panel") : byId("problem");
        panel.scrollIntoView({block: "start"});
    }
}
byId("run").addEventListener("click", runAndReveal);
source.addEventListener("paste", () => {
    if (!fileName && original === sample && source.selectionStart === source.selectionEnd) {
        source.select();
    }
});
source.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        runAndReveal();
    }
});
source.addEventListener("input", () => {
    revision++;
    clearTimeout(timer);
    resetResults();
    original = null;
    const length = source.value.length;
    byId("source-info").textContent = (fileName ? fileName + " · " : "") + size(source.value);
    if (length <= 100000) timer = setTimeout(run, 250);
    else byId("summary").textContent = "Large input. Select “" + byId("run").textContent + "” to update.";
});
byId("jump").addEventListener("click", () => {
    const prefix = (original ?? source.value).slice(0, errorOffset).replace(/\r\n?/g, "\n");
    source.focus();
    source.setSelectionRange(prefix.length, prefix.length + 1);
});

if (json) {
    byId("indent").addEventListener("change", () => {
        byId("run").textContent = byId("indent").value === "compact" ? "Validate & minify" : "Validate & format";
        run();
    });
} else {
    byId("separator").addEventListener("change", run);
    byId("header").addEventListener("change", () => table ? renderTable() : run());
    byId("protect").addEventListener("change", convert);
    target.addEventListener("change", () => {
        manualTarget = true;
        if (table) convert();
        else run();
    });
    byId("view-output").addEventListener("click", () => setView(!showOutput));
    byId("previous").addEventListener("click", () => { page--; renderPage(); });
    byId("next").addEventListener("click", () => { page++; renderPage(); });
}

byId("copy").addEventListener("click", async () => {
    const snapshot = result;
    if (!snapshot) return;
    try {
        await navigator.clipboard.writeText(snapshot);
        if (result === snapshot) byId("output-info").textContent = "Copied · " + size(result);
    } catch {
        if (result !== snapshot) return;
        if (!json) setView(true);
        output.select();
        byId("output-info").textContent = "Selected. Press Ctrl+C or ⌘C to copy.";
    }
});

byId("download").addEventListener("click", () => {
    if (!result) return;
    const {blob, name} = makeDownload(result, extension(), fileName, json && byId("indent").value === "compact");
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

load(sample);
