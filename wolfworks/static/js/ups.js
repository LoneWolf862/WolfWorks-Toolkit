const form = document.getElementById("ups-form");
const profile = document.getElementById("ups-profile");
const print = document.getElementById("print-ups");

function updateFields() {
    let example = true;
    for (const group of form.querySelectorAll("[data-profiles]")) {
        const enabled = group.dataset.profiles.split(" ").includes(profile.value);
        group.hidden = group.disabled = !enabled;
        for (const field of group.querySelectorAll("input, textarea")) field.required = enabled;
        if (enabled) example = false;
    }
    document.getElementById("ups-examples").hidden = !example;
}

function markChanged() {
    document.getElementById("ups-pending").hidden = false;
    const error = document.getElementById("ups-error");
    if (error) error.hidden = true;
    for (const panel of document.querySelectorAll("#ups-results, #ups-curve")) panel.inert = true;
    if (print) print.disabled = true;
}

form.addEventListener("input", markChanged);
profile.addEventListener("change", () => {
    updateFields();
    markChanged();
});
if (print) {
    print.hidden = false;
    print.addEventListener("click", () => window.print());
}
updateFields();
