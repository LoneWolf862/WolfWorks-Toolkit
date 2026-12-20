import {
    STORAGE_KEY, MAX_FILE_BYTES, newProject, savePoint, importProject, scalingFields, validateProject,
} from "./plc_projects.mjs";
import {openWorkspace, STORAGE_KEY as WORKSPACE, uniqueName} from "./calculations.mjs";
import {csvTemplate, exportCsv, importCsv} from "./plc_csv.mjs";
import {decodeFile} from "./file_data.mjs";

const byId = id => document.getElementById(id);
const form = byId("point-form");
const selector = byId("project");
const folder = byId("list-folder");
const projectsUrl = byId("view-project").href;
let lists;
const importInput = byId("project-file");
const activeKey = STORAGE_KEY + ".selected";
let store;
let selected = 0;
let editing = null;
let dirty = false;

function warn(message) {
    byId("storage-warning").textContent = message;
    byId("storage-warning").hidden = false;
}

try {
    store = openWorkspace(window.localStorage);
    if (store.legacyWarning) warn(store.legacyWarning);
} catch {
    // Never replace unreadable data. Let the user work and export a backup.
    const memory = new Map();
    store = openWorkspace({
        getItem: key => memory.get(key) ?? null,
        setItem: (key, value) => memory.set(key, value),
    });
    warn("Local projects could not be opened. Changes are temporary. Export before leaving this page.");
}

const query = new URLSearchParams(location.hash.slice(1));
let last = query.get("list");
let group = query.get("new");
try {
    last ??= sessionStorage.getItem(activeKey);
    group ??= sessionStorage.getItem(WORKSPACE + ".selected");
} catch { /* Session storage is optional. */ }
if (!store.projects.some(p => p.id === group)) group = "";
lists = store.lists;
selected = lists.findIndex(p => p.id === last || p.name === last);
if (selected < 0) selected = Math.max(0, lists.findIndex(p => p.projectId === group));
if (!lists.length || query.has("new")) {
    selected = lists.length;
    const siblings = lists.filter(p => p.projectId === group);
    lists.push({...newProject(uniqueName("Untitled list", siblings)), projectId: group});
}
if (query.has("list") && !lists.some(p => p.id === query.get("list"))) warn("That list has moved or was deleted. Check your current selection.");
if (query.has("new") || query.has("list")) history.replaceState(null, "", location.pathname);

function current() {
    return lists[selected];
}

function notify(message, error = false) {
    const status = byId("project-message");
    status.textContent = message;
    status.classList.toggle("error", error);
}

const dialog = byId("project-dialog");
const nameInput = byId("project-name");
byId("dialog-cancel").addEventListener("click", () => dialog.close("cancel"));
byId("dialog-form").addEventListener("submit", event => {
    event.preventDefault();
    dialog.close("accept");
});

function ask(title, message, actionLabel, name = null, label = "I/O list name") {
    const naming = name !== null;
    document.querySelector("label[for=project-name]").textContent = label;
    byId("dialog-title").textContent = title;
    byId("dialog-message").textContent = message;
    byId("dialog-accept").textContent = actionLabel;
    byId("dialog-accept").classList.toggle("danger", !naming);
    byId("project-name-field").hidden = !naming;
    nameInput.disabled = !naming;
    nameInput.value = name ?? "";
    dialog.returnValue = "";
    dialog.showModal();
    if (naming) {
        nameInput.focus();
        nameInput.select();
    } else {
        byId("dialog-cancel").focus();
    }
    return new Promise(resolve => {
        dialog.addEventListener("close", () => {
            if (dialog.returnValue !== "accept") resolve(null);
            else resolve(naming ? nameInput.value.trim() : true);
        }, {once: true});
    });
}

function allowDiscard() {
    return !dirty || ask("Discard changes?", "The current point has unsaved changes.", "Discard");
}

function showAnalog() {
    const analog = ["AI", "AO"].includes(byId("io_type").value);
    byId("analog-fields").hidden = !analog;
    byId("analog-fields").disabled = !analog;
}

function setEditor(index = null) {
    form.reset();
    editing = index;
    dirty = false;
    if (index !== null) {
        for (const [key, value] of Object.entries(current().points[index])) {
            form.elements.namedItem(key).value = value;
        }
    }
    byId("form-title").textContent = index === null ? "Add I/O Point" : "Edit I/O Point";
    byId("save-point").textContent = index === null ? "Add I/O Point" : "Save Changes";
    byId("cancel-edit").hidden = index === null;
    byId("point-error").hidden = true;
    showAnalog();
}

