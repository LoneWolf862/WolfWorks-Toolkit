import {uniqueName} from "./calculations.mjs";

export const byId = id => document.getElementById(id);
const dialog = byId("workspace-dialog");
let timer;

export function notify(message) {
    clearTimeout(timer);
    byId("notice").textContent = message;
    timer = setTimeout(() => { byId("notice").textContent = ""; }, 3600);
}

// No saved text goes into markup. Attach controls only while editing so they
// never participate in the calculator's own form or keyboard shortcuts.
function edit({title, description, submit, entry, projects, allowCopy, accept, danger = false, list = false}) {
    const form = document.createElement("form");
    form.method = "dialog";
    form.append(byId("workspace-editor").content.cloneNode(true));
    dialog.replaceChildren(form);
    const field = byId("entry-name");
    const notes = byId("entry-notes");
    const project = byId("entry-project");
    const newName = byId("entry-project-name");
    const button = byId("entry-accept");
    const copy = byId("entry-copy");
    const error = form.querySelector(".error");
    byId("workspace-title").textContent = title;
    byId("workspace-description").textContent = description;
    button.textContent = submit;
    copy.hidden = !allowCopy;
    byId("workspace-fields").hidden = !entry;
    field.disabled = !entry;
    if (entry) {
        field.value = entry.name;
        notes.value = entry.notes;
        byId("entry-location").hidden = !projects;
        if (!projects) byId("entry-label").textContent = "Name";
        if (list) {
            byId("entry-label").textContent = "I/O list name";
            notes.hidden = form.querySelector("label[for=entry-notes]").hidden = true;
        }
    }
    button.classList.toggle("danger", danger);
    if (projects) {
        project.append(new Option("Unfiled", ""));
        for (const item of projects) project.append(new Option(item.name, item.id));
        project.append(new Option("+ New project", "new"));
        project.value = entry.projectId;
        project.addEventListener("change", () => {
            newName.disabled = byId("entry-new").hidden = project.value !== "new";
            if (!newName.disabled) newName.focus();
        });
    }
    for (const cancel of form.querySelectorAll("[data-cancel]")) {
        cancel.addEventListener("click", () => dialog.close());
    }
    form.addEventListener("submit", event => {
        event.preventDefault();
        try {
            accept({name: field.value.trim(), notes: notes.value.trim(), projectId: project.value},
                newName.disabled ? null : newName.value, event.submitter === copy);
            dialog.close();
        } catch (exception) {
            error.textContent = exception.message;
            error.hidden = false;
        }
    });
    dialog.showModal();
    if (entry) {
        field.focus();
        field.select();
    } else form.querySelector("footer [data-cancel]").focus();
}

export function editProject(store, project, onSaved) {
    edit({
        title: project ? "Edit project" : "New project",
        description: "Group related calculations and PLC I/O lists in this browser.",
        submit: project ? "Save changes" : "Create project",
        entry: project || {name: "", notes: ""},
        accept: ({name, notes}) => onSaved(store.saveProject({id: project?.id, name, notes})),
    });
}

export function confirmDelete(title, description, accept) {
    edit({title, description, submit: "Delete", danger: true, accept});
}

export function confirmImport(description, accept) {
    edit({title: "Review backup", description, submit: "Import a copy", accept});
}

export function editList(store, item, onSaved) {
    edit({title: "Edit I/O list", description: "Rename or move this list with all its points.",
        submit: "Save changes", projects: store.projects, list: true, entry: {...item, notes: ""},
        accept: ({name, projectId}, newProject) => onSaved(store.saveList({...item, name, projectId}, newProject))});
}

export function copyProject(store, source, info, template, onSaved) {
    const proposed = info.name + (template ? " template" : "");
    const name = uniqueName(proposed.slice(0, 80), [...store.projects, ...store.templates]);
    edit({
        title: template ? "Save as template" : "Create from template",
        description: template ? "Keep an independent copy of the notes, calculations and I/O lists on this device."
            : "You can change the new project without affecting the template.",
        entry: {name, notes: info.notes}, submit: template ? "Save template" : "Create project",
        accept: fields => onSaved(store.copyProject(source, fields.name, fields.notes, template)),
    });
}

export function editCalculation(store, item, onSaved, inTool = false) {
    const existing = Boolean(item.id);
    const siblings = projectId => store.calculations.filter(c => c.projectId === projectId);
    const name = existing ? item.name : uniqueName(item.name, siblings(item.projectId));
    edit({
        title: existing ? (inTool ? "Update calculation" : "Edit calculation") : "Save calculation",
        description: inTool ? "Inputs and results are saved in this browser. Export a backup from Projects."
            : "Rename, move or annotate this calculation without recalculating.",
        submit: existing ? "Save changes" : "Save calculation",
        entry: {...item, name}, projects: store.projects, allowCopy: existing,
        accept(fields, projectName, copy) {
            const record = {...item, ...fields};
            if (copy) {
                delete record.id;
                record.name = uniqueName(record.name, siblings(record.projectId));
            }
            onSaved(store.saveCalculation(record, projectName));
        },
    });
}
