{
    const $ = selector => document.querySelector(selector);
    const $$ = selector => [...document.querySelectorAll(selector)];
    const root = document.documentElement;
    const {read, save, apply} = toolkitPrefs;
    const {current, view, catalog} = document.body.dataset;
    const ids = new Set(catalog.split(" "));
    const sidebar = $("#sidebar");
    const toggle = $("#sidebar-toggle");
    const mobile = matchMedia("(max-width: 820px)");
    const search = $("#tool-search");
    const menu = $("#search-results");
    const collection = $(".collection");
    const stars = $$("[data-star]");
    const themes = $$("[data-theme-choice]");
    let timer;

    function notify(text) {
        clearTimeout(timer);
        $("#notice").textContent = text;
        timer = setTimeout(() => { $("#notice").textContent = ""; }, 2400);
    }

    function setDrawer(open) {
        root.classList.toggle("drawer", open);
        sidebar.inert = mobile.matches && !open;
        $("#workspace").inert = open;
        $("#scrim").hidden = !open;
        toggle.setAttribute("aria-expanded", mobile.matches ? open : !root.classList.contains("compact"));
        if (open) $("#close-menu").focus();
    }

    function closeDrawer() {
        setDrawer(false);
        toggle.focus();
    }

    toggle.addEventListener("click", () => {
        if (mobile.matches) return setDrawer(true);
        save("compact", !root.classList.contains("compact"));
        apply();
        setDrawer(false);
    });
    mobile.addEventListener("change", () => setDrawer(false));
    $("#close-menu").addEventListener("click", closeDrawer);
    $("#scrim").addEventListener("click", closeDrawer);

    function syncTheme() {
        apply();
        for (const button of themes) {
            button.setAttribute("aria-pressed", button.dataset.themeChoice === root.dataset.preference);
        }
        if (!mobile.matches) setDrawer(false);
    }
    for (const button of themes) button.addEventListener("click", () => {
        save("theme", button.dataset.themeChoice);
        syncTheme();
    });

    // Only catalog identifiers are stored. In particular, never save query
    // strings, PLC range fragments, file data, or form inputs in tool history.
    function toolList(key) {
        const list = read(key);
        return Array.isArray(list) ? [...new Set(list.filter(id => ids.has(id)))] : [];
    }
    if (ids.has(current)) {
        save("recent", [current, ...toolList("recent").filter(id => id !== current)].slice(0, 8));
    }

    function normalize(text) {
        return text.toLowerCase().replace(/[^a-z0-9]/g, "");
    }
    const items = $$("[data-keywords]").map(element => ({
        element,
        terms: normalize(element.textContent + " " + element.dataset.keywords + " " + element.dataset.family),
    }));

    function filter() {
        const query = normalize(search.value);
        let matches = 0;
        const allowed = collection ? toolList(view) : null;
        for (const {element, terms} of items) {
            element.hidden = (allowed && !allowed.includes(element.dataset.id)) || !terms.includes(query);
            if (!element.hidden) matches++;
        }
        for (const section of $$(".tool-section")) {
            const count = section.querySelectorAll("article:not([hidden])").length;
            section.hidden = !count;
            section.querySelector(".group-count").textContent = count;
        }
        const quick = $(".quick-formats");
        if (quick) {
            for (const link of quick.querySelectorAll("a")) {
                link.hidden = !normalize(link.textContent + " " + link.dataset.format).includes(query);
            }
            quick.hidden = !quick.querySelector("a:not([hidden])");
        }
        $("#no-tools").hidden = matches > 0 || !query || Boolean(quick && !quick.hidden);
        if (collection) {
            $("#empty-collection").hidden = matches > 0 || Boolean(query);
            collection.hidden = !matches;
        }
    }

    function updateLists() {
        const favorites = toolList("favorites");
        $("#favorite-count").textContent = favorites.length;
        $("#favorite-count").hidden = !favorites.length;
        for (const star of stars) {
            const active = favorites.includes(star.dataset.star);
            star.setAttribute("aria-pressed", active);
            star.title = active ? "Remove from favorites" : "Add to favorites";
        }
        if (collection) {
            const list = toolList(view);
            for (const id of list) collection.append($('[data-id="' + id + '"]'));
            if ($("#clear-history")) $("#clear-history").hidden = !list.length;
        }
        filter();
    }

    for (const star of stars) star.addEventListener("click", () => {
        const id = star.dataset.star;
        const list = toolList("favorites");
        const remove = list.includes(id);
        const saved = save("favorites", remove ? list.filter(item => item !== id) : [id, ...list]);
        updateLists();
        notify(saved ? (remove ? "Removed from favorites" : "Added to favorites") : "Storage unavailable. Changes last for this page only.");
        if (star.closest("[hidden]")) (collection.querySelector("article:not([hidden]) button") || search).focus();
    });
    $("#clear-history")?.addEventListener("click", () => {
        save("recent", []);
        search.value = "";
        updateLists();
        notify("Recent tools cleared");
        search.focus();
    });

    function openSearch() {
        if (menu) menu.hidden = false;
        filter();
    }
    search.addEventListener("focus", openSearch);
    search.addEventListener("click", openSearch);
    search.addEventListener("input", () => {
        openSearch();
        if (!menu) window.scrollTo(0, 0);
    });
    if (menu) {
        const close = event => {
            if (!event.target.closest(".search")) menu.hidden = true;
        };
        document.addEventListener("pointerdown", close);
        document.addEventListener("focusin", close);
    }
    document.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.isComposing || $("dialog[open]")) return;
        if (root.classList.contains("drawer")) {
            if (event.key === "Escape") closeDrawer();
            return;
        }
        const inSearch = event.target.closest(".search");
        const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
        if (shortcut || (event.key === "/" && !event.altKey && !event.metaKey && !event.ctrlKey &&
            !event.target.closest("input,textarea,select,[contenteditable]"))) {
            event.preventDefault();
            search.focus();
            search.select();
            openSearch();
        } else if (inSearch) {
            const links = $$("#search-results a:not([hidden]), .tool-card:not([hidden]) a, .quick-formats a:not([hidden])");
            if (event.key === "Escape") {
                event.preventDefault();
                search.value = "";
                filter();
                search.focus();
                if (menu) menu.hidden = true;
                search.blur();
            } else if (event.key === "Enter" && event.target === search && links.length) {
                event.preventDefault();
                links[0].click();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const index = links.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
                (links[index] || search).focus();
            }
        }
    });

    function refresh() {
        syncTheme();
        updateLists();
    }
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", () => {
        setDrawer(false);
        refresh();
    });
    setDrawer(false);
    refresh();
}
