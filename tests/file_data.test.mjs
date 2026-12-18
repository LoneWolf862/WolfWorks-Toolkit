import {test} from "node:test";
import assert from "node:assert/strict";
import {
    MAX_INPUT_BYTES, byteLength, decodeFile, formatJson, inspectTable, convertTable, makeDownload,
} from "../wolfworks/static/js/file_data.mjs";

test("JSON changes whitespace only, preserving order, escapes and exact number tokens", () => {
    const input = ' { "2": -0, "1": 900719925474099312345, "e": 1.400e+009, "n": 1e400, "s": "\\u0078\\n", "a": [true, null, {}] } ';
    const expected = '{"2":-0,"1":900719925474099312345,"e":1.400e+009,"n":1e400,"s":"\\u0078\\n","a":[true,null,{}]}';
    for (const indent of ["", "  ", "    ", "\t"]) {
        const formatted = formatJson(input, indent);
        assert.equal(formatted.type, "Object");
        assert.equal(formatted.count, 6);
        assert.equal(formatted.duplicates, 0);
        if (indent) assert.ok(formatted.output.startsWith("{\n" + indent + '"2": -0,'));
        assert.equal(formatJson(formatted.output, "").output, expected);
    }
});

test("duplicate and escaped names are reported in their own object, never dropped", () => {
    const input = '{"a":1,"\\u0061":2,"child":{"a":3},"child":4}';
    const result = formatJson(input, "");
    assert.equal(result.duplicates, 2);
    assert.equal(result.count, 4);
    assert.equal(result.output, input);
});

test("JSON matches native formatting for nested data, unicode and escaped punctuation", () => {
    const data = [{i: 1, value: ',"\\ \n { \t🚀'}, [], [{}], null, true, "é", 23.01, false];
    for (const indent of ["", "  ", "    ", "\t"]) {
        const result = formatJson("\uFEFF" + JSON.stringify(data), indent);
        assert.equal(result.output, JSON.stringify(data, null, indent));
        assert.equal(result.count, data.length);
        assert.equal(result.type, "Array");
    }
});

test("primitive JSON roots are valid, including false, null and empty strings", () => {
    for (const [text, type] of [['""', "String"], ["false", "Boolean"], ["0", "Number"], ["null", "Null"]]) {
        assert.deepEqual(formatJson(" \r\n" + text), {type, count: 0, output: text, duplicates: 0});
    }
});

for (const invalid of [
    "", " ", "{", "[", "[,]", "{foo:1}", "1e", "3.", "01", "-.5", "[1 2]", '{"a":}',
    '{"a":1,}', "null true", "NaN", "+1", "// comment\n{}", '"bad\\x20"', '"bad\\u002"',
    '"newline\n"', '"unterminated', '"a" "b"', '{"a" 1}', "undefined", "\u00a0true",
]) {
    test("strict JSON rejects " + JSON.stringify(invalid), () => {
        assert.throws(() => JSON.parse(invalid));
        assert.throws(() => formatJson(invalid), /Line \d+, column \d+/);
    });
}

test("JSON problem points at the trailing comma with LF and CRLF", () => {
    for (const newline of ["\n", "\r\n", "\r"]) {
        const text = "{" + newline + '  "x":1,' + newline + "}";
        assert.throws(() => formatJson(text), error => {
            assert.match(error.message, /Line 2, column 8.*trailing comma/);
            return error.offset === text.indexOf(",");
        });
    }
});

test("file decoding is strict UTF-8 and honors byte limits", () => {
    const bytes = new TextEncoder().encode("\uFEFF° C");
    assert.equal(decodeFile(bytes), "° C");
    assert.equal(byteLength("é"), 2);
    assert.throws(() => decodeFile(new Uint8Array([0xff, 0x81])), /UTF-8/);
    assert.throws(() => inspectTable("tag\0value"), /null byte/);
    assert.throws(() => formatJson("é".repeat(MAX_INPUT_BYTES / 2 + 1)), /2 MiB/);
    assert.throws(() => inspectTable("x".repeat(MAX_INPUT_BYTES + 1)), /2 MiB/);
});

test("bound deep recursion and whitespace expansion", () => {
    assert.throws(() => formatJson("[".repeat(129) + "]".repeat(129)), /nesting/);
    const large = "[".repeat(120) + "0,".repeat(20000) + "0" + "]".repeat(120);
    assert.throws(() => formatJson(large, "    "), /8 MiB/);
    assert.equal(formatJson(large, "").output, large);
});

test("download payloads retain UTF-8, line endings and rows beyond the preview", async () => {
    const text = "id,label\n" + Array.from({length: 56}, (_, i) => i + ",°C").join("\n");
    for (const [target, mime] of [["csv", "text/csv"], ["tsv", "text/tab-separated-values"], ["json", "application/json"]]) {
        const result = convertTable(inspectTable(text), target);
        const {blob, name} = makeDownload(result, target, "Bench 1.csv");
        assert.ok(name.startsWith("Bench_1-") && name.endsWith("." + target));
        assert.equal(blob.type, mime + ";charset=utf-8");
        assert.equal(await blob.text(), result);
        assert.ok(result.includes("55") && result.includes("°C"));
    }
    assert.equal(makeDownload("{}", "json", "", true).name, "minified.json");
    assert.throws(() => makeDownload("x", "html", "test"), /Unsupported/);
});

