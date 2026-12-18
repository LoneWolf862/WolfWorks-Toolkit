import {test} from "node:test";
import assert from "node:assert/strict";
import {
    STORAGE_KEY, importProject, newProject, normalizePoint, openProjects, savePoint, scalingFields,
} from "../wolfworks/static/js/plc_projects.mjs";

const digital = {tag_name: "Start_PB", io_type: "DI", address: "Local:1:I.Data.0", description: "Start"};
const analog = {
    tag_name: "Level", io_type: "AI", address: "Local:1:I.Ch0Data",
    signal_min: "4", signal_max: "20", signal_unit: "mA",
    engineering_min: "0", engineering_max: "100", engineering_unit: "%",
};

function storage() {
    const data = new Map();
    return {
        getItem: name => data.get(name) ?? null,
        setItem: (name, value) => data.set(name, value),
    };
}

for (const type of ["DI", "DO", "AI", "AO"]) {
    test("save and reload " + type, () => {
        const browser = storage();
        const store = openProjects(browser);
        const fields = {...(type.startsWith("A") ? analog : digital), io_type: type};
        store.save([savePoint(store.projects[0], fields)]);
        const [point] = openProjects(browser).projects[0].points;
        assert.equal(point.io_type, type);
        assert.equal(point.address, fields.address);
        if (type.startsWith("A")) {
            assert.equal(point.signal_min, 4);
            assert.equal(point.engineering_max, 100);
            assert.equal(point.signal_unit, "mA");
            assert.equal(point.engineering_unit, "%");
        } else {
            assert.equal(point.description, "Start");
            assert.ok(!("signal_min" in point));
        }
    });
}

test("two browser stores never share data and different projects reuse addresses", () => {
    const one = storage();
    const two = storage();
    openProjects(one).save(["Press", "Conveyor"].map(name => savePoint(newProject(name), digital)));
    assert.equal(openProjects(one).projects.length, 2);
    assert.deepEqual(openProjects(two).projects, [newProject()]);
    openProjects(two).save([savePoint(newProject("Press"), digital)]);
    assert.equal(openProjects(one).projects.length, 2);
});

test("reject duplicate addresses or tags on create and edit without changing originals", () => {
    const one = savePoint(newProject(), digital);
    const both = savePoint(one, analog);
    for (const [bad, message] of [
        [{...analog, tag_name: "  start_PB  "}, /already in use/],
        [{...analog, address: digital.address.toLowerCase()}, /already assigned/],
    ]) {
        assert.throws(() => savePoint(one, bad), message);
        assert.throws(() => savePoint(both, bad, 1), message);
    }
    assert.equal(one.points.length, 1);
    assert.equal(both.points[1].tag_name, "Level");
});

test("edits keep the same position and changing to digital clears all ranges", () => {
    const project = savePoint(newProject(), analog);
    const updated = savePoint(project, {...analog, engineering_max: 500}, 0);
    assert.equal(updated.points[0].engineering_max, 500);
    assert.equal(updated.points[0].signal_unit, "mA");
    const changed = savePoint(updated, {...analog, ...digital}, 0);
    assert.deepEqual(changed.points, [digital]);
    assert.equal(project.points[0].engineering_max, 100);
});

test("remove a point and reopen an empty project", () => {
    const browser = storage();
    const store = openProjects(browser);
    store.save([savePoint(newProject(), digital)]);
    store.save([{...store.projects[0], points: []}]);
    assert.deepEqual(openProjects(browser).projects, [newProject()]);
});

for (const invalid of [
    {signal_min: "20"}, {engineering_min: "100"}, {signal_unit: " "},
    {engineering_unit: ""}, {address: ""}, {tag_name: ""}, {tag_name: "x".repeat(81)},
    {signal_min: "Infinity"}, {signal_max: null}, {engineering_max: "NaN"},
    {io_type: "XX"}, {engineering_min: ""}, {signal_min: true},
]) {
    test("reject invalid point " + JSON.stringify(invalid), () => {
        assert.throws(() => normalizePoint({...analog, ...invalid}));
    });
}

test("JSON round trip preserves points and import makes a separate copy", () => {
    const project = savePoint(savePoint(newProject("Machine"), digital), analog);
    const copy = importProject(JSON.stringify(project), [project, newProject("Machine (2)")]);
    assert.deepEqual(copy, {...project, name: "Machine (3)"});
    assert.deepEqual(importProject(JSON.stringify(copy), []), copy);
});

for (const io_type of ["AI", "AO"]) {
    test(io_type + " scaling transfers ranges without project or tag identifiers", () => {
        const point = {...analog, io_type, engineering_unit: "°C / % & #", engineering_min: 90,
            engineering_max: -30, description: "Private description"};
        const project = savePoint(newProject("Machine"), point);
        const [saved] = importProject(JSON.stringify(project), []).points;
        const fragment = new URLSearchParams(scalingFields(saved));
        assert.deepEqual([...fragment.keys()], [
            "io_type", "signal_min", "signal_max", "signal_unit",
            "engineering_min", "engineering_max", "engineering_unit",
        ]);
        assert.ok(fragment.toString().startsWith("io_type="));
        const copy = scalingFields(Object.fromEntries(new URLSearchParams(fragment.toString())));
        assert.equal(copy.io_type, io_type);
        assert.equal(copy.signal_min, 4);
        assert.equal(copy.signal_max, 20);
        assert.equal(copy.signal_unit, "mA");
        assert.equal(copy.engineering_min, 90);
        assert.equal(copy.engineering_unit, point.engineering_unit);
        assert.equal(copy.engineering_max, -30);
        copy.engineering_max = 80;
        assert.equal(saved.engineering_max, -30);
    });
}

test("scaling rejects digital points and malformed or missing ranges", () => {
    for (const raw of [digital, {...analog, io_type: "DO"}, {...analog, signal_max: "4"},
        {...analog, engineering_unit: ""}, {...analog, engineering_min: "Infinity"}, {io_type: "AI"}]) {
        assert.throws(() => scalingFields(raw));
    }
});

test("broken files and conflicting names do not replace existing data", () => {
    const browser = storage();
    const store = openProjects(browser);
    store.save([newProject("Line")]);
    for (const json of ["{", "null", "[]", '{"version":2}', JSON.stringify({
        version: 1, name: "Line", points: [digital, digital],
    })]) assert.throws(() => importProject(json, store.projects));
    assert.throws(() => store.save([newProject("Line"), newProject("line")]));
    assert.deepEqual(openProjects(browser).projects, [newProject("Line")]);
});

test("do not overwrite damaged storage, a concurrent change or a full device", () => {
    const browser = storage();
    const first = openProjects(browser);
    const second = openProjects(browser);
    first.save([newProject("First")]);
    assert.throws(() => second.save([newProject("Second")]), /another tab/);
    browser.setItem = () => { throw new Error("Full"); };
    assert.throws(() => first.save([newProject("Next")]), /Could not save/);
    assert.deepEqual(first.projects, [newProject("First")]);
    const broken = storage();
    broken.setItem(STORAGE_KEY, "broken file");
    assert.throws(() => openProjects(broken));
    assert.equal(broken.getItem(STORAGE_KEY), "broken file");
});
