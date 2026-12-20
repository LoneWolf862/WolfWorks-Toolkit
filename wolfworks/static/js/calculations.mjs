import {MAX_FILE_BYTES, STORAGE_KEY as PLC_KEY, validateProject, validateList} from "./plc_projects.mjs";

// Reuse the original key so that a stale v1 tab detects a changed snapshot.
export const STORAGE_KEY = "wolfworks.calculations.v1";
export const MAX_BYTES = 4 * 1024 * 1024;
const empty = () => ({type: "wolfworks.workspace", version: 2, projects: [], calculations: [], lists: []});
const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, "0")).join("");

// Only calculator fields may be replayed. In particular, a backup can never set a
// URL, submit an export, initiate a rack transfer, or supply arbitrary form keys.
const fields = new Map([
    ["plc.register_decoder", "width representation byte_order register_value"],
    ["electrical.unit_converter", "quantity input_value from_unit to_unit"],
    ["electrical.ohms_law", "voltage current resistance power"],
    ["electrical.voltage_divider", "input_voltage resistor_1 resistor_2"],
    ["electrical.resistance", "configuration resistors"],
    ["electrical.analog_scaling", "direction value_to_convert signal_min signal_max signal_unit engineering_min engineering_max engineering_unit"],
    ["electrical.adc_dac", "calculation_type"],
    ["electrical.clock_timing", "mode"],
    ["networking.index", "network"],
    ["networking.hosts", "hosts growth network"],
    ["networking.subnets", "network target"],
    ["networking.vlans", "network growth vlan_id name devices"],
    ["servertools.index", "name quantity watts peak hours voltage circuit_amps power_factor limit_percent headroom rate"],
    ["servertools.ups_runtime", "typical peak power_factor headroom profile shutdown reduction"],
]);

// Only the enabled controls of a multi-mode form are submitted.
function activeFields(tool, inputs) {
    const {profile, calculation_type: kind, mode, direction, gateway} = Object.fromEntries(inputs);
    if (tool === "networking.hosts" && gateway === "yes") return "gateway";
    if (tool === "servertools.ups_runtime") {
        if (profile === "curve") return "rated_w rated_va curve";
        if (profile === "energy") return "rated_w rated_va battery_wh efficiency";
    }
    if (tool === "electrical.adc_dac") {
        check(kind === "adc" || kind === "dac");
        return kind === "adc" ? "adc_input_voltage adc_min_voltage adc_max_voltage adc_bits"
            : "dac_digital_count dac_min_voltage dac_max_voltage dac_bits";
    }
    if (tool === "electrical.clock_timing") {
        switch (mode) {
            case "frequency_period":
                check(["frequency_to_period", "period_to_frequency"].includes(direction));
                return direction === "frequency_to_period" ? "direction frequency frequency_unit" : "direction period period_unit";
            case "cycles_time":
                check(["cycles_to_time", "time_to_cycles"].includes(direction));
                return "direction clock_frequency clock_frequency_unit " + (direction === "cycles_to_time" ? "cycles" : "time time_unit");
            case "clock_divider": return "source_frequency source_frequency_unit target_frequency target_frequency_unit";
            case "timer": return "clock_frequency clock_frequency_unit target_time target_time_unit";
            case "pwm": return "clock_frequency clock_frequency_unit target_frequency target_frequency_unit duty_cycle";
            case "uart": return "uart_clock_frequency uart_clock_frequency_unit target_baud oversampling data_bits parity stop_bits";
            default: throw new Error("Unknown timing mode.");
        }
    }
    return "";
}
const columns = new Map([
    ["networking.vlans", ["vlan_id", "name", "devices"]],
    ["servertools.index", ["name", "quantity", "watts", "peak", "hours"]],
]);

function check(valid, message = "Choose a valid WolfWorks backup.") {
    if (!valid) throw new Error(message);
}

function text(value, limit, singleLine = false) {
    check(typeof value === "string" && value.length <= limit && !value.includes("\0"), "Check the length and format of the saved text.");
    if (!singleLine) return value;
    check(value.trim() && !/[\r\n]/.test(value), "Enter a name on one line.");
    return value.trim();
}

function pairs(list, limit) {
    check(Array.isArray(list) && list.length > 0 && list.length <= limit);
    return list.map(pair => {
        check(Array.isArray(pair) && pair.length === 2);
        return [text(pair[0], 160, true), text(pair[1], 65536)];
    });
}

