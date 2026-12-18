import {openWorkspace, STORAGE_KEY, MAX_BYTES, uniqueName} from "./calculations.mjs";
import {byId, confirmDelete, editCalculation, editProject, notify} from "./workspace_dialog.mjs";

const catalog = new Map([...byId("calculator-catalog").content.querySelectorAll("a")]
    .map(link => [link.dataset.tool, link]));
const folders = byId("project-folders");
const folderPicker = byId("folder-picker");
const list = byId("saved-list");
const search = byId("find-calculation");
const selected = new Set();
const date = new Intl.DateTimeFormat(undefined, {month: "short", day: "numeric", year: "numeric"});
let store;
let group;
let folder;
let items;

function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

function error(message) {
    byId("projects-error").textContent = message;
    byId("projects-error").hidden = !message;
}

function groupName(projectId) {
    return store.projects.find(project => project.id === projectId)?.name || "Unfiled";
}

function openGroup(projectId) {
    const hash = projectId === null ? "" : "#" + (projectId || "unfiled");
    history.replaceState(null, "", location.pathname + hash);
    showGroup();
}

function showGroup() {
    if (!store) return;
    selected.clear();
    search.value = "";
    folder = store.projects.find(project => "#" + project.id === location.hash);
    group = location.hash === "#unfiled" ? "" : folder?.id ?? null;
    try { sessionStorage.setItem(STORAGE_KEY + ".selected", group || ""); } catch { /* Optional. */ }
    items = store.calculations.filter(c => group === null || c.projectId === group)
        .sort((a, b) => b.updated - a.updated);
    folders.replaceChildren();
    folderPicker.replaceChildren();
    const counts = new Map();
    for (const item of store.calculations) counts.set(item.projectId, (counts.get(item.projectId) || 0) + 1);
    function addFolder(key, label, count) {
        const link = byId("folder-template").content.firstElementChild.cloneNode(true);
        const hash = key === null ? "all" : key || "unfiled";
        link.href = "#" + hash;
        link.querySelector("span").textContent = label;
        link.querySelector("small").textContent = count;
        if (group === key) link.setAttribute("aria-current", "page");
        folders.append(link);
        folderPicker.append(new Option(label + " (" + count + ")", hash, false, group === key));
    }
    addFolder(null, "All calculations", store.calculations.length);
    addFolder("", "Unfiled", counts.get("") || 0);
    folders.append(element("h3", "My projects"));
    for (const project of store.projects) addFolder(project.id, project.name, counts.get(project.id) || 0);
    if (!store.projects.length) folders.append(element("p", "Create a project to group related calculations."));

    byId("group-name").textContent = group === null ? "All calculations" : groupName(group);
    byId("project-notes").textContent = folder?.notes || "";
    byId("project-notes").hidden = !folder?.notes;
    byId("add-calculation").hidden = !folder || !items.length;
    byId("edit-project").hidden = byId("delete-project").hidden = !folder;
    byId("export-backup").hidden = !items.length && !(folder || group === null && store.projects.length);
    byId("export-backup").title = group === null ? "Export all projects and calculations" : "Export this group";
    document.querySelector(".calculation-filters").hidden = byId("open-help").hidden = !items.length;
    byId("project-empty").hidden = Boolean(items.length);
    byId("empty-heading").textContent = folder ? "This project is empty" : "No saved calculations yet";
    filterList();
}

function filterList() {
    const term = search.value.trim().toLowerCase();
    selected.clear();
    list.replaceChildren();
    for (const item of items) {
        const fields = [item.name, item.notes, groupName(item.projectId), catalog.get(item.tool).textContent];
        if (fields.some(text => text.toLowerCase().includes(term))) list.append(savedRow(item));
    }
    byId("no-saves").hidden = !term || Boolean(list.children.length);
    updateSelection();
}

function updateSelection() {
    const [first] = selected;
    for (const choice of list.querySelectorAll(".compare-choice")) {
        choice.disabled = !choice.checked && (selected.size === 2 || Boolean(first && first.tool !== choice.dataset.tool));
    }
    byId("compare-saves").disabled = selected.size !== 2;
    byId("selected-count").textContent = selected.size ? selected.size + "/2" : "";
    const help = byId("selection-help");
    help.hidden = !first;
    if (first) help.textContent = selected.size === 2 ? "Two calculations selected." :
        "Select another " + catalog.get(first.tool).textContent.trim() + " calculation to compare.";
}

