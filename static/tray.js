const trayDock = document.getElementById("trayDock");
const tray = document.getElementById("tray");
const trayBody = document.getElementById("trayBody");
const trayCount = document.getElementById("trayCount");
const trayToggle = document.getElementById("trayToggle");
const trayFiltersBtn = document.getElementById("trayFiltersBtn");
const traySearch = document.getElementById("traySearch");
const trayHidePlaced = document.getElementById("trayHidePlaced");
const trayEchoOnly = document.getElementById("trayEchoOnly");
const newcomersTab = document.getElementById("tabNewcomers");

const trayItems = [];
const traySections = [];
const trayFiles = new Map(); // url -> Promise<File>

let trayDrag = null;
let currentTab = "veterans";
let customSection = null;
let loadError = "";

const noMatch = document.createElement("p");
noMatch.className = "tray-message";
trayBody.appendChild(noMatch);


function prettyName(filename) {
    return filename
        .replace(/\.[^.]+$/, "")
        .replace(/[_-]+/g, " ")
        .trim();
}

function addTraySection(title, tab) {
    const element = document.createElement("section");
    element.className = "tray-section";

    const heading = document.createElement("h3");
    heading.textContent = title;

    const tiles = document.createElement("div");
    tiles.className = "tray-grid";

    element.append(heading, tiles);
    trayBody.insertBefore(element, noMatch);

    const section = { title, tab, element, grid: tiles, items: [] };
    traySections.push(section);
    return section;
}

function addTrayItem(entry, section) {
    const element = document.createElement("div");
    element.className = "tray-item" + (entry.echo ? " echo" : "");
    element.title = entry.name;

    const img = document.createElement("img");
    img.alt = entry.name;
    img.draggable = false;
    img.loading = "lazy";
    img.src = entry.url;
    element.appendChild(img);

    const record = { ...entry, element, section };

    if (entry.custom) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "tray-remove";
        remove.textContent = "×";
        remove.title = "Delete this newcomer";
        remove.addEventListener("pointerdown", (event) => event.stopPropagation());
        remove.addEventListener("click", () => removeCustomItem(record));
        element.appendChild(remove);
    }

    element.addEventListener("pointerdown", (event) => {
        if (drag || trayDrag || event.button !== 0) return;
        event.preventDefault();

        const touch = event.pointerType !== "mouse";
        const mine = {
            record,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            touch,
            armed: !touch, // touch has to be held first, so a swipe still scrolls the tray
            holdTimer: null,
            active: false,
            ghost: null,
            target: null
        };
        trayDrag = mine;

        if (touch) {
            mine.holdTimer = setTimeout(() => {
                if (trayDrag !== mine) return;
                mine.armed = true;
                element.classList.add("lifted");
                lockScroll();
                navigator.vibrate?.(15);
            }, LONG_PRESS);
        }
    });

    section.grid.appendChild(element);
    section.items.push(record);
    trayItems.push(record);
}

function addCustomItem(row) {
    addTrayItem({
        name: prettyName(row.filename),
        filename: row.filename,
        url: URL.createObjectURL(row.blob),
        blob: row.blob,
        id: row.id,
        custom: true,
        echo: false,
        tab: "newcomers"
    }, customSection);
}

async function removeCustomItem(record) {
    try {
        await deleteNewcomer(record.id);
    } catch (error) {
        console.error(error);
        return;
    }
    URL.revokeObjectURL(record.url);
    record.element.remove();
    trayItems.splice(trayItems.indexOf(record), 1);
    record.section.items.splice(record.section.items.indexOf(record), 1);
    refreshTray();
}

// add saved newcomers that aren't in the tray yet
async function loadCustomItems() {
    let saved;
    try {
        saved = await listNewcomers();
    } catch (error) {
        console.warn("Can't read saved newcomers:", error);
        return;
    }

    const shown = new Set(trayItems.filter((item) => item.custom).map((item) => item.id));
    saved.filter((row) => !shown.has(row.id)).forEach(addCustomItem);
    refreshTray();
}

