import {openWorkspace, STORAGE_KEY, MAX_BYTES, uniqueName, inspectBackup} from "./calculations.mjs";
import {STORAGE_KEY as PLC_KEY} from "./plc_projects.mjs";
import {byId, confirmDelete, confirmImport, copyProject, editList, editCalculation, editProject, notify} from "./workspace_dialog.mjs";
import {builtins} from "./project_templates.mjs";
import {previewReport, values} from "./reports.mjs";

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
let visibleItems;
let lists;
let visibleLists;
const plcUrl = byId("add-list").href;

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
    lists = store.lists.filter(l => group === null || l.projectId === group);
    folders.replaceChildren();
    folderPicker.replaceChildren();
    const counts = new Map();
    const all = [...store.calculations, ...store.lists];
    for (const item of all) counts.set(item.projectId, (counts.get(item.projectId) || 0) + 1);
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
    addFolder(null, "All items", all.length);
    addFolder("", "Unfiled", counts.get("") || 0);
    folders.append(element("h3", "My projects"));
    for (const project of store.projects) addFolder(project.id, project.name, counts.get(project.id) || 0);
    if (!store.projects.length) folders.append(element("p", "Create a project to group calculations and PLC lists."));

    byId("group-name").textContent = group === null ? "All items" : groupName(group);
    byId("project-notes").textContent = folder?.notes || "";
    byId("project-notes").hidden = !folder?.notes;
    const total = items.length + lists.length;
    byId("add-list").href = plcUrl + "#new=" + (group || "unfiled");
    byId("save-template").hidden = !folder;
    byId("edit-project").hidden = byId("delete-project").hidden = !folder;
    byId("export-backup").hidden = group === null || (!total && !folder);
    byId("export-backup").title = "Export this group including all I/O lists and calculations";
    document.querySelector(".calculation-filters").hidden = !total;
    byId("compare-saves").hidden = !items.length;
    byId("open-help").hidden = !items.length;
    byId("project-empty").hidden = Boolean(total);
    byId("empty-heading").textContent = folder ? "This project is empty" : "No saved items yet";
    updateBackupSummary();
    filterList();
}

function filterList() {
    const term = search.value.trim().toLowerCase();
    selected.clear();
    list.replaceChildren();
    visibleItems = items.filter(item => {
        const fields = [item.name, item.notes, groupName(item.projectId), catalog.get(item.tool).textContent];
        return fields.some(text => text.toLowerCase().includes(term));
    });
    for (const item of visibleItems) list.append(savedRow(item));
    visibleLists = lists.filter(entry => [entry.name, groupName(entry.projectId), "PLC I/O"].some(s => s.toLowerCase().includes(term))
        || entry.points.some(point => [point.tag_name, point.address, point.description].some(s => s.toLowerCase().includes(term))));
    byId("io-lists").replaceChildren(...visibleLists.map(listRow));
    const total = visibleItems.length + visibleLists.length;
    byId("group-report").hidden = !total;
    byId("group-report").textContent = "PDF report (" + total + ")";
    byId("no-saves").hidden = !term || !!total;
    updateSelection();
}

function listRow(entry) {
    const row = byId("io-row").content.firstElementChild.cloneNode(true);
    row.querySelector("strong").textContent = entry.name;
    const count = entry.points.length;
    row.querySelector("small").textContent = ["PLC I/O", count + (count === 1 ? " point" : " points"), groupName(entry.projectId)].join(" · ");
    const link = row.querySelector("a");
    link.href = plcUrl + "#list=" + entry.id;
    link.setAttribute("aria-label", "Open " + entry.name);
    row.querySelector("button").addEventListener("click", () => editList(store, entry, saved => {
        openGroup(saved.projectId);
        notify("List updated");
    }));
    return row;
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
    const link = catalog.get(item.tool);
    const target = link.href + "#saved=" + item.id + "." + item.updated;
    if (link.hasAttribute("data-local") || (!navigator.onLine && item.tool === "electrical.analog_scaling")) {
        location.assign(target);
        return;
    }
    if (!navigator.onLine) {
        notify("Recalculating this item needs a connection. Expand the saved row to view its results.");
        return;
    }
    const form = document.createElement("form");
    form.method = "post";
    form.action = target;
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

function reportItem(item) {
    return {...item, label: catalog.get(item.tool).textContent.trim(), group: groupName(item.projectId)};
}

byId("group-report").addEventListener("click", () => {
    previewReport(byId("group-name").textContent, visibleItems.map(reportItem), folder?.notes,
        visibleLists.map(item => ({...item, group: groupName(item.projectId)})));
});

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
    row.querySelector("[data-report]").addEventListener("click", () => previewReport(item.name, [reportItem(item)]));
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
        "” and its notes? Its calculations and I/O lists will move to Unfiled.", () => {
        store.deleteProject(target.id);
        openGroup("");
        notify("Project removed. Its items are in Unfiled.");
    });
});