function validateInputs(tool, data) {
    check(fields.has(tool), "This calculator is not supported.");
    const repeated = columns.get(tool) || [];
    const counts = new Map();
    const inputs = pairs(data, 330);
    const allowed = (fields.get(tool) + " " + activeFields(tool, inputs)).trim().split(" ");
    for (const [key] of inputs) {
        const count = (counts.get(key) || 0) + 1;
        check(allowed.includes(key) && count <= (repeated.includes(key) ? 64 : 1),
            "Unexpected field in saved calculation.");
        counts.set(key, count);
    }
    check(counts.size === allowed.length, "Missing fields in saved calculation.");
    for (const key of repeated) {
        check(counts.has(key) && counts.get(key) === counts.get(repeated[0]), "Incomplete rows in saved calculation.");
    }
    return inputs;
}

function named(entry) {
    check(entry && typeof entry.id === "string" && /^[a-f0-9]{32}$/.test(entry.id));
    return {id: entry.id, name: text(entry.name, 80, true), notes: text(entry.notes, 2000).trim()};
}

function validate(raw) {
    const old = raw?.type === "wolfworks.calculations" && raw.version === 1;
    check((old || (raw?.type === "wolfworks.workspace" && raw.version === 2 && Array.isArray(raw.lists))) &&
        Array.isArray(raw.projects) && Array.isArray(raw.calculations), "Choose a WolfWorks workspace or calculation backup.");
    const data = empty();
    const projectIds = new Set([""]);
    const ids = new Set();
    const projectNames = new Set();
    const names = new Set();
    for (const entry of raw.projects) {
        const project = named(entry);
        if (!old && entry.template === true) project.template = true;
        check(!projectIds.has(project.id));
        check(!projectNames.has(project.name.toLowerCase()), "A project with that name already exists.");
        projectNames.add(project.name.toLowerCase());
        projectIds.add(project.id);
        data.projects.push(project);
    }
    for (const entry of raw.calculations) {
        const record = named(entry);
        const {projectId, tool, updated} = entry;
        check(!ids.has(record.id) && projectIds.has(projectId));
        check(Number.isSafeInteger(updated) && updated > 0 && updated < 8640000000000000);
        const key = projectId + "/" + record.name.toLowerCase();
        check(!names.has(key), "That calculation name is taken in this project. Choose another name.");
        names.add(key);
        ids.add(record.id);
        data.calculations.push({...record, projectId, updated, tool,
            inputs: validateInputs(tool, entry.inputs), results: pairs(entry.results, 128)});
    }
    const listNames = new Set();
    for (const list of old ? [] : raw.lists) {
        const clean = validateProject(list);
        const {id, projectId} = list;
        check(typeof id === "string" && /^[a-f0-9]{32}$/.test(id) && !ids.has(id) && projectIds.has(projectId));
        check(new Blob([JSON.stringify(clean)]).size <= MAX_FILE_BYTES, "An I/O list exceeds 2 MiB.");
        const key = projectId + "/" + clean.name.toLowerCase();
        check(!listNames.has(key), "That I/O list name is taken in this project.");
        ids.add(id);
        listNames.add(key);
        data.lists.push({...clean, id, projectId});
    }
    return data;
}

function parse(json) {
    check(new Blob([json]).size <= MAX_BYTES, "The backup exceeds 4 MiB.");
    try { return JSON.parse(json); } catch { throw new Error("Choose a valid JSON file."); }
}

export function uniqueName(name, items) {
    const used = new Set(items.map(item => item.name.toLowerCase()));
    let value = name;
    for (let n = 2; used.has(value.toLowerCase()); n++) {
        const suffix = " (" + n + ")";
        value = name.slice(0, 80 - suffix.length).trimEnd() + suffix;
    }
    return value;
}

function scope(data, projectId) {
    if (projectId === null) return data;
    return {...data, projects: data.projects.filter(p => p.id === projectId),
        calculations: data.calculations.filter(c => c.projectId === projectId),
        lists: data.lists.filter(list => list.projectId === projectId)};
}