async function loadTray() {
    customSection = addTraySection("Your Newcomers", "newcomers");

    try {
        const response = await fetch("static/roster.json");
        if (!response.ok) throw new Error("HTTP " + response.status);
        const list = await response.json();

        document.querySelectorAll("[data-css]").forEach((button) => {
            button.disabled = false;
        });

        let current = null;
        list.forEach((entry) => {
            const title = entry.section ||
                (entry.tab === "newcomers" ? "Newcomers" : "Fighters");
            if (!current || current.title !== title || current.tab !== entry.tab) {
                current = addTraySection(title, entry.tab);
            }
            addTrayItem(entry, current);
        });
    } catch (error) {
        console.error(error);
        loadError = "Could not load static/roster.json. Run build-roster.js and reload.";
    }

    await loadCustomItems();
    refreshTray();
}

newcomerChannel.addEventListener("message", loadCustomItems);


function trayFile(record) {
    if (record.blob) {
        return Promise.resolve(new File([record.blob], record.filename, {
            type: record.blob.type || "image/png"
        }));
    }

    if (!trayFiles.has(record.url)) {
        const promise = fetch(record.url)
            .then((response) => {
                if (!response.ok) throw new Error("HTTP " + response.status);
                return response.blob();
            })
            .then((blob) => new File([blob], record.filename, { type: blob.type || "image/png" }));

        promise.catch(() => trayFiles.delete(record.url));
        trayFiles.set(record.url, promise);
    }
    return trayFiles.get(record.url);
}

// put a tray icon in targetCell, or the first empty slot (new slot if full)
async function placeTrayIcon(record, targetCell) {
    let file;
    try {
        file = await trayFile(record);
    } catch (error) {
        console.error(error);
        alert("Could not load the icon for " + record.name + ".");
        return;
    }

    let cell;
    if (targetCell?.isConnected) {
        cell = replaceCellWithFile(targetCell, file);
    } else {
        const empty = findEmptyAfter(-1);
        if (empty) {
            cell = replaceCellWithFile(empty, file);
        } else {
            cell = makeFilledCell(file);
            grid.appendChild(cell);
        }
    }

    if (record.custom) cell.dataset.newcomerId = record.id;
    else cell.dataset.trayKey = record.url;

    if (record.echo) setEcho(cell, true);

    growRows();
    applyLayout();
    refreshTray();
}


function applyTrayFilters() {
    const query = traySearch.value.trim().toLowerCase();
    let visibleTotal = 0;

    traySections.forEach((section) => {
        let visible = 0;

        section.items.forEach((item) => {
            const text = (item.name + " " + section.title).toLowerCase();
            const hide =
                section.tab !== currentTab ||
                !text.includes(query) ||
                (trayHidePlaced.checked && item.element.classList.contains("used")) ||
                (trayEchoOnly.checked && !item.echo);

            item.element.hidden = hide;
            if (!hide) visible++;
        });

        section.element.hidden = visible === 0;
        visibleTotal += visible;
    });

    const tabHasItems = trayItems.some((item) => item.tab === currentTab);

    if (currentTab === "veterans" && loadError) {
        noMatch.textContent = loadError;
    } else if (tabHasItems) {
        noMatch.textContent = "No icons match your filters.";
    } else if (currentTab === "newcomers") {
        noMatch.textContent = "No newcomers yet. Drop images on this tab, or make one in the Icon Maker.";
    } else {
        noMatch.textContent = "No icons found.";
    }

    noMatch.hidden = visibleTotal > 0;
}

function refreshTray() {
    const cells = Array.from(grid.children);
    const usedUrls = new Set(cells.map((cell) => cell.dataset.trayKey).filter(Boolean));
    const usedIds = new Set(cells.map((cell) => cell.dataset.newcomerId).filter(Boolean));

    const isUsed = (item) => item.custom
        ? usedIds.has(String(item.id))
        : usedUrls.has(item.url);

    trayItems.forEach((item) => {
        item.element.classList.toggle("used", isUsed(item));
    });

    const tabItems = trayItems.filter((item) => item.tab === currentTab);
    trayCount.textContent = tabItems.length
        ? `${tabItems.filter(isUsed).length} of ${tabItems.length} placed.`
        : "";

    applyTrayFilters();
}

new MutationObserver(refreshTray).observe(grid, { childList: true });

traySearch.addEventListener("input", applyTrayFilters);
trayHidePlaced.addEventListener("change", applyTrayFilters);
trayEchoOnly.addEventListener("change", applyTrayFilters);


