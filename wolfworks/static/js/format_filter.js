{
    const filter = document.getElementById("format-filter");
    const table = document.querySelector(".format-list");
    const rows = [...table.querySelectorAll("tbody tr")];
    const count = document.getElementById("format-count");

    function showMatches() {
        const query = filter.value.trim().toLowerCase();
        let matches = 0;
        for (const row of rows) {
            const text = row.dataset.formatName + " " + row.textContent;
            row.hidden = !text.toLowerCase().includes(query);
            if (!row.hidden) matches++;
        }
        count.textContent = matches ? matches + " of " + rows.length + " formats" : "No formats match. Try another keyword.";
        table.hidden = !matches;
    }
    filter.addEventListener("input", showMatches);
    filter.addEventListener("keydown", event => {
        if (event.key !== "Enter") return;
        const matches = table.querySelectorAll("tbody tr:not([hidden]) a");
        if (matches.length === 1) matches[0].click();
    });
    window.addEventListener("pageshow", showMatches);
    showMatches();
}
