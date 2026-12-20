import {test} from "node:test";
import assert from "node:assert/strict";
import {openWorkspace, uniqueName, STORAGE_KEY, MAX_BYTES} from "../wolfworks/static/js/calculations.mjs";
import {STORAGE_KEY as PLC_KEY} from "../wolfworks/static/js/plc_projects.mjs";

function storage() {
    const entries = new Map();
    return {
        getItem: key => entries.get(key) ?? null,
        setItem: (key, value) => entries.set(key, value),
    };
}

const sample = {
    projectId: "", name: "Sensor", notes: "Bench check\nRev 2", tool: "electrical.ohms_law",
    inputs: [["voltage", "12 V"], ["current", ""], ["resistance", "1 kΩ"], ["power", ""]],
    results: [["Current", "12 mA"], ["Power", "144 mW"]],
};

test("save a named result and new project in a single write, leaving PLC data intact", () => {
    const browser = storage();
    browser.setItem(PLC_KEY, "legacy");
    const store = openWorkspace(browser);
    assert.equal(browser.getItem(STORAGE_KEY), null);
    const saved = store.saveCalculation(sample, " Test bench ");
    const restored = openWorkspace(browser);
    assert.equal(restored.projects[0].name, "Test bench");
    assert.equal(saved.projectId, restored.projects[0].id);
    assert.deepEqual(restored.calculations, [saved]);
    assert.deepEqual(saved.inputs, sample.inputs);
    assert.deepEqual(saved.results, sample.results);
    assert.equal(browser.getItem(PLC_KEY), "legacy");
});

test("local calculators save and reopen in their own browser profile only", () => {
    const a = storage(), b = storage();
    const store = openWorkspace(a);
    const tools = [
        ["electrical.unit_converter", {quantity: "Pressure", input_value: "100", from_unit: "psi", to_unit: "bar"}],
        ["plc.register_decoder", {width: "32", representation: "hex", byte_order: "CDAB", register_value: "00 00 41 48"}],
    ];
    for (const [tool, fields] of tools) {
        const entry = {...sample, tool, name: tool, inputs: Object.entries(fields)};
        const saved = store.saveCalculation(entry);
        assert.deepEqual(openWorkspace(a).calculations.find(c => c.id === saved.id).inputs, entry.inputs);
        assert.throws(() => store.saveCalculation({...saved, inputs: [...entry.inputs, ["export", "json"]]}), /Unexpected field/);
        assert.throws(() => store.saveCalculation({...saved, inputs: entry.inputs.slice(1)}), /Missing fields/);
    }
    assert.deepEqual(openWorkspace(b).calculations, []);
    assert.equal(b.getItem(STORAGE_KEY), null);
});

test("project and calculation edits keep identities and support moving and copying", () => {
    const store = openWorkspace(storage());
    const saved = store.saveCalculation(sample, "First");
    const id = store.saveProject({id: saved.projectId, name: "Next", notes: "Rev 2"});
    assert.equal(id, saved.projectId);
    assert.equal(store.projects[0].notes, "Rev 2");
    const moved = store.saveCalculation({...saved, name: "Moved", projectId: ""});
    assert.equal(moved.id, saved.id);
    assert.ok(moved.updated > saved.updated);
    const copy = store.saveCalculation({...moved, id: undefined, projectId: id});
    assert.notEqual(copy.id, moved.id);
    store.deleteProject(id);
    assert.equal(store.projects.length, 0);
    assert.deepEqual(store.calculations.map(c => [c.projectId, c.name]), [["", "Moved"], ["", "Moved (2)"]]);
    store.deleteCalculation(moved.id);
    assert.deepEqual(store.calculations.map(c => c.id), [copy.id]);
});

test("case-insensitive names are unique per group, long copies keep their suffix", () => {
    const store = openWorkspace(storage());
    const c = store.saveCalculation(sample, "Lab");
    assert.throws(() => store.saveProject({name: " LAB", notes: ""}), /already exists/);
    assert.throws(() => store.saveCalculation({...sample, name: "sensor", projectId: c.projectId}), /taken/);
    assert.throws(() => store.saveCalculation({...sample, name: "  "}), /one line/);
    store.saveCalculation(sample);
    const name = "A".repeat(80);
    assert.equal(uniqueName(name, [{name}]), "A".repeat(76) + " (2)");
});

test("backups are scoped, versioned and merge as copies without changing originals", () => {
    const store = openWorkspace(storage());
    const saved = store.saveCalculation(sample, "Lab");
    store.saveCalculation(sample);
    store.saveProject({name: "Unrelated", notes: "Keep private"});
    const backup = store.backup(saved.projectId);
    assert.equal(JSON.parse(backup).calculations.length, 1);
    assert.ok(!backup.includes("Keep private"));
    const importedId = store.importBackup(backup);
    assert.equal(store.projects.at(-1).name, "Lab (2)");
    assert.notEqual(importedId, saved.projectId);
    assert.equal(store.calculations.at(-1).projectId, importedId);
    assert.notEqual(store.calculations.at(-1).id, saved.id);
    assert.deepEqual(store.calculations[0], saved);
    store.importBackup(store.backup(""));
    assert.equal(store.calculations.at(-1).name, "Sensor (2)");
    const newStore = openWorkspace(storage());
    newStore.importBackup(store.backup());
    assert.equal(newStore.projects.length, 3);
    assert.equal(newStore.calculations.length, 4);
});