function gridCellAtPoint(x, y) {
    const cell = document.elementFromPoint(x, y)?.closest(".cell");
    return cell && grid.contains(cell) ? cell : null;
}

function createTrayGhost(record) {
    const ghost = document.createElement("div");
    ghost.className = "tray-ghost";

    const img = document.createElement("img");
    img.draggable = false;
    img.src = record.url;

    ghost.appendChild(img);
    document.body.appendChild(ghost);
    return ghost;
}

function cancelTrayDrag() {
    if (!trayDrag) return;
    clearTimeout(trayDrag.holdTimer);
    stopAutoScroll();
    trayDrag.ghost?.remove();
    trayDrag.record.element.classList.remove("lifted");
    unlockScroll();
    trayDrag.target?.classList.remove("file-over");
    document.body.classList.remove("is-dragging");
    trayDrag = null;
}

document.addEventListener("pointermove", (event) => {
    if (!trayDrag || event.pointerId !== trayDrag.pointerId) return;

    if (!trayDrag.active) {
        const moved = Math.hypot(event.clientX - trayDrag.startX, event.clientY - trayDrag.startY);
        const slop = trayDrag.touch && !trayDrag.armed ? 10 : DRAG_THRESHOLD;
        if (moved < slop) return;

        // finger moved before the hold finished, so this is a scroll
        if (!trayDrag.armed) {
            cancelTrayDrag();
            return;
        }

        trayDrag.active = true;
        trayDrag.ghost = createTrayGhost(trayDrag.record);
        document.body.classList.add("is-dragging");
    }

    const lift = trayDrag.touch ? TOUCH_LIFT : 0;
    trayDrag.ghost.style.left = event.clientX - TILE_W * SCALE / 2 + "px";
    trayDrag.ghost.style.top = event.clientY - TILE_H * SCALE / 2 - lift + "px";

    const target = gridCellAtPoint(event.clientX, event.clientY);
    if (target !== trayDrag.target) {
        trayDrag.target?.classList.remove("file-over");
        target?.classList.add("file-over");
        trayDrag.target = target;
    }

    updateAutoScroll(event);
});

document.addEventListener("pointerup", async (event) => {
    if (!trayDrag || event.pointerId !== trayDrag.pointerId) return;

    const { record, active, target } = trayDrag;
    cancelTrayDrag();

    // never moved, so it was a click
    if (!active) {
        await placeTrayIcon(record, null);
        return;
    }

    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);

    if (target) await placeTrayIcon(record, target);
});

document.addEventListener("pointercancel", (event) => {
    if (trayDrag && event.pointerId === trayDrag.pointerId) cancelTrayDrag();
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelTrayDrag();
});

// once a long press has armed a drag, stop the page from scrolling under the finger
document.addEventListener("touchmove", (event) => {
    if (drag?.armed || trayDrag?.armed) event.preventDefault();
}, { passive: false });

// long press would otherwise open the browser's context menu
document.addEventListener("contextmenu", (event) => {
    if ((drag?.touch || trayDrag?.touch) && event.target.closest(".cell, .tray-item")) {
        event.preventDefault();
    }
});


function syncTrayPadding() {
    document.body.style.paddingBottom = trayDock.offsetHeight + 8 + "px";
}

function setTrayCollapsed(collapsed) {
    tray.classList.toggle("collapsed", collapsed);
    trayToggle.textContent = collapsed ? "Show" : "Hide";
    syncTrayPadding();
 
    // remember the choice for next time. storage can be blocked
    try {
        localStorage.setItem("trayCollapsed", collapsed ? "1" : "0");
    } catch {}
}

trayToggle.addEventListener("click", () => {
    setTrayCollapsed(!tray.classList.contains("collapsed"));
});

trayFiltersBtn.addEventListener("click", () => {
    if (tray.classList.contains("collapsed")) {
        setTrayCollapsed(false);
        tray.classList.add("filters-open");
    } else {
        tray.classList.toggle("filters-open");
    }
    trayFiltersBtn.setAttribute("aria-expanded", tray.classList.contains("filters-open"));
    syncTrayPadding();
});

function selectTab(name) {
    currentTab = name;
    document.querySelectorAll(".tray-tab").forEach((button) => {
        button.classList.toggle("active", button.dataset.tab === name);
    });
    refreshTray();
}

