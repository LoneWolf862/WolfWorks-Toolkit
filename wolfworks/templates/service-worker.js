"use strict";
const prefix = "wolfworks-offline-";
const cacheName = prefix + {{ version|tojson }};
const pages = {{ pages|tojson }};
const assets = {{ assets|tojson }};

// Installation is the only writer. Cache a known list of anonymous documents
// and assets, never a response to a visitor's navigation, form or export.
async function download(cache, path) {
    const page = pages.includes(path);
    const response = await fetch(path, {
        credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: page ? {"X-Toolkit-Offline": "install"} : {},
    });
    const mime = response.headers.get("Content-Type")?.split(";")[0];
    const valid = page ? mime === "text/html" && response.headers.get("X-Toolkit-Offline") === "shell"
        : path.endsWith(".css") ? mime === "text/css"
        : path.endsWith(".webmanifest") ? mime === "application/manifest+json"
        : path.endsWith(".webp") ? mime === "image/webp"
        : path.endsWith(".png") ? mime === "image/png"
        : path.endsWith(".svg") ? mime === "image/svg+xml"
        : ["application/javascript", "text/javascript"].includes(mime);
    if (response.status !== 200 || !valid) throw new Error("Offline download failed for " + path);
    await cache.put(path, response);
}

self.addEventListener("install", event => {
    event.waitUntil((async () => {
        const cache = await caches.open(cacheName);
        try {
            const files = [...pages, ...assets];
            for (let i = 0; i < files.length; i += 5) {
                const jobs = files.slice(i, i + 5).map(path => download(cache, path));
                const failure = (await Promise.allSettled(jobs)).find(result => result.status === "rejected");
                if (failure) throw failure.reason;
            }
        } catch (error) {
            await caches.delete(cacheName);
            throw error;
        }
        await self.skipWaiting();
    })());
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        for (const key of await caches.keys()) {
            if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
        }
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    const path = url.pathname + url.search;
    const navigation = request.mode === "navigate";
    if (!navigation && !assets.includes(path)) return;
    event.respondWith(fetch(request).catch(async () => {
        const fallback = navigation && !pages.includes(path) ? "/offline/" : path;
        return await caches.match(fallback, {cacheName}) || Response.error();
    }));
});
