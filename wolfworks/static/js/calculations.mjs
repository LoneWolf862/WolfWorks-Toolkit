// Browser-only calculation projects. Keep the independent PLC project format intact.
export const STORAGE_KEY = "wolfworks.calculations.v1";
export const MAX_BYTES = 4 * 1024 * 1024;
const empty = () => ({type: "wolfworks.calculations", version: 1, projects: [], calculations: []});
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

function check(valid, message = "Choose a valid WolfWorks calculations backup (version 1).") {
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
    check(raw?.type === "wolfworks.calculations" && raw.version === 1 &&
        Array.isArray(raw.projects) && Array.isArray(raw.calculations));
    const data = empty();
    const projectIds = new Set([""]);
    const ids = new Set();
    const projectNames = new Set();
    const names = new Set();
    for (const entry of raw.projects) {
        const project = named(entry);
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
    return data;
}

function parse(json) {
    check(new Blob([json]).size <= MAX_BYTES, "The backup exceeds 4 MiB.");
    try {
        return validate(JSON.parse(json));
    } catch (error) {
        if (error instanceof SyntaxError) throw new Error("Choose a valid JSON file.");
        throw error;
    }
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
    return incoming.projects.length === 1 && incoming.calculations.every(item => item.projectId)
        ? mapped.get(incoming.projects[0].id) : null;
}

export function openWorkspace(storage) {
    let snapshot = storage.getItem(STORAGE_KEY);
    let data = snapshot === null ? empty() : parse(snapshot);

    // Use a single write for every action, including creating a project during
    // a save. Failed validation, stale tabs and quota errors leave both copies intact.
    function commit(change) {
        const draft = {...data, projects: [...data.projects], calculations: [...data.calculations]};
        const result = change(draft);
        const next = validate(draft);
        const json = JSON.stringify(next);
        check(new Blob([json]).size <= MAX_BYTES, "Projects exceed 4 MiB. Export a backup and free some space.");
        check(storage.getItem(STORAGE_KEY) === snapshot, "Projects changed in another tab. Reload before saving.");
        try {
            storage.setItem(STORAGE_KEY, json);
        } catch {
            throw new Error("Could not save. Check site storage and available space, then try again.");
        }
        snapshot = json;
        data = next;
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
        get projects() { return data.projects; },
        get calculations() { return data.calculations; },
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
        backup(projectId = null) {
            if (projectId === null) return JSON.stringify(data);
            return JSON.stringify({...data, projects: data.projects.filter(p => p.id === projectId),
                calculations: data.calculations.filter(c => c.projectId === projectId)});
        },
        importBackup(json) {
            const incoming = parse(json);
            check(incoming.projects.length || incoming.calculations.length, "This backup is empty.");
            return commit(draft => merge(draft, incoming));
        },
    };
}
