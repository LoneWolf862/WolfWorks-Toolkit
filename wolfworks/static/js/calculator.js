{
    const output = document.getElementById("live-output");
    const live = document.getElementById("live-mode");
    const status = document.getElementById("live-status");
    const inputs = document.querySelector(".inputs");
    const modes = [...inputs.querySelectorAll("[data-converter]")];
    const activeForm = () => inputs.querySelector("form:not([hidden])");
    let timer;
    let pending;
    live.checked = true;

    function cancel() {
        clearTimeout(timer);
        pending?.abort();
        output.removeAttribute("aria-busy");
    }

    function message(text, error = false) {
        const p = document.createElement("p");
        p.textContent = text;
        p.className = error ? "error" : "result-prompt";
        output.replaceChildren(p);
    }

    async function calculate(form, explicit) {
        const controller = new AbortController();
        pending = controller;
        output.setAttribute("aria-busy", "true");
        try {
            const response = await fetch(form.action, {
                method: "POST",
                body: new FormData(form),
                headers: {"X-Toolkit-Result": "1"},
                signal: controller.signal,
                mode: "same-origin",
            });
            if (!response.ok) throw new Error("Calculation unavailable");
            const doc = new DOMParser().parseFromString(await response.text(), "text/html");
            const result = doc.querySelector("[data-output]");
            if (!result) throw new Error("Unexpected result format");
            if (controller.signal.aborted) return;
            if (output.querySelector("details.formula[open]")) result.querySelector("details.formula")?.setAttribute("open", "");
            output.replaceChildren(result);
            addCopyButtons(output);
            if (explicit) document.getElementById("results").focus();
        } catch {
            if (!controller.signal.aborted) message("Couldn’t reach the calculator. Check your connection and try Calculate again.", true);
        } finally {
            if (!controller.signal.aborted) output.removeAttribute("aria-busy");
        }
    }

    function update(explicit = false) {
        cancel();
        const form = activeForm();
        if (!live.checked && !explicit) {
            message("Select Calculate to update the results.");
            return;
        }
        if (form.id === "ohms-form") {
            const count = [...form.querySelectorAll("input")].filter(input => input.value.trim()).length;
            if (count !== 2) {
                message(count > 2 ? "Use exactly two values. Clear an extra field to continue."
                    : count ? "Enter one more value." : "Enter two values to complete the circuit.", count > 2 || explicit);
                return;
            }
        }
        const invalid = form.querySelector(":invalid");
        if (invalid) {
            const missing = invalid.validity.valueMissing;
            message(missing ? "Complete the remaining fields to see the result." : invalid.validationMessage, !missing);
            return;
        }
        if (explicit) {
            calculate(form, true);
        } else {
            // Stale values should never be available to copy while a request runs.
            const old = output.querySelector("[data-output]");
            if (old) old.inert = true;
            output.setAttribute("aria-busy", "true");
            timer = setTimeout(() => calculate(form, false), 280);
        }
    }

    function choose(mode) {
        for (const button of modes) {
            const active = button.dataset.converter === mode;
            button.setAttribute("aria-pressed", active);
            document.getElementById(button.dataset.converter + "-form").hidden = !active;
        }
    }
    if (modes.length) {
        choose(modes.find(button => button.getAttribute("aria-pressed") === "true")?.dataset.converter || "adc");
        for (const button of modes) button.addEventListener("click", () => {
            choose(button.dataset.converter);
            update();
        });
    }

    inputs.addEventListener("submit", event => {
        event.preventDefault();
        update(true);
    });
    // Mode changes can enable a different set of required clock fields.
    inputs.addEventListener("input", event => {
        if (event.target.form && !event.target.matches("select, [type=radio]")) update();
    });
    inputs.addEventListener("change", event => {
        if (event.target.matches("select, [type=radio]")) update();
    });
    live.addEventListener("change", () => {
        status.textContent = live.checked ? "Live" : "Manual";
        status.classList.toggle("manual", !live.checked);
        if (live.checked) update();
        else if (output.hasAttribute("aria-busy")) {
            cancel();
            message("Select Calculate to update the results.");
        }
    });
    document.getElementById("example").addEventListener("click", () => {
        const form = activeForm();
        for (const field of form.querySelectorAll("textarea, input[type=text], input[type=number]")) {
            if (field.disabled) continue;
            const skip = form.id === "ohms-form" && ["current", "power"].includes(field.name);
            field.value = skip ? "" : field.dataset.example ?? field.placeholder;
        }
        // Restore the units that correspond to timing example magnitudes.
        for (const select of form.querySelectorAll("select[name$='_unit']:enabled")) {
            select.value = select.dataset.example;
        }
        update(true);
    });
}
