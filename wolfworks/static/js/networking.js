// Progressive controls only. The server is the single source of subnet math.
{
    const form = document.getElementById("network-form");
    function changed() {
        const results = document.getElementById("network-results");
        const pending = document.getElementById("network-pending");
        if (!results) return;
        pending.hidden = false;
        results.inert = true;
    }
    form.addEventListener("input", changed);

    const slider = document.getElementById("prefix");
    if (slider) {
        const network = document.getElementById("network");
        const output = document.getElementById("prefix-value");
        const control = slider.closest(".prefix-control");
        const sync = () => {
            const match = network.value.trim().match(/^([\d.]+)(?:\s*\/\s*|\s+)(\d{1,2})$/);
            control.hidden = !match || Number(match[2]) > 32;
            if (!control.hidden) {
                slider.value = match[2];
                output.value = "/" + slider.value;
            }
        };
        network.addEventListener("input", sync);
        slider.addEventListener("input", () => {
            const address = network.value.trim().split(/[\s/]/)[0];
            network.value = address + "/" + slider.value;
            output.value = "/" + slider.value;
        });
        sync();
    }

    const rows = document.getElementById("vlan-rows");
    if (rows) {
        const add = document.getElementById("add-vlan");
        const template = document.getElementById("vlan-template");
        function refresh() {
            [...rows.children].forEach((row, index) => {
                const remove = row.querySelector("button");
                remove.hidden = false;
                remove.setAttribute("aria-label", "Remove VLAN row " + (index + 1));
                for (const input of row.querySelectorAll("input")) {
                    const label = {vlan_id: "VLAN ID", name: "VLAN name", devices: "Devices"}[input.name];
                    input.setAttribute("aria-label", label + ", row " + (index + 1));
                }
            });
            add.disabled = rows.children.length >= Number(rows.dataset.limit);
        }
        add.hidden = false;
        add.addEventListener("click", () => {
            rows.append(template.content.cloneNode(true));
            refresh();
            rows.lastElementChild.querySelector("input").focus();
            form.dispatchEvent(new Event("input"));
        });
        rows.addEventListener("click", event => {
            const remove = event.target.closest(".remove-vlan");
            if (!remove) return;
            const row = remove.closest(".vlan-input");
            const neighbor = row.nextElementSibling || row.previousElementSibling;
            if (neighbor) row.remove();
            else row.querySelectorAll("input").forEach(input => { input.value = ""; });
            refresh();
            (neighbor || row).querySelector("input").focus();
            form.dispatchEvent(new Event("input"));
        });
        refresh();
    }
}