function merge(data, incoming) {
    const mapped = new Map([["", ""]]);
    for (const project of incoming.projects) {
        const newId = id();
        mapped.set(project.id, newId);
        data.projects.push({...project, id: newId, name: uniqueName(project.name, data.projects)});
    }
    const unfiled = data.calculations.filter(item => !item.projectId);
    for (const item of incoming.calculations) {
        const projectId = mapped.get(item.projectId);
        const name = projectId ? item.name : uniqueName(item.name, unfiled);
        const copy = {...item, id: id(), projectId, name};
        if (!projectId) unfiled.push(copy);
        data.calculations.push(copy);
    }
    const unfiledLists = data.lists.filter(item => !item.projectId);
    for (const item of incoming.lists) {
        const projectId = mapped.get(item.projectId);
        const name = projectId ? item.name : uniqueName(item.name, unfiledLists);
        const copy = {...item, id: id(), projectId, name};
        if (!projectId) unfiledLists.push(copy);
        data.lists.push(copy);
    }
    return incoming.projects.length === 1 && !incoming.projects[0].template
        && [...incoming.calculations, ...incoming.lists].every(item => item.projectId)
        ? mapped.get(incoming.projects[0].id) : null;
}

function readBackup(json) {
    const raw = parse(json);
    if (Array.isArray(raw) || (raw?.version === 1 && !raw.type && Array.isArray(raw.points))) {
        const lists = validateList(Array.isArray(raw) ? raw : [raw]);
        return validate({...empty(), lists: lists.map(list => ({...list, id: id(), projectId: ""}))});
    }
    const data = validate(raw);
    check(data.projects.length || data.calculations.length || data.lists.length, "This backup is empty.");
    return data;
}

export function inspectBackup(json) {
    const data = readBackup(json);
    return {projects: data.projects.filter(p => !p.template).length, templates: data.projects.filter(p => p.template).length,
        calculations: data.calculations.length, lists: data.lists.length,
        points: data.lists.reduce((n, list) => n + list.points.length, 0),
        names: data.projects.map(p => p.name)};
}