test("an invalid record cannot create an empty project or overwrite existing saves", () => {
    const browser = storage();
    const store = openWorkspace(browser);
    store.saveCalculation(sample);
    const original = store.backup();
    assert.throws(() => store.saveCalculation({...sample, results: []}, "Invalid"));
    for (const bad of ["{bad", "null", '{"version":1,"points":[]}', "x".repeat(MAX_BYTES + 1)]) {
        assert.throws(() => store.importBackup(bad));
    }
    for (const changes of [
        {tool: "file_formats.json_tools"}, {tool: "https://example.com"}, {tool: "__proto__"},
        {projectId: "missing"}, {updated: 0}, {notes: "x".repeat(2001)},
        {inputs: [["voltage", "12"]]}, {inputs: [...sample.inputs, ["export", "csv"]]},
        {inputs: [...sample.inputs, ["voltage", "24"]]}, {results: [[{}, "bad"]]},
    ]) {
        const data = JSON.parse(original);
        Object.assign(data.calculations[0], changes);
        assert.throws(() => store.importBackup(JSON.stringify(data)));
    }
    assert.equal(store.backup(), original);
    assert.equal(browser.getItem(STORAGE_KEY), original);
});

test("failed writes, unreadable storage and stale tabs do not lose data", () => {
    const browser = storage();
    const store = openWorkspace(browser);
    const stale = openWorkspace(browser);
    const saved = store.saveCalculation(sample);
    assert.throws(() => stale.saveCalculation(sample), /another tab/);
    store.saveCalculation({...saved, notes: "Newer"});
    assert.throws(() => openWorkspace(browser).saveCalculation(saved), /changed or was deleted/);
    const valid = browser.getItem(STORAGE_KEY);
    const full = openWorkspace({...browser, setItem() { throw new Error("quota"); }});
    assert.throws(() => full.saveCalculation(sample, "Failure"), /Could not save/);
    assert.equal(full.backup(), valid);
    browser.setItem(STORAGE_KEY, "unreadable");
    assert.throws(() => openWorkspace(browser));
    assert.equal(browser.getItem(STORAGE_KEY), "unreadable");
});

test("repeated rows keep their order and incomplete or excess columns are rejected", () => {
    const store = openWorkspace(storage());
    const row = i => [["vlan_id", String(i)], ["name", "Network " + i], ["devices", "15"]];
    const inputs = [["network", "10.0.0.0/16"], ["growth", "10"], ...row(10), ...row(20)];
    const plan = {...sample, tool: "networking.vlans", inputs};
    const saved = store.saveCalculation(plan);
    assert.deepEqual(saved.inputs, inputs);
    assert.throws(() => store.saveCalculation({...saved, inputs: inputs.slice(0, -1)}), /Incomplete/);
    const many = Array.from({length: 65}, (_, i) => row(i + 1)).flat();
    assert.throws(() => store.saveCalculation({...saved, inputs: [...inputs.slice(0, 2), ...many]}), /Unexpected/);
});

for (const [tool, fields] of [
    ["electrical.voltage_divider", {input_voltage: "12", resistor_1: "1k", resistor_2: "2k"}],
    ["electrical.resistance", {configuration: "parallel", resistors: "1k\n2k"}],
    ["electrical.adc_dac", {calculation_type: "dac", dac_digital_count: "2048", dac_min_voltage: "0", dac_max_voltage: "5", dac_bits: "12"}],
    ["electrical.analog_scaling", {direction: "signal_to_engineering", value_to_convert: "12", signal_min: "4", signal_max: "20", signal_unit: "mA", engineering_min: "0", engineering_max: "100", engineering_unit: "%"}],
    ["electrical.clock_timing", {mode: "cycles_time", direction: "time_to_cycles", time: "250", time_unit: "us", clock_frequency: "50", clock_frequency_unit: "MHz"}],
    ["networking.index", {network: "192.168.10.37/26"}],
    ["networking.subnets", {network: "192.168.10.0/24", target: "8"}],
    ["networking.hosts", {network: "", growth: "0", hosts: "14"}],
    ["servertools.index", {name: "Controller", quantity: "2", watts: "40", peak: "", hours: "12", voltage: "120", circuit_amps: "20", power_factor: "1", limit_percent: "80", headroom: "10", rate: "0.12"}],
    ["servertools.ups_runtime", {typical: "200", peak: "300", power_factor: "1", headroom: "20", profile: "curve", shutdown: "2", reduction: "0", rated_w: "900", rated_va: "1000", curve: "100, 30\n300, 9"}],
]) {
    test("backup round trip for " + tool, () => {
        const store = openWorkspace(storage());
        const inputs = Object.entries(fields);
        store.saveCalculation({...sample, tool, inputs});
        const imported = openWorkspace(storage());
        imported.importBackup(store.backup());
        assert.deepEqual(imported.calculations[0].inputs, inputs);
    });
}