document.querySelectorAll(".tray-tab").forEach((button) => {
    button.addEventListener("click", () => selectTab(button.dataset.tab));
});


async function addNewcomerFiles(fileList) {
    const files = Array.from(fileList).filter(isImage);
    if (!files.length) return;

    try {
        for (const file of files) {
            const id = await addNewcomer(file.name, file);
            addCustomItem({ id, filename: file.name, blob: file });
        }
    } catch (error) {
        console.error(error);
        alert("This browser wouldn't let the page save those images.");
    }
    selectTab("newcomers");
}

function acceptFileDrops(element, enabled) {
    element.addEventListener("dragover", (event) => {
        if (!hasFiles(event) || !enabled()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        element.classList.add("drop-over");
    });

    element.addEventListener("dragleave", () => element.classList.remove("drop-over"));

    element.addEventListener("drop", (event) => {
        if (!hasFiles(event) || !enabled()) return;
        event.preventDefault();
        element.classList.remove("drop-over");
        addNewcomerFiles(event.dataTransfer.files);
    });
}

acceptFileDrops(newcomersTab, () => true);
acceptFileDrops(trayBody, () => currentTab === "newcomers");


let cssPresets = null;

function normName(text) {
    return text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]/g, "");
}

async function applyCssPreset(key) {
    let preset;
    try {
        if (!cssPresets) {
            const response = await fetch("static/css_presets.json");
            if (!response.ok) throw new Error("HTTP " + response.status);
            cssPresets = await response.json();
        }
        preset = cssPresets[key];
    } catch (error) {
        console.error(error);
        alert("Could not load static/css_presets.json.");
        return;
    }
    if (!preset) return;

    if (hasImages() && !confirm(`Replace the grid with the ${preset.label} roster?`)) return;

    const lookup = new Map();
    trayItems
        .filter((item) => item.tab === "veterans")
        .forEach((item) => {
            const name = normName(item.name);
            if (!lookup.has(name)) lookup.set(name, item);
        });

    const records = [];
    const missing = [];
    const lengths = [];

    // an entry can be a list of alt names, first one with an icon wins
    (preset.rows || [preset.fighters]).forEach((row) => {
        let found = 0;
        row.forEach((entry) => {
            const names = Array.isArray(entry) ? entry : [entry];
            const record = names.map((name) => lookup.get(normName(name))).find(Boolean);
            if (record) {
                records.push(record);
                found++;
            } else {
                missing.push(names[0]);
            }
        });
        if (found > 0) lengths.push(found);
    });

    if (!records.length) {
        alert(`No icons in the Veterans tab match the ${preset.label} roster.`);
        return;
    }

    const buttons = document.querySelectorAll("[data-css]");
    buttons.forEach((button) => { button.disabled = true; });

    try {
        // download all of them first so a failure doesn't touch the grid
        await Promise.all(records.map(trayFile));

        clearGrid();

        const cols = preset.rows
            ? Math.max(1, ...lengths)
            : Math.max(1, Math.min(100, preset.cols || 20));

        document.getElementById("cols").value = cols;
        document.getElementById("rows").value = Math.ceil(records.length / cols);
        resizeGrid();

        // drop the extra empties so the last row centers
        while (grid.children.length > records.length &&
               grid.lastElementChild.classList.contains("empty")) {
            grid.lastElementChild.remove();
        }

        for (const record of records) {
            await placeTrayIcon(record, null);
        }

        if (preset.rows) {
            customRows = lengths;
            document.getElementById("rows").value = lengths.length;
            applyLayout();
        } else {
            shrinkRows();
        }
    } catch (error) {
        console.error(error);
        alert("Something went wrong while loading that roster.");
    } finally {
        buttons.forEach((button) => { button.disabled = false; });
    }

    if (missing.length) {
        alert(`No matching icon for ${missing.length} fighter(s), so they were skipped:\n\n${missing.join(", ")}`);
    }
}

document.querySelectorAll("[data-css]").forEach((button) => {
    button.addEventListener("click", () => applyCssPreset(button.dataset.css));
});

window.addEventListener("resize", syncTrayPadding);
syncTrayPadding();
try {
    if (localStorage.getItem("trayCollapsed") === "1") setTrayCollapsed(true);
} catch {}
const trayReady = loadTray();