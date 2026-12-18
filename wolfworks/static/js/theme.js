// Apply the saved appearance before the first stylesheet paints. No inline script
// is needed on pages whose content security policy only permits local scripts.
const toolkitPrefs = (() => {
    const prefix = "wolfworks.ui.";
    const fallback = new Map();
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
    const root = document.documentElement;

    function read(key) {
        if (fallback.has(key)) return fallback.get(key);
        try {
            return JSON.parse(localStorage.getItem(prefix + key));
        } catch {
            return null;
        }
    }

    function save(key, value) {
        try {
            localStorage.setItem(prefix + key, JSON.stringify(value));
            fallback.delete(key);
            return true;
        } catch {
            fallback.set(key, value);
            return false;
        }
    }

    function apply() {
        const theme = read("theme");
        root.dataset.preference = ["system", "light", "dark"].includes(theme) ? theme : "dark";
        root.dataset.theme = root.dataset.preference === "system"
            ? (systemDark.matches ? "dark" : "light") : root.dataset.preference;
        root.classList.toggle("compact", read("compact") === true);
    }

    root.classList.add("js");
    apply();
    systemDark.addEventListener("change", apply);
    return {read, save, apply};
})();
