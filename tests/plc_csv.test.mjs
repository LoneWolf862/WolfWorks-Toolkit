import {test} from "node:test";
import assert from "node:assert/strict";
import {csvTemplate, exportCsv, importCsv} from "../wolfworks/static/js/plc_csv.mjs";
import {newProject} from "../wolfworks/static/js/plc_projects.mjs";

const parse = text => importCsv(text, "Line 1.csv", []);
const fields = "tag_name,io_type,address,description\n";

test("CSV template is importable and creates a separate, uniquely named copy", () => {
    const old = newProject("LINE 1");
    const project = importCsv(csvTemplate(), "Line 1.csv", [old]);
    assert.equal(project.name, "Line 1 (2)");
    assert.equal(old.points.length, 0);
    assert.equal(project.points.length, 2);
    assert.equal(project.points[1].engineering_unit, "%");
    assert.equal(project.points[1].signal_min, 4);
    assert.deepEqual(parse(exportCsv(project)).points, project.points);
});

test("CSV quoting, UTF-8, reversed ranges, formula guards and apostrophes survive a round trip", () => {
    const project = parse(csvTemplate());
    Object.assign(project.points[0], {tag_name: "=field", address: "@port", description: 'Pump "A", flow'});
    Object.assign(project.points[1], {description: "'=literal", engineering_min: 50, engineering_max: -10, engineering_unit: "°C"});
    const csv = exportCsv(project);
    assert.ok(csv.startsWith("\ufeff"));
    assert.ok(csv.includes("'=field") && csv.includes("'@port"));
    assert.ok(csv.includes('"Pump ""A"", flow"'));
    assert.ok(csv.includes(",-10,°C"));
    assert.deepEqual(parse(csv), project);
});

test("spreadsheet headers in arbitrary order, lowercase types and tab-separated lists", () => {
    const project = parse("Address\tType\tTag Name\r\nA1\tdo\tPump_1\r\n");
    assert.deepEqual(project.points, [{io_type: "DO", address: "A1", tag_name: "Pump_1", description: ""}]);
});

test("reject malformed or ambiguous imports without altering any current project", () => {
    const projects = [parse(csvTemplate())];
    const original = JSON.stringify(projects);
    const cases = [
        [fields, /at least one/i],
        ["type,tag\nDI,A", /address/],
        ["type,tag,name,address\nDI,A,A,1", /once/],
        ["type,tag,address,unmapped\nDI,A,1,X", /Unknown column/],
        [fields + "Pump,AI,1,x", /Row 2/],
        [fields + "Pump,DI,1,x\npump,DI,2,x", /Row 3/],
        [fields + "Pump,DI,1,x\nSwitch,DI,1,x", /Row 3/],
        [fields + "Pump,XY,1,x", /Row 2/],
        [fields + "Pump,DI,1", /Row 2/],
        ["Tag,Type,Address,signal_min\nPump,DI,1,4", /digital/],
        [fields + "a".repeat(2 * 1024 * 1024), /2 MiB/],
    ];
    for (const [text, message] of cases) assert.throws(() => importCsv(text, "copy.csv", projects), message);
    assert.equal(JSON.stringify(projects), original);
    assert.throws(() => exportCsv(newProject()), /Add a point/);
});
