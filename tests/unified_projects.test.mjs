import test from "node:test";
import assert from "node:assert/strict";
import {openWorkspace, inspectBackup, STORAGE_KEY} from "../wolfworks/static/js/calculations.mjs";
import {STORAGE_KEY as PLC_KEY, validateProject} from "../wolfworks/static/js/plc_projects.mjs";
import {builtins} from "../wolfworks/static/js/project_templates.mjs";
import {calibrationRows} from "../wolfworks/static/js/reports.mjs";

function browser() {
    const values = new Map();
    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
    };
}

const starter = builtins()[0];
const legacy = validateProject(starter.lists[0]);
const earlier = JSON.stringify({type: "wolfworks.calculations", version: 1,
    projects: [{...starter.projects[0], name: legacy.name}], calculations: starter.calculations});
const oldPLC = JSON.stringify([legacy]);

test("reading both v1 stores never writes, ties names together or changes list IDs", () => {
    const storage = browser();
    storage.setItem(STORAGE_KEY, earlier);
    storage.setItem(PLC_KEY, oldPLC);
    const ws = openWorkspace(storage);
    assert.equal(ws.migrating, true);
    assert.equal(ws.lists[0].projectId, "");
    assert.equal(ws.lists[0].id, openWorkspace(storage).lists[0].id);
    assert.equal(ws.calculations.length, 3);
    assert.equal(storage.getItem(STORAGE_KEY), earlier);
    assert.equal(storage.getItem(PLC_KEY), oldPLC);
    const backup = ws.backup();
    assert.equal(inspectBackup(backup).points, 4);
    assert.equal(storage.getItem(STORAGE_KEY), earlier);

    ws.saveList({...ws.lists[0], projectId: ws.projects[0].id});
    assert.equal(ws.migrating, false);
    assert.equal(storage.getItem(PLC_KEY), null);
    const saved = openWorkspace(storage);
    assert.equal(saved.lists[0].projectId, ws.projects[0].id);
    assert.deepEqual(saved.lists[0].points, legacy.points);
    assert.deepEqual(saved.calculations, ws.calculations);
});

test("a failed migration leaves both stores intact and refuses a stale edit", () => {
    const storage = browser();
    storage.setItem(STORAGE_KEY, earlier);
    storage.setItem(PLC_KEY, oldPLC);
    const ws = openWorkspace(storage);
    const setItem = storage.setItem;
    storage.setItem = () => { throw new Error("quota"); };
    assert.throws(() => ws.saveList({...ws.lists[0], name: "Rename"}), /Could not save/);
    assert.equal(storage.getItem(PLC_KEY), oldPLC);
    assert.equal(storage.getItem(STORAGE_KEY), earlier);
    assert.equal(ws.lists[0].name, legacy.name);
    storage.setItem = () => {};
    assert.throws(() => ws.saveList({...ws.lists[0], name: "Retry"}), /Could not save/);
    assert.equal(storage.getItem(PLC_KEY), oldPLC);
    assert.equal(ws.migrating, true);
    setItem(PLC_KEY, "[]");
    assert.throws(() => ws.deleteList(ws.lists[0].id), /another tab/);
    assert.equal(storage.getItem(STORAGE_KEY), earlier);
});

test("unreadable or later standalone PLC data remains available separately", () => {
    const storage = browser();
    storage.setItem(PLC_KEY, "invalid");
    const ws = openWorkspace(storage);
    assert.ok(ws.legacyWarning);
    ws.saveProject({name: "Lab", notes: ""});
    assert.equal(storage.getItem(PLC_KEY), "invalid");
    storage.setItem(PLC_KEY, oldPLC);
    const current = openWorkspace(storage);
    assert.ok(current.legacyWarning);
    assert.equal(current.lists.length, 0);
    current.importBackup(oldPLC);
    assert.equal(current.lists.length, 1);
    assert.equal(storage.getItem(PLC_KEY), oldPLC);
});

test("earlier calculations, PLC JSON and legacy list downloads can each be imported as copies", () => {
    const ws = openWorkspace(browser());
    for (const json of [earlier, JSON.stringify(legacy), oldPLC]) {
        const before = ws.backup();
        const info = inspectBackup(json);
        assert.equal(info.points, json === earlier ? 0 : 4);
        assert.equal(ws.backup(), before);
        ws.importBackup(json);
    }
    assert.equal(ws.calculations.length, 3);
    assert.deepEqual(ws.lists.map(list => list.name), [legacy.name, legacy.name + " (2)"]);
    assert.ok(ws.lists.every(list => list.projectId === ""));
});