function templatePicker() {
    const dialog = byId("workspace-dialog");
    dialog.replaceChildren(byId("templates-dialog").content.cloneNode(true));
    dialog.querySelector("button").addEventListener("click", () => dialog.close());
    const container = byId("template-list");
    function addOption(source, info, custom) {
        const item = element("article", "");
        item.append(element("strong", info.name), element("p", info.notes || "Copy this project's calculations and I/O lists."));
        const use = element("button", "Use template");
        use.type = "button";
        use.setAttribute("aria-label", "Use template " + info.name);
        use.addEventListener("click", () => {
            dialog.close();
            copyProject(store, source, info, false, openGroup);
        });
        item.append(use);
        if (custom) {
            const remove = element("button", "Delete");
            remove.type = "button";
            remove.className = "danger";
            remove.addEventListener("click", () => {
                dialog.close();
                confirmDelete("Delete template?", "Remove “" + info.name + "”? Existing projects will stay unchanged.", () => {
                    store.deleteTemplate(info.id);
                    showGroup();
                    notify("Template deleted");
                });
            });
            item.append(remove);
        }
        container.append(item);
    }
    if (store.templates.length) {
        container.append(element("h3", "My templates"));
        for (const template of store.templates) addOption(template.id, template, true);
    }
    container.append(element("h3", "Examples"));
    for (const source of builtins()) addOption(source, source.projects[0], false);
    dialog.showModal();
}

byId("templates").addEventListener("click", templatePicker);
byId("save-template").addEventListener("click", () => {
    copyProject(store, folder.id, folder, true, () => {
        showGroup();
        notify("Template saved. Open Templates to reuse it.");
    });
});

const lastExport = STORAGE_KEY + ".lastExport";
function updateBackupSummary() {
    const count = store.projects.length;
    const templates = store.templates.length;
    const total = store.calculations.length + store.lists.length;
    byId("workspace-stats").textContent = [count + (count === 1 ? " project" : " projects"),
        total + (total === 1 ? " item" : " items"), templates + (templates === 1 ? " template" : " templates")].join(" · ");
    byId("full-backup").disabled = !(count || templates || total);
    const note = byId("legacy-notice");
    note.textContent = store.legacyWarning || (store.migrating ?
        "Earlier PLC lists are in Unfiled. Your next save combines them with your projects." : "");
    note.hidden = !note.textContent;
    byId("original-plc").hidden = !store.legacyWarning && !store.migrating;
    try {
        const time = Number(localStorage.getItem(lastExport));
        byId("backup-date").textContent = time ? "Last export requested " + new Date(time).toLocaleString() : "No full export recorded.";
    } catch { /* Export history is optional. */ }
}

function download(data, name) {
    const file = new Blob([data], {type: "application/json"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
byId("original-plc").addEventListener("click", () => {
    const raw = localStorage.getItem(PLC_KEY);
    if (raw !== null) download(raw, "previous-plc-lists.json");
});
byId("export-backup").addEventListener("click", () => {
    const name = (folder?.name || "unfiled").replace(/[^a-zA-Z0-9_-]+/g, "-");
    download(store.backup(group), name + ".wolfworks.json");
});
byId("full-backup").addEventListener("click", () => {
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
    download(store.backup(), "wolfworks-" + stamp + "Z.wolfworks.json");
    try { localStorage.setItem(lastExport, String(Date.now())); } catch { /* Optional. */ }
    updateBackupSummary();
    notify("Workspace export requested. Check your downloads.");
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
        const plan = inspectBackup(json);
        const scope = plan.names.slice(0, 4).join(", ") + (plan.names.length > 4 ? " …" : "");
        const summary = "Projects " + plan.projects + " · Templates " + plan.templates +
            " · Calculations " + plan.calculations + " · I/O lists " + plan.lists + " · Points " + plan.points;
        confirmImport(summary + (scope ? " — " + scope : "") +
            ". Items are copied with fresh IDs. Matching names get a number. Existing items stay unchanged.", () => {
            openGroup(store.importBackup(json));
            error("");
            notify("Backup imported as a copy");
        });
    } catch (exception) {
        error(exception.message + " Existing projects are unchanged.");
    }
});

function load() {
    try {
        store = openWorkspace(localStorage);
        byId("project-workspace").hidden = false;
        byId("templates").disabled = byId("import-backup").disabled = byId("new-project").disabled = false;
        error("");
        showGroup();
    } catch {
        store = null;
        byId("project-workspace").hidden = true;
        byId("templates").disabled = byId("import-backup").disabled = byId("new-project").disabled = true;
        error("Could not read your projects. Check browser storage and reload. Existing data is unchanged.");
    }
}

window.addEventListener("hashchange", showGroup);
folderPicker.addEventListener("change", () => { location.hash = folderPicker.value; });
window.addEventListener("pageshow", event => { if (event.persisted) load(); });
window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY && event.key !== PLC_KEY && event.key !== null) return;
    if (byId("workspace-dialog").open) {
        byId("workspace-dialog").addEventListener("close", load, {once: true});
    } else load();
});
search.addEventListener("input", filterList);
load();
