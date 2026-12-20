(() => {
    const byId = id => document.getElementById(id);
    const status = byId("offline-status");
    const enable = byId("enable-offline");
    const disable = byId("disable-offline");
    const install = byId("install-app");
    const worker = "/service-worker.js";
    const prefix = "wolfworks-offline-";

    function connection() {
        byId("offline-notice").hidden = !!status || navigator.onLine;
        const scale = document.querySelector("#scale-form button[type=submit]");
        if (scale) {
            scale.disabled = !navigator.onLine;
            scale.title = navigator.onLine ? "" : "Live preview works offline. Reconnect to submit.";
        }
        if (enable) enable.disabled = !navigator.onLine;
    }
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    connection();
    if (!status) return;

    if (location.pathname !== "/offline/") {
        byId("offline-intro").textContent = "This page needs a connection. Use one of the downloaded tools below or try again when connected.";
    }
    if (!("serviceWorker" in navigator) || !("caches" in window)) {
        status.textContent = "Offline downloads need a supported browser and a secure connection.";
        return;
    }
    const downloads = async () => (await caches.keys()).filter(key => key.startsWith(prefix));
    async function toolkit() {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const script = registration?.active || registration?.waiting || registration?.installing;
        if (script && script.scriptURL !== new URL(worker, location.origin).href) {
            throw new Error("A different app manages offline access on this site.");
        }
        return registration;
    }

    function waitForActivation(script) {
        return new Promise((resolve, reject) => {
            function check() {
                if (script.state === "activated") resolve();
                else if (script.state === "redundant") reject(new Error("Download failed."));
                else return;
                script.removeEventListener("statechange", check);
            }
            script.addEventListener("statechange", check);
            check();
        });
    }

    async function refresh(message) {
        try {
            const registration = await toolkit();
            const keys = await downloads();
            const ready = !!registration?.active && keys.length > 0;
            enable.hidden = ready;
            disable.hidden = !registration && !keys.length;
            status.textContent = message || (ready ? "Ready for offline use in this browser."
                : "Offline access is off. Downloads include blank pages and app files only.");
        } catch {
            status.textContent = "Can't access offline storage in this browser. Check site permissions.";
        }
    }

    enable.addEventListener("click", async () => {
        enable.hidden = disable.hidden = true;
        status.textContent = "Downloading tools…";
        try {
            const existing = await toolkit();
            if (existing?.active && !(await downloads()).length) await existing.unregister();
            const registration = await navigator.serviceWorker.register(worker, {scope: "/", updateViaCache: "none"});
            await waitForActivation(registration.installing || registration.waiting || registration.active);
            await refresh();
        } catch {
            await refresh("Download failed. Check your connection and available storage, then try again.");
        }
    });

    disable.addEventListener("click", async () => {
        enable.hidden = disable.hidden = true;
        status.textContent = "Removing downloads…";
        try {
            const registration = await toolkit();
            if (registration) await registration.unregister();
            for (const key of await downloads()) await caches.delete(key);
            await refresh("Downloads removed. Your projects are still in this browser.");
        } catch {
            await refresh("Couldn't remove all downloads. Close other Toolkit tabs and try again.");
        }
    });

    window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        install.hidden = false;
        install.onclick = () => {
            install.hidden = true;
            event.prompt();
        };
    });
    refresh();
})();
