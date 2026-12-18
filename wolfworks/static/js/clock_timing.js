{
    const form = document.getElementById("clock-timing-form");
    const mode = form.elements.namedItem("mode");
    const sections = form.querySelectorAll("[data-mode]");

    function enable(section, active) {
        section.hidden = !active;
        for (const field of section.querySelectorAll("input, select")) field.disabled = !active;
    }

    function update() {
        for (const section of sections) {
            const active = section.dataset.mode === mode.value;
            enable(section, active);
            if (!active) continue;

            // Both converters submit "direction", so the browser treats the four
            // radios as one group. Remember a separate choice for each converter.
            const choices = [...section.querySelectorAll('input[name="direction"]')];
            if (choices.length === 0) continue;
            const selected = choices.find(choice => choice.checked)
                || choices.find(choice => choice.value === section.dataset.lastDirection)
                || choices[0];
            selected.checked = true;
            section.dataset.lastDirection = selected.value;
            for (const group of section.querySelectorAll("[data-direction]")) {
                enable(group, group.dataset.direction === selected.value);
            }
        }
    }

    form.addEventListener("change", event => {
        if (event.target === mode || event.target.name === "direction") {
            update();
        }
    });
    window.addEventListener("pageshow", update);
    update();
}