// The destination comes from the server-rendered catalog. Only a deliberate
// Open action submits inputs. Imported results are just text until recalculated.
function reopen(item) {
    const form = document.createElement("form");
    form.method = "post";
    form.action = catalog.get(item.tool).href + "#saved=" + item.id + "." + item.updated;
    for (const [name, value] of item.inputs) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
    }
    document.body.append(form);
    form.submit();
    form.remove();
}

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
function values(item, section) {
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

function savedRow(item) {
    const row = byId("calculation-template").content.firstElementChild.cloneNode(true);
    const tool = catalog.get(item.tool);
    const choice = row.querySelector(".compare-choice");
    choice.dataset.tool = item.tool;
    choice.setAttribute("aria-label", "Compare " + item.name);
    choice.addEventListener("change", () => {
        if (choice.checked) selected.add(item);
        else selected.delete(item);
        updateSelection();
    });
    row.dataset.family = item.tool.split(".")[0];
    row.querySelector(".saved-icon").append(tool.querySelector("svg").cloneNode(true));
    row.querySelector(".saved-text strong").textContent = item.name;
    const meta = [tool.textContent.trim(), date.format(item.updated)];
    if (group === null) meta.splice(1, 0, groupName(item.projectId));
    row.querySelector(".saved-text small").textContent = meta.join(" · ");
    row.querySelector(".top-result small").textContent = item.results[0][0];
    row.querySelector(".top-result b").textContent = item.results[0][1];

    const open = row.querySelector(".open-save");
    open.setAttribute("aria-label", "Open " + item.name);
    open.addEventListener("click", () => reopen(item));
    const expand = row.querySelector(".show-save");
    expand.title = "View inputs and results, edit or move";
    const detail = row.querySelector(".saved-detail");
    detail.id = "details-" + item.id;
    expand.setAttribute("aria-controls", detail.id);
    expand.addEventListener("click", () => {
        detail.hidden = !detail.hidden;
        expand.setAttribute("aria-expanded", String(!detail.hidden));
        const container = row.querySelector(".saved-values");
        if (detail.hidden || container.childElementCount) return;
        row.querySelector(".saved-notes").textContent = item.notes;
        for (const section of ["inputs", "results"]) {
            const part = element("section", "");
            part.append(element("h3", section === "inputs" ? "Inputs" : "Saved results"));
            const dl = document.createElement("dl");
            for (const [label, value] of values(item, section)) {
                if (value) dl.append(element("dt", label), element("dd", value));
            }
            part.append(dl);
            container.append(part);
        }
    });
    row.querySelector("[data-edit]").addEventListener("click", () => {
        editCalculation(store, item, updated => {
            openGroup(group === null ? null : updated.projectId);
            notify("Calculation updated");
        });
    });
    row.querySelector("[data-copy-entry]").addEventListener("click", () => {
        const siblings = store.calculations.filter(other => other.projectId === item.projectId);
        const copy = {...item, id: undefined, name: uniqueName(item.name, siblings)};
        editCalculation(store, copy, saved => {
            openGroup(group === null ? null : saved.projectId);
            notify("Copy saved");
        });
    });
    row.querySelector("[data-remove]").addEventListener("click", () => {
        confirmDelete("Delete calculation?", "Delete “" + item.name + "” from this browser? This cannot be undone.", () => {
            store.deleteCalculation(item.id);
            showGroup();
            notify("Calculation deleted");
        });
    });
    return row;
}

byId("compare-saves").addEventListener("click", () => {
    const [left, right] = selected;
    const dialog = byId("workspace-dialog");
    dialog.replaceChildren(byId("comparison-template").content.cloneNode(true));
    dialog.querySelector("button").addEventListener("click", () => dialog.close());
    dialog.querySelector("p").textContent = catalog.get(left.tool).textContent.trim() + " · Differences are highlighted.";
    const header = dialog.querySelector("thead tr");
    header.cells[1].textContent = left.name;
    header.cells[2].textContent = right.name;
    const body = dialog.querySelector("tbody");
    for (const section of ["results", "inputs"]) {
        const a = values(left, section);
        const b = values(right, section);
        const heading = element("th", section === "inputs" ? "Inputs" : "Results");
        heading.colSpan = 3;
        body.insertRow().append(heading);
        for (const key of new Set([...a.keys(), ...b.keys()])) {
            if (!a.get(key) && !b.get(key)) continue;
            const row = body.insertRow();
            const label = element("th", key);
            label.scope = "row";
            row.append(label, element("td", a.get(key) || "—"), element("td", b.get(key) || "—"));
            if (a.get(key) !== b.get(key)) row.className = "different";
        }
    }
    dialog.showModal();
});

byId("new-project").addEventListener("click", () => editProject(store, null, openGroup));
byId("edit-project").addEventListener("click", () => editProject(store, folder, openGroup));
byId("delete-project").addEventListener("click", () => {
    const target = folder;
    confirmDelete("Delete project?", "Remove “" + target.name +
        "” and its notes? Its calculations will move to Unfiled.", () => {
        store.deleteProject(target.id);
        openGroup("");
        notify("Project removed. Calculations kept in Unfiled.");
    });
});

byId("export-backup").addEventListener("click", () => {
    const file = new Blob([store.backup(group)], {type: "application/json"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = group === null ? "all-projects.wolfworks.json" : "project.wolfworks.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
});
const picker = byId("backup-file");
byId("import-backup").addEventListener("click", () => picker.click());
picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    try {
        if (file.size > MAX_BYTES) throw new Error("Choose a backup up to 4 MiB.");
        const json = new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer());
        openGroup(store.importBackup(json));
        error("");
        notify("Backup imported as a copy");
    } catch (exception) {
        error(exception.message + " Existing projects are unchanged.");
    }
});

function load() {
    try {
        store = openWorkspace(localStorage);
        byId("project-workspace").hidden = false;
        byId("import-backup").disabled = byId("new-project").disabled = false;
        error("");
        showGroup();
    } catch {
        store = null;
        byId("project-workspace").hidden = true;
        byId("import-backup").disabled = byId("new-project").disabled = true;
        error("Could not read your projects. Check browser storage and reload. Existing data is unchanged.");
    }
}

window.addEventListener("hashchange", showGroup);
folderPicker.addEventListener("change", () => { location.hash = folderPicker.value; });
window.addEventListener("pageshow", event => { if (event.persisted) load(); });
window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    if (byId("workspace-dialog").open) {
        byId("workspace-dialog").addEventListener("close", load, {once: true});
    } else load();
});
search.addEventListener("input", filterList);
load();
