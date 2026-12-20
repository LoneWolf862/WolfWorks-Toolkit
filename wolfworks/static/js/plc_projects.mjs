// Pure project operations shared by the browser editor and the Node test suite.
export const STORAGE_KEY = "wolfworks.plc.projects.v1";
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

function text(value, label, limit, required = true) {
    if (typeof value !== "string" || (required && !value.trim())) {
        throw new Error(label + " is required.");
    }
    if (value.trim().length > limit || /[\r\n\0]/.test(value)) {
        throw new Error(label + " must be one line of up to " + limit + " characters.");
    }
    return value.trim();
}

function number(value, label) {
    if (typeof value === "string" && value.trim()) value = Number(value);
    if (!Number.isFinite(value)) throw new Error("Enter a finite number for " + label + ".");
    return value;
}

const key = value => value.toLowerCase();

// Only these fields may leave the editor when opening the scaling calculator.
export function scalingFields(raw) {
    if (!["AI", "AO"].includes(raw.io_type)) throw new Error("Choose an analog point.");
    const fields = {io_type: raw.io_type};
    for (const range of ["signal", "engineering"]) {
        const min = number(raw[range + "_min"], range + " minimum");
        const max = number(raw[range + "_max"], range + " maximum");
        if (min === max) throw new Error("The " + range + " limits must be different.");
        fields[range + "_min"] = min;
        fields[range + "_max"] = max;
        fields[range + "_unit"] = text(raw[range + "_unit"], range === "signal"
            ? "Signal unit" : "Engineering unit", 20);
    }
    return fields;
}

export function normalizePoint(raw) {
    if (!raw || typeof raw !== "object") throw new Error("Expected an I/O point.");
    const type = raw.io_type;
    if (!["DI", "DO", "AI", "AO"].includes(type)) throw new Error("Invalid I/O type.");
    const point = {
        tag_name: text(raw.tag_name, "Tag name", 80),
        io_type: type,
        address: text(raw.address, "Address", 100),
        description: text(raw.description ?? "", "Description", 255, false),
    };
    if (type === "AI" || type === "AO") {
        Object.assign(point, scalingFields(raw));
    }
    return point;
}

export function validateProject(project) {
    if (project?.version !== 1 || !Array.isArray(project.points)) {
        throw new Error("Choose a WolfWorks project JSON file (version 1).");
    }
    const name = text(project.name, "Project name", 80);
    const tags = new Set();
    const addresses = new Set();
    const points = project.points.map((raw, i) => {
        try {
            const point = normalizePoint(raw);
            const tag = key(point.tag_name);
            const address = key(point.address);
            if (tags.has(tag)) throw new Error("Tag " + point.tag_name + " is already in use.");
            if (addresses.has(address)) throw new Error("Address " + point.address + " is already assigned.");
            tags.add(tag);
            addresses.add(address);
            return point;
        } catch (error) {
            throw new Error("Point " + (i + 1) + " — " + error.message);
        }
    });
    return {version: 1, name, points};
}

export function newProject(name = "Untitled project") {
    return validateProject({version: 1, name, points: []});
}

export function savePoint(project, fields, index = null) {
    const points = project.points.slice();
    if (index !== null && !points[index]) throw new Error("This point no longer exists.");
    points[index ?? points.length] = fields;
    return validateProject({...project, points});
}

export function importProject(json, projects) {
    let data;
    try {
        data = JSON.parse(json);
    } catch {
        throw new Error("The selected file is not valid JSON.");
    }
    return importedCopy(data, projects);
}

export function importedCopy(data, projects) {
    const project = validateProject(data);
    const names = new Set(projects.map(p => key(p.name)));
    const original = project.name;
    for (let i = 2; names.has(key(project.name)); i++) {
        const suffix = " (" + i + ")";
        project.name = original.slice(0, 80 - suffix.length).trimEnd() + suffix;
    }
    return project;
}

export function validateList(data) {
    if (!Array.isArray(data) || !data.length) throw new Error("Invalid project list.");
    const projects = data.map(validateProject);
    if (new Set(projects.map(p => key(p.name))).size !== projects.length) {
        throw new Error("A project with this name already exists.");
    }
    return projects;
}

// Validate the entire change before committing. Leave the previous value intact
// on quota, parse or validation errors. A stale tab must reload before writing.
export function openProjects(storage) {
    let snapshot = storage.getItem(STORAGE_KEY);
    const initial = snapshot === null ? [newProject()] : validateList(JSON.parse(snapshot));
    return {
        projects: initial,
        save(next) {
            if (storage.getItem(STORAGE_KEY) !== snapshot) {
                throw new Error("Projects changed in another tab. Reload before saving.");
            }
            const projects = validateList(next);
            const json = JSON.stringify(projects);
            if (projects.some(p => new Blob([JSON.stringify(p)]).size > MAX_FILE_BYTES)) {
                throw new Error("A project exceeds the 2 MB limit. Split it into smaller projects.");
            }
            try {
                storage.setItem(STORAGE_KEY, json);
            } catch {
                throw new Error("Could not save in this browser. Export a backup and check free storage.");
            }
            snapshot = json;
            this.projects = projects;
        },
    };
}
