{
    const $ = selector => document.querySelector(selector);
    const $$ = selector => [...document.querySelectorAll(selector)];
    const root = document.documentElement;
    const {read, save, apply} = toolkitPrefs;
    const {current, view, catalog} = document.body.dataset;
    const ids = new Set(catalog.split(" "));
    const navToggle = $("#nav-toggle");
    const searchToggle = $("#search-toggle");
    const disclosures = $$(".topbar details");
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

    function closeNavigation() {
        navToggle.setAttribute("aria-expanded", "false");
        for (const item of disclosures) item.open = false;
    }

    navToggle.addEventListener("click", () => {
        const opening = navToggle.getAttribute("aria-expanded") === "false";
        closeNavigation();
        navToggle.setAttribute("aria-expanded", opening);
    });
    matchMedia("(max-width: 1000px)").addEventListener("change", closeNavigation);

    function dismissOutside(event) {
        const target = event.target;
        // Closing an inline submenu on pointerdown would move the link under the pointer.
        if (navToggle.getAttribute("aria-expanded") === "true" && target.closest("#primary-links")) return;
        if (!target.closest("#primary-links, #nav-toggle")) navToggle.setAttribute("aria-expanded", "false");
        for (const item of disclosures) {
            if (!item.contains(target)) item.open = false;
        }
        if (!target.closest(".search") && (menu || !search.value || target.closest(".topbar"))) closeSearch();
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);

    function syncTheme() {
        apply();
        for (const button of themes) {
            button.setAttribute("aria-pressed", button.dataset.themeChoice === root.dataset.preference);
        }
    }
    for (const button of themes) button.addEventListener("click", () => {
        save("theme", button.dataset.themeChoice);
        syncTheme();
        closeNavigation();
        $(".theme-picker summary").focus();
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
        if (star.closest("[hidden]")) {
            const next = collection.querySelector("article:not([hidden]) button");
            (next || (search.value ? search : $("#empty-collection a"))).focus();
        }
    });
    $("#clear-history")?.addEventListener("click", () => {
        save("recent", []);
        search.value = "";
        updateLists();
        notify("Recent tools cleared");
        $("#empty-collection a").focus();
    });

    function openSearch() {
        closeNavigation();
        searchToggle.setAttribute("aria-expanded", "true");
        searchToggle.setAttribute("aria-label", "Close search");
        if (menu) menu.hidden = false;
        filter();
    }
    function closeSearch() {
        searchToggle.setAttribute("aria-expanded", "false");
        searchToggle.setAttribute("aria-label", "Search tools");
        if (menu) menu.hidden = true;
    }
    function resetSearch() {
        search.value = "";
        filter();
        closeSearch();
    }
    searchToggle.addEventListener("click", () => {
        if (searchToggle.getAttribute("aria-expanded") === "true") {
            resetSearch();
        } else {
            openSearch();
            search.focus();
        }
    });
    search.addEventListener("focus", openSearch);
    search.addEventListener("click", openSearch);
    search.addEventListener("input", () => {
        openSearch();
        if (!menu) window.scrollTo(0, 0);
    });
    document.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.isComposing || $("dialog[open], #report-view")) return;
        if (event.key === "Escape") {
            const opened = disclosures.find(item => item.open);
            if (opened) {
                opened.open = false;
                opened.querySelector("summary").focus();
                return;
            }
            if (navToggle.getAttribute("aria-expanded") === "true") {
                closeNavigation();
                navToggle.focus();
                return;
            }
        }
        const inSearch = event.target.closest(".search");
        const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
        if (shortcut || (event.key === "/" && !event.altKey && !event.metaKey && !event.ctrlKey &&
            !event.target.closest("input,textarea,select,[contenteditable]"))) {
            event.preventDefault();
            openSearch();
            search.focus();
            search.select();
        } else if (inSearch) {
            const links = $$("#search-results a:not([hidden]), .tool-card:not([hidden]) a, .quick-formats a:not([hidden])");
            if (event.key === "Escape") {
                event.preventDefault();
                resetSearch();
                if (searchToggle.offsetWidth) searchToggle.focus();
                else event.target.blur();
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
        closeNavigation();
        closeSearch();
        refresh();
    });
    refresh();
}