export function openWorkspace(storage) {
    let snapshot = storage.getItem(STORAGE_KEY);
    const original = snapshot === null ? null : parse(snapshot);
    let data = snapshot === null ? empty() : validate(original);
    let legacy = storage.getItem(PLC_KEY);
    let legacyWarning = "";
    let migrating = false;
    if (legacy !== null) {
        try {
            if (original?.version === 2) throw new Error();
            // Stable temporary IDs let links work before the first explicit save.
            const taken = new Set([...data.projects, ...data.calculations].map(item => item.id));
            let counter = 0;
            const lists = validateList(JSON.parse(legacy)).map(list => {
                let candidate;
                do { candidate = (++counter).toString(16).padStart(32, "0"); } while (taken.has(candidate));
                return {...list, projectId: "", id: candidate};
            });
            const combined = validate({...data, lists});
            if (new Blob([JSON.stringify(combined)]).size > MAX_BYTES) throw new Error();
            data = combined;
            migrating = true;
        } catch {
            legacyWarning = "An older PLC copy is separate from this workspace. Export the original before clearing site data.";
        }
    }

    const visible = items => {
        const templates = new Set(data.projects.filter(p => p.template).map(p => p.id));
        return items.filter(item => !templates.has(item.projectId));
    };

    // Use a single write for every action, including creating a project during
    // a save. Failed validation, stale tabs and quota errors leave both copies intact.
    function commit(change) {
        const draft = {...data, projects: [...data.projects], calculations: [...data.calculations], lists: [...data.lists]};
        const result = change(draft);
        const next = validate(draft);
        const json = JSON.stringify(next);
        check(new Blob([json]).size <= MAX_BYTES, "Projects exceed 4 MiB. Export a backup and free some space.");
        check(storage.getItem(STORAGE_KEY) === snapshot && storage.getItem(PLC_KEY) === legacy,
            "Projects changed in another tab. Reload before saving.");
        try {
            storage.setItem(STORAGE_KEY, json);
            if (storage.getItem(STORAGE_KEY) !== json) throw new Error();
        } catch {
            throw new Error("Could not save. Check site storage and available space, then try again.");
        }
        snapshot = json;
        data = next;
        if (migrating) {
            // Retire the old key only after a verified successful write of the entire workspace.
            migrating = false;
            try {
                if (storage.getItem(PLC_KEY) === legacy && storage.getItem(STORAGE_KEY) === json) {
                    storage.removeItem(PLC_KEY);
                    legacy = null;
                } else legacyWarning = "The original PLC copy is still on this device.";
            } catch { legacyWarning = "The original PLC copy is still on this device."; }
        }
        return result;
    }

    function writeProject(draft, project) {
        const entry = {...project, id: project.id || id()};
        if (!project.id) draft.projects.push(entry);
        else {
            const index = draft.projects.findIndex(p => p.id === project.id);
            check(index >= 0, "This project no longer exists.");
            draft.projects[index] = entry;
        }
        return entry.id;
    }

    return {
        get projects() { return data.projects.filter(p => !p.template); },
        get templates() { return data.projects.filter(p => p.template); },
        get calculations() { return visible(data.calculations); },
        get lists() { return visible(data.lists); },
        get legacyWarning() { return legacyWarning; },
        get migrating() { return migrating; },
        saveList(item, newProjectName = null) {
            const listId = commit(draft => {
                const projectId = newProjectName === null ? item.projectId :
                    writeProject(draft, {name: newProjectName, notes: ""});
                const record = {...item, projectId, id: item.id || id()};
                const index = draft.lists.findIndex(list => list.id === item.id);
                check(!item.id || index >= 0, "This I/O list no longer exists.");
                if (item.id) draft.lists[index] = record;
                else draft.lists.push(record);
                return record.id;
            });
            return data.lists.find(list => list.id === listId);
        },
        deleteList(listId) {
            commit(draft => { draft.lists = draft.lists.filter(p => p.id !== listId); });
        },
        saveProject(project) {
            return commit(draft => writeProject(draft, project));
        },
        saveCalculation(item, newProjectName = null) {
            const savedId = commit(draft => {
                const projectId = newProjectName === null ? item.projectId :
                    writeProject(draft, {name: newProjectName, notes: ""});
                const existing = draft.calculations.find(entry => entry.id === item.id);
                check(!item.id || (existing && existing.updated === item.updated),
                    "This calculation changed or was deleted. Save as new to keep your version.");
                const updated = Math.max(Date.now(), (existing?.updated || 0) + 1);
                const record = {...item, projectId, id: item.id || id(), updated};
                if (existing) draft.calculations[draft.calculations.indexOf(existing)] = record;
                else draft.calculations.push(record);
                return record.id;
            });
            return data.calculations.find(entry => entry.id === savedId);
        },
        deleteCalculation(itemId) {
            commit(draft => { draft.calculations = draft.calculations.filter(c => c.id !== itemId); });
        },
        deleteProject(projectId) {
            commit(draft => {
                check(draft.projects.some(p => p.id === projectId));
                draft.projects = draft.projects.filter(p => p.id !== projectId);
                const released = draft.lists.filter(list => !list.projectId);
                draft.lists = draft.lists.map(list => {
                    if (list.projectId !== projectId) return list;
                    const moved = {...list, projectId: "", name: uniqueName(list.name, released)};
                    released.push(moved);
                    return moved;
                });
                const unfiled = draft.calculations.filter(c => !c.projectId);
                draft.calculations = draft.calculations.map(c => {
                    if (c.projectId !== projectId) return c;
                    const moved = {...c, projectId: "", name: uniqueName(c.name, unfiled),
                        updated: Math.max(Date.now(), c.updated + 1)};
                    unfiled.push(moved);
                    return moved;
                });
            });
        },
        copyProject(source, name, notes, template = false) {
            const incoming = typeof source === "string" ? scope(data, source) : source;
            check(incoming.projects.length === 1, "Select a project to copy.");
            const project = {...incoming.projects[0], name, notes, template};
            const validated = validate({...incoming, projects: [project]});
            return commit(draft => merge(draft, validated));
        },
        deleteTemplate(templateId) {
            commit(draft => {
                check(draft.projects.some(p => p.id === templateId && p.template));
                draft.projects = draft.projects.filter(p => p.id !== templateId);
                draft.calculations = draft.calculations.filter(c => c.projectId !== templateId);
                draft.lists = draft.lists.filter(list => list.projectId !== templateId);
            });
        },
        backup(projectId = null) {
            return JSON.stringify(scope(data, projectId));
        },
        importBackup(json) {
            const incoming = readBackup(json);
            return commit(draft => merge(draft, incoming));
        },
    };
}
