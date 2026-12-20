// Pure text transformations. No DOM, network, storage or third-party dependencies.
export const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const encoder = new TextEncoder();
export const byteLength = text => encoder.encode(text).length;

function sourceText(text) {
    if (text.length > MAX_INPUT_BYTES || byteLength(text) > MAX_INPUT_BYTES) {
        throw new Error("Use a smaller input. The limit is 2 MiB of UTF-8 text.");
    }
    if (text.includes("\0")) throw new Error("Found a null byte. Choose a UTF-8 text file.");
    return text.replace(/^\uFEFF/, "");
}

export function decodeFile(bytes) {
    if (bytes.byteLength > MAX_INPUT_BYTES) throw new Error("Choose a file of 2 MiB or less.");
    let text;
    try {
        text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    } catch {
        throw new Error("Could not decode this file. Save it as UTF-8 and try again.");
    }
    return sourceText(text);
}

export function makeDownload(text, format, filename, compact = false) {
    const types = {json: "application/json", csv: "text/csv", tsv: "text/tab-separated-values"};
    if (!Object.hasOwn(types, format)) throw new Error("Unsupported file type.");
    const blob = new Blob([text], {type: types[format] + ";charset=utf-8"});
    const base = filename.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_").slice(0, 100);
    const suffix = format !== "json" ? "converted" : compact ? "minified" : "formatted";
    return {blob, name: (base ? base + "-" : "") + suffix + "." + format};
}

function checkSize(size) {
    if (size > MAX_OUTPUT_BYTES) {
        throw new Error("Output exceeds 8 MiB. Reduce the input or choose a more compact format.");
    }
}

function checkedOutput(text) {
    checkSize(text.length);
    checkSize(byteLength(text));
    return text;
}

function problem(text, offset, reason) {
    let line = 1;
    let start = 0;
    for (let i = 0; i < offset; i++) {
        if (text[i] === "\r" || text[i] === "\n") {
            if (text[i] === "\r" && text[i + 1] === "\n") i++;
            line++;
            start = i + 1;
        }
    }
    const error = new Error("Line " + line + ", column " + (offset - start + 1) + ". " + reason);
    error.offset = offset;
    return error;
}