function render() {
    const project = current();
    const folders = new Map([["", "Unfiled"], ...store.projects.map(p => [p.id, p.name])]);
    selector.replaceChildren(...lists.map((p, i) => new Option(p.name + " · " + folders.get(p.projectId), String(i))));
    selector.value = String(selected);
    folder.replaceChildren(...Array.from(folders, ([value, name]) => new Option(name, value)), new Option("+ New project", "new"));
    folder.value = project.projectId;
    byId("view-project").href = projectsUrl + "#" + (project.projectId || "unfiled");
    byId("delete-project").disabled = !project.id;
    try {
        sessionStorage.setItem(activeKey, project.id || project.name);
        sessionStorage.setItem(WORKSPACE + ".selected", project.projectId);
    } catch { /* The project is still editable without tab preferences. */ }
    const count = project.points.length;
    byId("point-count").textContent = count
        ? count + (count === 1 ? " point" : " points") + " in " + project.name
        : project.id ? "No points yet. Add the first tag." : "Draft list. Add a point or rename the list to save it.";
    byId("points-table").hidden = count === 0;
    byId("export-csv").disabled = count === 0;
    const body = byId("points");
    body.replaceChildren();
    project.points.forEach((point, i) => {
        const row = body.insertRow();
        const range = point.signal_unit
            ? point.signal_min + " – " + point.signal_max + " " + point.signal_unit +
              " → " + point.engineering_min + " – " + point.engineering_max + " " + point.engineering_unit
            : "—";
        for (const value of [point.tag_name, point.io_type, point.address, point.description || "—", range]) {
            row.insertCell().textContent = value;
        }
        const actions = row.insertCell();
        actions.className = "io-actions";
        if (point.io_type === "AI" || point.io_type === "AO") {
            const link = document.createElement("a");
            // A fragment stays in the browser. Keep the editor and its drafts open.
            const params = new URLSearchParams(scalingFields(point));
            if (project.projectId) params.set("folder", project.projectId);
            link.href = byId("points-table").dataset.scalingUrl + "#" + params;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Scale";
            link.setAttribute("aria-label", "Scale " + point.tag_name + " (new tab)");
            actions.append(link);
        }
        for (const label of ["Edit", "Delete"]) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.setAttribute("aria-label", label + " " + point.tag_name);
            button.dataset.index = i;
            button.dataset.action = label;
            if (label === "Delete") button.className = "danger";
            actions.append(button);
        }
    });
    setEditor();
}

function commit(project, message, newFolder = null) {
    const saved = store.saveList(project, newFolder);
    lists = store.lists;
    selected = lists.findIndex(p => p.id === saved.id);
    render();
    notify(message);
}

function replaceProject(project, message) {
    commit({...current(), ...project}, message);
}

folder.addEventListener("change", async () => {
    const target = folder.value;
    folder.value = current().projectId;
    try {
        if (!await allowDiscard()) return;
        const name = target === "new" ? await ask("New project", "Keep this list with related calculations.", "Create project", "", "Project name") : null;
        if (target === "new" && !name) return;
        if (!current().id && !name) {
            current().projectId = target;
            current().name = uniqueName("Untitled list", store.lists.filter(l => l.projectId === target));
            render();
        } else commit({...current(), projectId: target}, "Project updated.", name);
    } catch (error) { notify(error.message, true); }
});

function action(id, handler) {
    byId(id).addEventListener("click", async event => {
        try {
            await handler(event);
        } catch (error) {
            notify(error.message, true);
        }
    });
}

byId("io_type").addEventListener("change", showAnalog);
form.addEventListener("input", () => { dirty = true; });
form.addEventListener("submit", event => {
    event.preventDefault();
    try {
        const fields = Object.fromEntries(new FormData(form));
        const project = savePoint(current(), fields, editing);
        replaceProject(project, fields.tag_name + (editing === null ? " added." : " updated."));
        byId("tag_name").focus();
    } catch (error) {
        byId("point-error").textContent = error.message;
        byId("point-error").hidden = false;
    }
});

