import {inspectTable, convertTable, byteLength, formulaLike} from "./file_data.mjs";
import {importedCopy, MAX_FILE_BYTES, validateProject} from "./plc_projects.mjs";

const fields = ["tag_name", "io_type", "address", "description",
    "signal_min", "signal_max", "signal_unit", "engineering_min", "engineering_max", "engineering_unit"];
const headers = new Map(fields.map(field => [field.replaceAll("_", ""), field]));
for (const name of ["tag", "name"]) headers.set(name, "tag_name");
headers.set("type", "io_type");

export function csvTemplate() {
    return convertTable({rows: [fields,
        ["Start_PB", "DI", "Local:1:I.Data.0", "Start pushbutton", "", "", "", "", "", ""],
        ["Tank_Level", "AI", "Local:2:I.Ch0Data", "Tank level", "4", "20", "mA", "0", "100", "%"],
    ]}, "csv");
}

export function exportCsv(project) {
    const {points} = validateProject(project);
    if (!points.length) throw new Error("Add a point first or download the CSV template.");
    const rows = points.map(point => fields.map(field => {
        const value = String(point[field] ?? "");
        // Preserve literal leading apostrophes separately from spreadsheet guards.
        return value.startsWith("'") ? "'" + value : value;
    }));
    const csv = "\uFEFF" + convertTable({rows: [fields, ...rows]}, "csv");
    if (byteLength(csv) > MAX_FILE_BYTES) throw new Error("CSV exceeds 2 MiB. Export JSON instead.");
    return csv;
}

export function importCsv(text, filename, projects) {
    const {rows} = inspectTable(text, "auto", filename.toLowerCase().endsWith(".tsv") ? "tsv" : "csv");
    const keys = rows.shift().map(label => {
        const key = headers.get(label.trim().toLowerCase().replace(/[\s_/-]/g, ""));
        if (!key) throw new Error("Unknown column “" + label.slice(0, 48) + "”. Check the CSV template.");
        return key;
    });
    if (new Set(keys).size !== keys.length) throw new Error("Each column must appear only once.");
    for (const key of fields.slice(0, 3)) {
        if (!keys.includes(key)) throw new Error("Missing column " + key + ". Check the CSV template.");
    }
    const points = rows.map((row, i) => {
        if (row.length !== keys.length) throw new Error("Row " + (i + 2) + " must have " + keys.length + " columns.");
        const point = Object.fromEntries(row.map((raw, j) => {
            const value = raw.trim();
            const guarded = value.startsWith("'") && (value[1] === "'" || formulaLike(value.slice(1)));
            return [keys[j], guarded ? value.slice(1) : value];
        }));
        point.io_type = point.io_type.toUpperCase();
        if (["DI","DO"].includes(point.io_type) && fields.slice(4).some(k => point[k])) {
            throw new Error("Row " + (i + 2) + " is digital. Clear the analog ranges or change its type.");
        }
        return point;
    });
    if (!points.length) throw new Error("Add at least one I/O point below the header.");
    const name = filename.replace(/\.(csv|tsv)$/i, "").slice(0, 80).trim() || "Imported I/O";
    try {
        return importedCopy({version: 1, name, points}, projects);
    } catch (error) {
        throw new Error(error.message.replace(/^Point (\d+)/, (_, n) => "Row " + (Number(n) + 1)));
    }
}