// Work on the original JSON tokens. A parse/stringify round trip can round IDs,
// reorder numeric keys, discard duplicate names and change number spellings.
export function formatJson(input, indent = "  ") {
    const text = sourceText(input);
    if (!["", "  ", "    ", "\t"].includes(indent)) throw new Error("Invalid indentation.");
    let i = 0;
    let output = "";
    let duplicates = 0;
    let count = 0;
    const whitespace = /[ \t\r\n]*/y;
    const literal = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?/y;
    const special = /["\\\x00-\x1f]/g;
    const escape = /\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/y;

    function skip() {
        whitespace.lastIndex = i;
        whitespace.test(text);
        i = whitespace.lastIndex;
    }

    function newline(depth) {
        if (indent) output += "\n" + indent.repeat(depth);
        checkSize(output.length);
    }

    function stringToken() {
        const start = i++;
        while (i < text.length) {
            special.lastIndex = i;
            const match = special.exec(text);
            if (!match) break;
            i = match.index;
            if (text[i] === '"') return text.slice(start, ++i);
            if (text[i] !== "\\") throw problem(text, i, "Escape control characters inside strings.");
            escape.lastIndex = i;
            if (!escape.test(text)) throw problem(text, i, "Invalid escape sequence.");
            i = escape.lastIndex;
        }
        throw problem(text, start, "Unclosed string. Add a closing double quote.");
    }

    function value(depth) {
        skip();
        const char = text[i];
        if (char === '"') {
            output += stringToken();
            return "String";
        }
        if (char !== "{" && char !== "[") {
            literal.lastIndex = i;
            const token = literal.exec(text);
            if (!token) throw problem(text, i, "Expected a JSON value.");
            output += token[0];
            i = literal.lastIndex;
            if (char === "n") return "Null";
            return char === "t" || char === "f" ? "Boolean" : "Number";
        }
        if (depth >= 128) throw new Error("Use at most 128 levels of nesting.");
        const object = char === "{";
        const close = object ? "}" : "]";
        const keys = object ? new Set() : null;
        output += char;
        i++;
        skip();
        if (text[i] !== close) {
            while (true) {
                newline(depth + 1);
                if (object) {
                    if (text[i] !== '"') throw problem(text, i, "Expected a double-quoted property name.");
                    const key = stringToken();
                    const decoded = JSON.parse(key);
                    if (keys.has(decoded)) duplicates++;
                    keys.add(decoded);
                    skip();
                    if (text[i] !== ":") throw problem(text, i, "Expected a colon after the property name.");
                    i++;
                    output += key + (indent ? ": " : ":");
                }
                value(depth + 1);
                if (!depth) count++;
                skip();
                if (text[i] === close) break;
                if (text[i] !== ",") throw problem(text, i, "Expected a comma or " + close + ".");
                const comma = i++;
                output += ",";
                skip();
                if (text[i] === close) throw problem(text, comma, "Remove the trailing comma.");
            }
            newline(depth);
        }
        output += close;
        i++;
        return object ? "Object" : "Array";
    }

    const type = value(0);
    skip();
    if (i !== text.length) throw problem(text, i, "Unexpected text after the JSON value.");
    return {output: checkedOutput(output), type, count, duplicates};
}

export const SEPARATORS = {csv: ",", tsv: "\t", semicolon: ";"};

// Score candidate separators by consistency across the first few logical rows.
// Ignore punctuation inside quoted cells, including quoted line breaks.
function detect(text, hint) {
    const candidates = Object.keys(SEPARATORS);
    const sample = [];
    let counts = {csv: 0, tsv: 0, semicolon: 0};
    let quoted = false;
    for (let i = 0; i < text.length && sample.length < 12; i++) {
        const char = text[i];
        if (char === '"') {
            if (quoted && text[i + 1] === '"') i++;
            else quoted = !quoted;
        } else if (!quoted) {
            if (char === "\n" || char === "\r") {
                if (char === "\r" && text[i + 1] === "\n") i++;
                sample.push(counts);
                counts = {csv: 0, tsv: 0, semicolon: 0};
            } else if (char === ",") counts.csv++;
            else if (char === "\t") counts.tsv++;
            else if (char === ";") counts.semicolon++;
        }
    }
    if (sample.length < 12) sample.push(counts);
    function score(key) {
        const frequencies = new Map();
        for (const row of sample) {
            if (row[key]) frequencies.set(row[key], (frequencies.get(row[key]) || 0) + 1);
        }
        return Math.max(0, ...frequencies.values()) * 1000 +
            (key === hint ? 500 : 0) + Math.min(sample[0][key], 499);
    }
    return candidates.sort((a, b) => score(b) - score(a))[0];
}

export function formulaLike(cell) {
    // Keep ordinary signed readings intact.
    return (/^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(cell) &&
        !/^[+-](?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cell));
}

export function inspectTable(input, format = "auto", hint = "") {
    const text = sourceText(input);
    if (!text) throw new Error("Enter at least one row.");
    if (format === "auto") format = detect(text, hint);
    if (!Object.hasOwn(SEPARATORS, format)) throw new Error("Choose a supported separator.");
    const separator = SEPARATORS[format];
    const rows = [];
    let columns = 0;
    let cells = 0;
    let empty = 0;
    let formulas = 0;
    let uneven = 0;
    let firstUneven = 0;
    let i = 0;

    while (i < text.length) {
        const row = [];
        while (true) {
            let cell;
            if (text[i] === '"') {
                const opening = i++;
                const start = i;
                while (true) {
                    i = text.indexOf('"', i);
                    if (i < 0) throw problem(text, opening, "Unclosed quoted field.");
                    if (text[i + 1] !== '"') break;
                    i += 2;
                }
                cell = text.slice(start, i++).replaceAll('""', '"');
                if (i < text.length && ![separator, "\r", "\n"].includes(text[i])) {
                    throw problem(text, i, "Expected a separator or line break after the closing quote.");
                }
            } else {
                const start = i;
                while (i < text.length && text[i] !== separator && text[i] !== "\n" && text[i] !== "\r") {
                    if (text[i] === '"') throw problem(text, i, "Quote the whole field and double any interior quotes.");
                    i++;
                }
                cell = text.slice(start, i);
            }
            row.push(cell);
            if (!cell) empty++;
            if (formulaLike(cell)) formulas++;
            if (++cells > 250000) throw new Error("Limit the input to 250,000 cells.");
            if (row.length > 256) throw new Error("More than 256 columns. Check the separator or split the table.");
            if (text[i] !== separator) break;
            i++;
        }
        if (text[i] === "\r") i++;
        if (text[i] === "\n") i++;
        rows.push(row);
        if (rows.length > 50000) throw new Error("Limit the input to 50,000 rows.");
        if (row.length !== rows[0].length) {
            uneven++;
            if (!firstUneven) firstUneven = rows.length;
        }
        columns = Math.max(columns, row.length);
    }
    return {format, rows, columns, empty, formulas, uneven, firstUneven};
}

function tableJson(table, header) {
    const {rows, uneven} = table;
    if (header) {
        if (uneven) throw new Error("Match every row to the header, or turn off headers for JSON arrays.");
        if (rows[0].some(key => !key.trim()) || new Set(rows[0]).size !== rows[0].length) {
            throw new Error("JSON objects need unique, nonblank headers. Rename them or turn off headers for arrays.");
        }
    }
    // Build one row at a time. Repeating a long header can amplify small inputs.
    let output = "[";
    const start = header ? 1 : 0;
    for (let i = start; i < rows.length; i++) {
        const record = header ? Object.fromEntries(rows[0].map((key, j) => [key, rows[i][j]])) : rows[i];
        output += (i === start ? "\n  " : ",\n  ") + JSON.stringify(record);
        checkSize(output.length);
    }
    return checkedOutput(output + (start === rows.length ? "]" : "\n]"));
}

export function convertTable(table, target, {header = true, protect = true} = {}) {
    if (target === "json") return tableJson(table, header);
    if (target !== "csv" && target !== "tsv") throw new Error("Choose CSV, TSV or JSON.");
    const separator = SEPARATORS[target];
    return checkedOutput(table.rows.map(row => row.map(cell => {
        if (protect && formulaLike(cell)) cell = "'" + cell;
        if (cell.includes(separator) || /["\r\n]/.test(cell) || (row.length === 1 && !cell)) {
            return '"' + cell.replaceAll('"', '""') + '"';
        }
        return cell;
    }).join(separator)).join("\r\n"));
}
