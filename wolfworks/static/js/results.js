// Only explicit result elements may supply clipboard text.
function addCopyButtons(root) {
    const selectors = [
        "[data-copy]", ".scaling-result strong", ".network-value", ".net-metrics dd",
        ".rack-main-value strong", ".rack-metrics dd", ".ups-duration",
    ];
    const template = document.getElementById("copy-template");
    for (const value of root.querySelectorAll(selectors.join(","))) {
        if (value.querySelector(".copy-value")) continue;
        const button = template.content.firstElementChild.cloneNode(true);
        const label = value.parentElement.querySelector("dt, h2, h3, .reading > span");
        if (label) button.setAttribute("aria-label", "Copy " + label.textContent.trim());
        if (value.closest(".rack-main-value")) button.setAttribute("aria-label", "Copy planned current");
        if (value.closest("#scale-preview")) button.setAttribute("aria-label", "Copy scaled value");
        value.append(button);
        button.addEventListener("click", async () => {
            const text = value.textContent.trim();
            if (!text) return;
            try {
                await navigator.clipboard.writeText(text);
                button.classList.add("copied");
                button.title = "Copied";
                setTimeout(() => {
                    button.classList.remove("copied");
                    button.title = "Copy result";
                }, 1400);
            } catch {
                const range = document.createRange();
                range.selectNodeContents(value);
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
                const notice = document.getElementById("notice");
                notice.textContent = "Value selected. Use your device’s Copy command.";
                setTimeout(() => { notice.textContent = ""; }, 3200);
            }
        });
    }
}

addCopyButtons(document.querySelector("main"));