action("cancel-edit", () => setEditor());
action("points", async event => {
    const button = event.target.closest("button");
    if (!button || !await allowDiscard()) return;
    const index = Number(button.dataset.index);
    const point = current().points[index];
    if (button.dataset.action === "Edit") {
        notify("");
        setEditor(index);
        byId("tag_name").focus();
    } else if (await ask("Delete point?", "Remove " + point.tag_name + " from " + current().name + "?", "Delete point")) {
        const points = current().points.filter((_, i) => i !== index);
        replaceProject({...current(), points}, "Point deleted.");
    }
});

selector.addEventListener("change", async () => {
    if (!await allowDiscard()) {
        selector.value = String(selected);
        return;
    }
    selected = Number(selector.value);
    render();
    notify("");
});

action("new-project", async () => {
    if (!await allowDiscard()) return;
    const name = await ask("New I/O list", "Create another list in the selected project.", "Create list", "");
    if (name === null) return;
    commit({...newProject(name), projectId: current().projectId}, "List created.");
});
action("rename-project", async () => {
    if (!await allowDiscard()) return;
    const name = await ask("Rename list", "All points will stay in this list.", "Rename", current().name);
    if (name !== null) replaceProject({...current(), name}, "List renamed.");
});
action("delete-project", async () => {
    if (!await allowDiscard()) return;
    if (!await ask("Delete list?", "Remove “" + current().name +
        "” and its points? Other items in the project will be kept.", "Delete list")) return;
    const {id, projectId} = current();
    store.deleteList(id);
    lists = store.lists;
    selected = Math.max(0, lists.findIndex(p => p.projectId === projectId));
    if (!lists.length) lists.push({...newProject("Untitled list"), projectId});
    render();
    notify("List deleted.");
});

function download(blob, name) {
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportPoints(csv) {
    const name = current().name.replace(/[^\w-]+/g, "_") || "project";
    if (csv) download(new Blob([exportCsv(current())], {type: "text/csv;charset=utf-8"}), name + ".csv");
    else download(new Blob([JSON.stringify(validateProject(current()))], {type: "application/json"}), name + ".plc.json");
    notify(dirty ? "Export includes saved points only. Finish the open edit to include it." : "I/O list export prepared.");
}
action("export-project", () => exportPoints(false));
action("export-csv", () => exportPoints(true));
action("csv-template", () => download(new Blob([csvTemplate()], {type: "text/csv;charset=utf-8"}), "PLC-template.csv"));

const csvInput = byId("csv-file");
action("import-csv", () => csvInput.click());
csvInput.addEventListener("change", async () => {
    const file = csvInput.files[0];
    csvInput.value = "";
    if (!file) return;
    try {
        if (file.size > MAX_FILE_BYTES) throw new Error("Choose a CSV file up to 2 MiB.");
        const project = importCsv(decodeFile(await file.arrayBuffer()), file.name, store.lists.filter(p => p.projectId === current().projectId));
        if (!await allowDiscard()) return;
        const counts = ["DI", "DO", "AI", "AO"].map(type =>
            project.points.filter(p => p.io_type === type).length + " " + type).join(" · ");
        const name = await ask("Import I/O list", counts + ". Existing lists will stay unchanged.", "Import", project.name);
        if (name === null) return;
        commit({...project, name, projectId: current().projectId}, "Imported as " + name + ".");
    } catch (error) {
        notify(error.message, true);
    }
});

action("import-project", () => importInput.click());
importInput.addEventListener("change", async () => {
    const file = importInput.files[0];
    if (!file) return;
    importInput.value = "";
    try {
        if (file.size > MAX_FILE_BYTES) throw new Error("Select a JSON project smaller than 2 MB.");
        const project = importProject(await file.text(), store.lists.filter(p => p.projectId === current().projectId));
        if (!await allowDiscard()) return;
        commit({...project, projectId: current().projectId}, "Imported as " + project.name + ".");
    } catch (error) {
        notify(error.message, true);
    }
});

window.addEventListener("storage", event => {
    if (event.key === STORAGE_KEY || event.key === WORKSPACE || event.key === null) {
        if (!dirty && !dialog.open && current().id) {
            try {
                const fresh = openWorkspace(localStorage);
                const index = fresh.lists.findIndex(list => list.id === current().id);
                if (index >= 0) {
                    store = fresh;
                    lists = store.lists;
                    selected = index;
                    render();
                    return;
                }
            } catch { /* Keep the last usable copy until reload. */ }
        }
        warn("Projects changed in another tab. Reload this page before editing.");
    }
});
byId("editor-fields").disabled = false;
selector.disabled = false;
folder.disabled = false;
render();