test("CSV handles commas, escaped quotes, CRLF, empty fields, spaces and quoted newlines", () => {
    const result = inspectTable('\uFEFFname,reading,note\r\n"Part, 1",001,"Line 1\r\nLine ""2"""\r\n B ,,\r\n');
    assert.equal(result.format, "csv");
    assert.equal(result.columns, 3);
    assert.equal(result.uneven, 0);
    assert.equal(result.empty, 2);
    assert.deepEqual(result.rows, [
        ["name", "reading", "note"], ["Part, 1", "001", 'Line 1\r\nLine "2"'], [" B ", "", ""],
    ]);
});

test("separator detection ignores quoted punctuation and handles tabs, commas and semicolons", () => {
    assert.equal(inspectTable('a\tb\n"1,2,3"\tx').format, "tsv");
    assert.equal(inspectTable("part;value\n01;4,12\n02;7,54\n").format, "semicolon");
    assert.equal(inspectTable("a,b\n1,2\n", "auto", "tsv").format, "csv");
    assert.equal(inspectTable("column\nalone", "auto", "tsv").format, "tsv");
    assert.deepEqual(inspectTable("a,b\n1,2", "tsv").rows, [["a,b"], ["1,2"]]);
    assert.throws(() => inspectTable("a,b", "constructor"), /separator/);
});

test("empty records and final cells survive round trips with either line ending", () => {
    for (const eol of ["\n", "\r", "\r\n"]) {
        const raw = ["a,b,", "", ",,", '""'].join(eol);
        const table = inspectTable(raw);
        assert.deepEqual(table.rows, [["a", "b", ""], [""], ["", "", ""], [""]]);
        assert.equal(table.firstUneven, 2);
        assert.equal(table.uneven, 2);
        for (const target of ["csv", "tsv"]) {
            assert.deepEqual(inspectTable(convertTable(table, target), target).rows, table.rows);
        }
    }
});

test("CSV to TSV and back retains quoted tabs and multiline fields", () => {
    const table = inspectTable('a,b,c\r\n001,"a\tb","line\nbreak"\r\n002,"a,b","a""b"');
    const tsv = convertTable(table, "tsv");
    assert.ok(tsv.startsWith('a\tb\tc\r\n001\t"a\tb"\t"line\nbreak"'));
    const after = inspectTable(tsv);
    assert.equal(after.format, "tsv");
    assert.deepEqual(after.rows, table.rows);
    assert.deepEqual(inspectTable(convertTable(after, "csv")).rows, table.rows);
});

test("table JSON uses strings, including IDs and dangerous-looking property names", () => {
    const table = inspectTable("id,__proto__,active\n001,ok,false\n010,x,");
    const data = JSON.parse(convertTable(table, "json"));
    assert.equal(data[0].id, "001");
    assert.equal(data[0].active, "false");
    assert.equal(data[0].__proto__, "ok");
    assert.equal(data[1].active, "");
    assert.deepEqual(JSON.parse(convertTable(table, "json", {header: false})), table.rows);
});

test("uneven, repeated and blank headers cannot silently lose data in JSON", () => {
    for (const text of ["a,a\nx,y", "a, \nx,y", "a,b\nx", "a\nx,y"]) {
        const table = inspectTable(text);
        assert.throws(() => convertTable(table, "json"), /headers|header/);
        assert.deepEqual(JSON.parse(convertTable(table, "json", {header: false})), table.rows);
        assert.deepEqual(inspectTable(convertTable(table, "csv"), "csv").rows, table.rows);
    }
});

test("spreadsheet formula guard is explicit and does not modify numeric measurements or source", () => {
    const data = "id,notes,v\n01,=1+2,-1.75\n02, +test,+4.0\n03,-x,-1e-3\n04,@SUM,0";
    const table = inspectTable(data);
    assert.equal(table.formulas, 4);
    const guarded = convertTable(table, "tsv");
    assert.match(guarded, /01\t'=1\+2\t-1.75/);
    assert.match(guarded, /02\t' \+test\t\+4.0/);
    assert.match(guarded, /03\t'-x\t-1e-3/);
    assert.match(guarded, /04\t'@SUM\t0/);
    assert.equal(convertTable(table, "csv", {protect: false}), data.replaceAll("\n", "\r\n"));
    assert.equal(JSON.parse(convertTable(table, "json"))[0].notes, "=1+2");
});

test("strict quoting reports the physical line, including after multi-line fields", () => {
    assert.throws(() => inspectTable('a,b\n"one\ntwo",bad"cell'), /Line 3, column 9/);
    assert.throws(() => inspectTable('a,b\n1,"bad'), /Line 2, column 3.*Unclosed/);
    assert.throws(() => inspectTable('a,b\n"field"x,ok'), /Line 2, column 8/);
    assert.throws(() => inspectTable(""), /at least one/);
});

test("preview and JSON expansion budgets are enforced before returning partial data", () => {
    assert.throws(() => inspectTable(",".repeat(256)), /256 columns/);
    assert.throws(() => inspectTable("x\n".repeat(50001)), /50,000/);
    assert.throws(() => inspectTable("a,b,c,d,e,f\n".repeat(42000)), /250,000/);
    const table = inspectTable("x".repeat(10000) + "\n1".repeat(1000));
    assert.throws(() => convertTable(table, "json"), /8 MiB/);
});
