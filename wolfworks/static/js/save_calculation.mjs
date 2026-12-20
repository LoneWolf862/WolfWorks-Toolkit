import {openWorkspace, STORAGE_KEY} from "./calculations.mjs";
import {byId, editCalculation, notify} from "./workspace_dialog.mjs";
import {previewReport} from "./reports.mjs";

const tool = document.body.dataset.current;
const button = byId("save-calculation");
const report = byId("report-calculation");
const context = byId("saved-context");
const projectsUrl = context.href;
const output = document.querySelector("#live-output, #scaling-output, #network-output, #rack-results, #ups-output");
const form = () => document.querySelector(".inputs form:not([hidden]), #scale-form, #network-form, #rack-form, #ups-form");
const clean = node => node.textContent.trim().replace(/\s+/g, " ");
let editing;
let snapshot;

// Store a small set of displayed readings in addition to the original inputs.
// Never serialize markup, sibling forms (exports, paging, UPS), or the whole page.
function readings() {
    if (output.matches("[aria-busy=true]") || output.querySelector("[inert]")) return [];
    const rows = [];
    function add(label, value) {
        rows.push([label, clean(value)]);
    }
    const scale = output.querySelector(".scaling-result:not([hidden])");
    if (scale?.querySelector("strong:not([hidden])")) {
        add(clean(scale.querySelector("h2")), scale.querySelector("strong"));
    }
    for (const row of output.querySelectorAll(".reading, .net-heading:has(.network-value)")) {
        add(clean(row.querySelector("span, h2")), row.querySelector("strong"));
    }
    if (byId("rack-summary")) {
        add("Planned current", output.querySelector(".rack-main-value strong"));
        add("Circuit load", output.querySelector(".rack-state"));
        for (const row of output.querySelectorAll(".circuit-figures tbody tr")) {
            rows.push([clean(row.cells[0]) + " power", clean(row.cells[1]) + " W"]);
        }
    }
    if (byId("ups-results")) {
        for (const row of output.querySelectorAll(".ups-scenario")) {
            const label = row.querySelector("h3").firstChild.textContent.trim();
            add(label + " runtime", row.querySelector(".ups-duration, .ups-issue"));
            const budget = row.querySelector(".ups-budget b, .ups-shortfall b");
            if (budget) add(label + " before shutdown", budget);
        }
        add("UPS capacity", output.querySelector(".ups-capacity .rack-heading strong"));
    }
    for (const row of output.querySelectorAll(".metrics:not(.contributions) > div, .net-metrics > div, .rack-metrics > div")) {
        add(clean(row.querySelector("dt")), row.querySelector("dd"));
    }
    for (const row of output.querySelectorAll(".vlan-table tbody tr")) {
        const cell = row.cells[0];
        const name = clean(cell.querySelector("small"));
        const number = cell.querySelector("i").nextSibling.textContent.trim();
        rows.push(["VLAN " + number, row.cells[1].firstChild.textContent.trim() + (name ? " · " + name : "")]);
    }
    return rows;
}

function refresh() {
    const results = readings();
    snapshot = results.length && !form().matches(":invalid")
        ? {tool, inputs: [...new FormData(form())], results} : null;
    button.disabled = report.disabled = !snapshot;
    button.title = snapshot ? "Save inputs and results in this browser" : "Calculate a valid result before saving";
}

function remember(record) {
    editing = record;
    // Only an opaque reference travels in the fragment when submitting a form.
    // Remove it after loading. Names and notes never go to the calculator.
    if (location.hash.startsWith("#saved=")) history.replaceState(null, "", location.pathname + location.search);
    context.hidden = !record;
    context.href = projectsUrl + "#" + (record?.projectId || "unfiled");
    context.textContent = record?.name || "";
    context.title = "View in Projects";
    button.querySelector("span").textContent = record ? "Save changes" : "Save calculation";
}

// A fresh visit to the same URL may retain history.state even with a blank
// calculator. Only an explicit reopen or recalculation should resume editing.
const ref = location.hash.startsWith("#saved=") ? location.hash.slice(7) : null;
if (ref) {
    try {
        const record = openWorkspace(localStorage).calculations.find(c => c.tool === tool && c.id + "." + c.updated === ref);
        remember(record);
        if (record && byId("local-form")) {
            form().dispatchEvent(new CustomEvent("restore-inputs", {detail: Object.fromEntries(record.inputs)}));
        }
        // Only the blank GET page has range-source. A POST has its own rendered
        // values, including any edits made since the original save.
        if (record && tool === "electrical.analog_scaling" && byId("range-source")) {
            for (const [name, value] of record.inputs) form().elements.namedItem(name).value = value;
            byId("signal_unit").dispatchEvent(new Event("input", {bubbles: true}));
        }
        if (!record) notify("That save has changed or was removed. You can save a new calculation.");
    } catch {
        notify("Could not open saved calculations in this browser.");
    }
}

document.addEventListener("submit", event => {
    if (!editing || event.defaultPrevented || event.submitter?.name === "export") return;
    if (event.target === form() || event.target.closest(".pager")) {
        event.target.action = "#saved=" + editing.id + "." + editing.updated;
    }
});

function currentResult() {
    if (!snapshot || JSON.stringify([...new FormData(form())]) !== JSON.stringify(snapshot.inputs)) {
        button.disabled = report.disabled = true;
        notify("The inputs changed. Calculate again to update the results.");
        return false;
    }
    return true;
}

report.addEventListener("click", () => {
    if (!currentResult()) return;
    const label = clean(document.querySelector("main h1"));
    previewReport(editing?.name || label, [{...snapshot, label, notes: editing?.notes, output}]);
});

button.addEventListener("click", () => {
    if (!currentResult()) return;
    try {
        const store = openWorkspace(localStorage);
        let projectId = "";
        try { projectId = sessionStorage.getItem(STORAGE_KEY + ".selected"); } catch { /* Optional. */ }
        if (!store.projects.some(project => project.id === projectId)) projectId = "";
        const entry = {...(editing || {projectId, name: clean(document.querySelector("main h1")), notes: ""}), ...snapshot};
        editCalculation(store, entry, saved => {
            remember(saved);
            const name = store.projects.find(p => p.id === saved.projectId)?.name || "Unfiled";
            notify("Saved to " + name);
            try { sessionStorage.setItem(STORAGE_KEY + ".selected", saved.projectId); } catch { /* Optional. */ }
        }, true);
    } catch {
        notify("Unable to read local projects. Check browser storage. Existing data is unchanged.");
    }
});

// Both live rendering and manual changes mark old results busy, inert or hidden.
// Observe only the active result area so stale values can never be paired with edits.
new MutationObserver(refresh).observe(output, {
    subtree: true, childList: true, attributes: true, attributeFilter: ["inert", "hidden", "aria-busy"],
});
refresh();