test("the three examples create independent regular projects and can be exported individually", () => {
    const ws = openWorkspace(browser());
    const tools = new Set();
    for (const example of builtins()) {
        const info = example.projects[0];
        const projectId = ws.copyProject(example, info.name, info.notes);
        const scoped = JSON.parse(ws.backup(projectId));
        assert.equal(scoped.projects.length, 1);
        assert.equal(scoped.projects[0].name, info.name);
        assert.equal(scoped.lists.length, example.lists.length);
        assert.equal(scoped.calculations.length, example.calculations.length);
        for (const item of [...scoped.lists, ...scoped.calculations]) {
            assert.equal(item.projectId, projectId);
            assert.ok(item.id !== example.lists[0]?.id);
            if (item.tool) tools.add(item.tool);
        }
    }
    assert.equal(ws.projects.length, 3);
    assert.ok(tools.has("electrical.analog_scaling") && tools.has("networking.index") && tools.has("servertools.index"));
});

test("templates are snapshots, hidden from active lists and preserved in a full restore", () => {
    const ws = openWorkspace(browser());
    const current = ws.copyProject(starter, "First", "");
    ws.copyProject(current, "Snapshot", "Keep", true);
    assert.equal(ws.lists.length, 1);
    assert.equal(ws.calculations.length, 3);
    ws.saveList({...ws.lists[0], points: []});
    ws.deleteCalculation(ws.calculations[0].id);
    assert.equal(inspectBackup(ws.backup(current)).templates, 0);
    const restored = openWorkspace(browser());
    const backup = ws.backup();
    assert.deepEqual(inspectBackup(backup), {projects: 1, templates: 1, calculations: 5,
        lists: 2, points: 4, names: ["First", "Snapshot"]});
    restored.importBackup(backup);
    const template = restored.templates[0];
    const clone = restored.copyProject(template.id, "Second", "New notes");
    assert.equal(restored.lists.find(item => item.projectId === clone).points.length, 4);
    assert.equal(restored.calculations.filter(item => item.projectId === clone).length, 3);
    restored.deleteTemplate(template.id);
    assert.equal(restored.templates.length, 0);
    assert.equal(restored.calculations.length, 5);
    assert.equal(restored.lists.length, 2);
    assert.notEqual(restored.lists[0].id, restored.lists[1].id);
});

test("removing a project releases both kinds of items and resolves unfiled collisions", () => {
    const ws = openWorkspace(browser());
    const first = ws.copyProject(starter, "A", "");
    const second = ws.copyProject(starter, "B", "");
    ws.deleteProject(first);
    ws.deleteProject(second);
    assert.equal(ws.projects.length, 0);
    assert.equal(ws.lists.length, 2);
    assert.equal(ws.lists[1].name, legacy.name + " (2)");
    assert.equal(ws.calculations.length, 6);
    assert.ok([...ws.calculations, ...ws.lists].every(item => item.projectId === ""));
});

test("invalid list entries, links, versions and duplicate IDs never partially import", () => {
    const storage = browser();
    const ws = openWorkspace(storage);
    ws.saveList(legacy, "Station");
    const before = storage.getItem(STORAGE_KEY);
    for (const mutate of [
        x => x.lists[0].points.push(x.lists[0].points[0]),
        x => x.lists[0].projectId = "f".repeat(32),
        x => x.lists[0].id = x.calculations[0].id,
        x => x.lists[0].points[0].engineering_min = "invalid",
        x => x.version = 999,
    ]) {
        const incoming = structuredClone(starter);
        mutate(incoming);
        const json = JSON.stringify(incoming);
        assert.throws(() => inspectBackup(json));
        assert.throws(() => ws.importBackup(json));
        assert.equal(storage.getItem(STORAGE_KEY), before);
        assert.equal(ws.projects.length, 1);
    }
});

test("calibration references interpolate reversed ranges and leave field readings blank", () => {
    assert.deepEqual(calibrationRows(legacy.points[1]), [
        ["0%", "-1.5 V", "45 °", ""], ["25%", "-0.75 V", "22.5 °", ""],
        ["50%", "0 V", "0 °", ""], ["75%", "0.75 V", "-22.5 °", ""], ["100%", "1.5 V", "-45 °", ""],
    ]);
});
