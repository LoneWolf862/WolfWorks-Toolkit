const byId = id => document.getElementById(id);
const form = byId("rack-form");
const rows = byId("devices");
const limit = Number(rows.dataset.limit);
const add = byId("add-device");
const picker = byId("open-plan-file");
const message = byId("rack-message");
const settings = [...form.querySelectorAll(".rack-settings input")];
let revision = 0;

function newRow() {
    return byId("device-template").content.firstElementChild.cloneNode(true);
}

function refresh() {
    [...rows.children].forEach((row, i) => {
        const remove = row.querySelector("button");
        remove.hidden = false;
        remove.setAttribute("aria-label", "Remove row " + (i + 1));
        for (const field of row.querySelectorAll("input")) {
            const label = field.parentElement.querySelector("span").textContent;
            field.setAttribute("aria-label", label + ", row " + (i + 1));
            if (field.name === "name") field.placeholder = "Device " + (i + 1);
        }
    });
    add.disabled = rows.children.length >= limit;
}

function changed() {
    revision++;
    message.hidden = true;
    byId("print-plan").disabled = true;
    document.querySelector(".save-plan").disabled = true;
    if (byId("rack-stale")) {
        byId("rack-stale").hidden = false;
        byId("rack-summary").inert = byId("rack-breakdown").inert = true;
        document.querySelector(".ups-transfer button").disabled = true;
    } else if (byId("rack-error")) {
        byId("rack-error").hidden = true;
        byId("rack-retry").hidden = false;
    }
}

form.addEventListener("input", changed);
add.addEventListener("click", () => {
    if (rows.children.length >= limit) return;
    const row = newRow();
    rows.append(row);
    refresh();
    row.querySelector("input").focus();
    form.dispatchEvent(new Event("input"));
});
rows.addEventListener("click", event => {
    const button = event.target.closest(".remove-device");
    if (!button) return;
    const row = button.closest(".device-row");
    const sibling = row.nextElementSibling || row.previousElementSibling;
    if (sibling) row.remove();
    else row.replaceWith(newRow());
    refresh();
    (sibling || rows.firstElementChild).querySelector("input").focus();
    form.dispatchEvent(new Event("input"));
});

// Validate a detached copy of the controls first. Failed imports leave the draft intact.
function fillFields(fields, data) {
    for (const input of fields) {
        const value = data?.[input.name];
        const numeric = input.type === "number";
        if (typeof value !== "string" ||
            (numeric && value && !/^(?:[0-9]{1,12}(?:\.[0-9]{0,6})?|\.[0-9]{1,6})$/.test(value)) ||
            (input.name === "quantity" && !/^[0-9]{1,5}$/.test(value)) ||
            (!numeric && (value.length > input.maxLength || /[^\p{L}\p{M}\p{N}\p{P}\p{S} ]/u.test(value)))) {
            throw new Error("Check the saved equipment names and numbers.");
        }
        // Number inputs sanitize a trailing decimal point to an empty value.
        input.value = numeric ? value.replace(/\.$/, "") : value;
        if (!input.checkValidity()) throw new Error("A saved value is missing or outside its allowed range.");
    }
}

function restore(plan) {
    if (plan?.type !== "wolfworks.rack" || plan.version !== 1 || !Array.isArray(plan.equipment) ||
        !plan.equipment.length || plan.equipment.length > limit) {
        throw new Error("Choose a WolfWorks rack plan saved by this tool (version 1).");
    }
    const values = settings.map(field => field.cloneNode());
    fillFields(values, plan.settings);
    const restoredRows = plan.equipment.map((item, i) => {
        const row = newRow();
        fillFields(row.querySelectorAll("input"), item);
        if (item.peak !== "" && Number(item.peak) < Number(item.watts)) {
            throw new Error("Peak watts are less than typical watts in row " + (i + 1) + ".");
        }
        return row;
    });
    settings.forEach((field, index) => { field.value = values[index].value; });
    rows.replaceChildren(...restoredRows);
    refresh();
    changed();
}

byId("open-plan").addEventListener("click", () => picker.click());
picker.addEventListener("change", async () => {
    const file = picker.files[0];
    if (!file) return;
    // The user gets a chance to review imported plan data before submitting it.
    form.dispatchEvent(new Event("pause-updates"));
    picker.value = "";
    const request = ++revision;
    try {
        if (file.size > 128 * 1024) throw new Error("Choose a plan under 128 KiB.");
        const bytes = await file.arrayBuffer();
        if (request !== revision) return;
        const text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
        restore(JSON.parse(text));
        message.textContent = "Opened " + file.name + ". Review the values and select Calculate plan.";
        message.className = "rack-notice";
    } catch (error) {
        if (request !== revision) return;
        message.textContent = error instanceof SyntaxError || error instanceof TypeError
            ? "Choose a valid UTF-8 JSON plan. Your equipment list is unchanged."
            : error.message + " Your equipment list is unchanged.";
        message.className = "error";
    }
    message.hidden = false;
});

byId("print-plan").addEventListener("click", () => window.print());
byId("open-plan").hidden = byId("print-plan").hidden = add.hidden = false;
refresh();
