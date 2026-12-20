// Planners stay manual until the user opts in on this page. Reuse the
// ordinary POST so live and submitted calculations have identical validation.
const toggle = document.getElementById("auto-update");
const form = toggle.form;
const status = document.getElementById("auto-status");
const output = document.querySelector("#network-output, #rack-results, #ups-output");
const secondary = form.id === "rack-form" ? "#rack-breakdown" : form.id === "ups-form" ? "#ups-curve" : null;
let enabled = false;
let timer;
let pending;

function cancel() {
    clearTimeout(timer);
    pending?.abort();
    output.removeAttribute("aria-busy");
    status.textContent = "";
}

function display(doc) {
    const next = doc.getElementById(output.id);
    if (!next) throw new Error("No results");
    if (output.querySelector("details.formula[open]")) next.querySelector("details.formula")?.setAttribute("open", "");
    output.replaceChildren(...next.childNodes);
    if (secondary) {
        document.querySelector(secondary)?.remove();
        const details = doc.querySelector(secondary);
        if (details) output.parentElement.after(details);
    }
    const error = output.querySelector("[role=alert]");
    for (const button of document.querySelectorAll(".save-plan, #print-plan, #print-ups")) {
        button.disabled = Boolean(error);
    }
    addCopyButtons(output);
    status.textContent = error ? error.textContent.trim() : "Results updated.";
}

async function calculate() {
    const controller = new AbortController();
    pending = controller;
    try {
        const response = await fetch(form.action, {
            method: "POST",
            mode: "same-origin",
            body: new URLSearchParams(new FormData(form)),
            signal: controller.signal,
        });
        if (!response.ok) throw new Error("Calculation unavailable");
        const doc = new DOMParser().parseFromString(await response.text(), "text/html");
        if (!controller.signal.aborted) display(doc);
    } catch {
        if (!controller.signal.aborted) status.textContent = "Couldn’t update results. Submit the form to retry.";
    } finally {
        if (!controller.signal.aborted) output.removeAttribute("aria-busy");
    }
}

function queue() {
    cancel();
    if (!enabled) return;
    if (!form.checkValidity()) {
        status.textContent = "Check required values before calculating.";
        return;
    }
    output.setAttribute("aria-busy", "true");
    status.textContent = "Updating…";
    timer = setTimeout(calculate, 450);
}

function switchMode(on) {
    enabled = on;
    toggle.setAttribute("aria-checked", String(on));
    queue();
}

toggle.addEventListener("click", () => switchMode(!enabled));
form.addEventListener("pause-updates", () => switchMode(false));
form.addEventListener("input", queue);
form.addEventListener("submit", cancel);
window.addEventListener("pagehide", () => switchMode(false));
