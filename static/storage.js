// autosave + project file
// tray icons are saved by url, uploads are saved as the image
(function () {
    const DB_NAME = "smash-roster-maker";
    const STORE = "projects";
    const KEY = "autosave";
    const APP_ID = "smash-roster-maker";
    const SAVE_DELAY = 800;
    const MAX_SLOTS = 5000;
    const MAX_NEWCOMERS = 500;

    const saveButton = document.getElementById("saveProject");
    const loadButton = document.getElementById("loadProject");
    const statusEl = document.getElementById("saveStatus");

    let timer = null;
    let restoring = false;
    let restoreDone = false;
    let touchedEarly = false;
    let dbPromise = null;

    const status = (text) => { statusEl.textContent = text; };
    const clock = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

    function clamp(value, min, max, fallback) {
        const n = parseInt(value, 10);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    }

    // project files are untrusted, only fetch icons from this site
    function isLocalStatic(url) {
        if (typeof url !== "string") return false;
        try {
            const parsed = new URL(url, location.href);
            return parsed.origin === location.origin && parsed.pathname.includes("/static/");
        } catch {
            return false;
        }
    }

    function nameFromUrl(url) {
        const last = url.split("?")[0].split("/").pop() || "icon.png";
        try {
            return decodeURIComponent(last);
        } catch {
            return last;
        }
    }

    // a newcomer is matched by name + size, since ids are different in every browser
    const newcomerKey = (filename, size) => `${filename}|${size}`;

    async function newcomerIdsByKey() {
        const found = new Map();
        try {
            for (const row of await listNewcomers()) {
                found.set(newcomerKey(row.filename, row.blob.size), row.id);
            }
        } catch (error) {
            console.warn("Can't read saved newcomers:", error);
        }
        return found;
    }

    // add newcomers from a project file that this browser doesn't have yet
    async function importNewcomers(list) {
        if (!list.length) return 0;

        const have = await newcomerIdsByKey();
        let added = 0;
        for (const { filename, blob } of list) {
            const key = newcomerKey(filename, blob.size);
            if (have.has(key)) continue;
            have.set(key, await addNewcomer(filename, blob));
            added++;
        }
        if (added) await loadCustomItems();
        return added;
    }

    function blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    function dataUrlToBlob(dataUrl) {
        if (!/^data:image\//.test(dataUrl)) throw new Error("Not an image");
        return fetch(dataUrl).then((response) => response.blob());
    }


    function openDb() {
        dbPromise ??= new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return dbPromise;
    }

    async function dbGet(key) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const request = db.transaction(STORE).objectStore(STORE).get(key);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async function dbPut(key, value) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).put(value, key);
            tx.oncomplete = resolve;
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
    }


    function capture() {
        const slots = Array.from(grid.children).map((cell) => {
            if (!cell.classList.contains("filled")) return { kind: "empty" };

            const echo = isEcho(cell);
            const bg = getBg(cell);
            if (cell.dataset.trayKey) return { kind: "tray", url: cell.dataset.trayKey, echo, bg };

            const item = items.get(Number(cell.dataset.id));
            if (!item) return { kind: "empty" };

            const slot = {
                kind: "upload",
                name: item.file.name,
                type: item.file.type,
                blob: item.file,
                echo,
                bg
            };
            // placed from the Newcomers tab, so it can be linked back to the tray
            if (cell.dataset.newcomerId) slot.newcomerKey = newcomerKey(item.file.name, item.file.size);
            return slot;
        });

        return {
            cols: readInt("cols", 20),
            rows: readInt("rows", 10),
            customRows: customRows ? customRows.slice() : null,
            globalBg: getGlobalBg(),
            slots
        };
    }

    function cleanSlot(raw) {
        const echo = Boolean(raw?.echo);
        const bg = cleanBg(raw?.bg);

        if (raw?.kind === "tray" && isLocalStatic(raw.url)) {
            return { kind: "tray", url: raw.url, echo, bg };
        }
        if (raw?.kind === "upload" && raw.blob instanceof Blob) {
            const type = raw.type || raw.blob.type || "";
            const slot = {
                kind: "upload",
                name: String(raw.name || "upload.png").slice(0, 200),
                type: type.startsWith("image/") ? type : "image/png",
                blob: raw.blob,
                echo,
                bg
            };
            if (typeof raw.newcomerKey === "string") slot.newcomerKey = raw.newcomerKey.slice(0, 300);
            return slot;
        }
        return { kind: "empty", echo: false };
    }

    function cleanState(raw) {
        if (!Array.isArray(raw?.slots) || raw.slots.length === 0 || raw.slots.length > MAX_SLOTS) {
            throw new Error("Not a roster project");
        }

        const slots = raw.slots.map(cleanSlot);
        const cols = clamp(raw.cols, 1, 100, 20);
        const rows = Math.max(clamp(raw.rows, 1, 100, 10), Math.ceil(slots.length / cols));

        const lengths = raw.customRows;
        const lengthsOk = Array.isArray(lengths) &&
            lengths.every((n) => Number.isInteger(n) && n >= 1) &&
            lengths.reduce((a, b) => a + b, 0) === slots.length;

        return {
            cols,
            rows,
            customRows: lengthsOk ? lengths.slice() : null,
            globalBg: cleanBg(raw.globalBg),
            slots
        };
    }

    // load everything first so a failed fetch doesn't wipe the grid
    async function applyState(raw) {
        const state = cleanState(raw);
        const failed = [];
        const newcomerIds = await newcomerIdsByKey();

        const prepared = await Promise.all(state.slots.map(async (slot) => {
            if (slot.kind === "tray") {
                try {
                    const file = await trayFile({ url: slot.url, filename: nameFromUrl(slot.url) });
                    return { slot, file };
                } catch {
                    failed.push(nameFromUrl(slot.url));
                    return { slot, file: null };
                }
            }
            if (slot.kind === "upload") {
                return { slot, file: new File([slot.blob], slot.name, { type: slot.type }) };
            }
            return { slot, file: null };
        }));

        restoring = true;
        try {
            clearTimeout(timer);
            setGlobalBg(state.globalBg); // before the slots are built, so they pick it up

            for (const item of items.values()) URL.revokeObjectURL(item.url);
            items.clear();

            const cells = prepared.map(({ slot, file }) => {
                if (!file) return makeEmptyCell();
                const cell = makeFilledCell(file);
                if (slot.kind === "tray") cell.dataset.trayKey = slot.url;
                if (slot.newcomerKey && newcomerIds.has(slot.newcomerKey)) {
                    cell.dataset.newcomerId = newcomerIds.get(slot.newcomerKey);
                }
                if (slot.echo) setEcho(cell, true);
                if (slot.bg) setBg(cell, slot.bg);
                return cell;
            });

            grid.replaceChildren(...cells);
            document.getElementById("cols").value = state.cols;
            document.getElementById("rows").value = state.rows;
            customRows = state.customRows;
            applyLayout();

            observer.takeRecords();
        } finally {
            restoring = false;
        }

        return { placed: prepared.filter((entry) => entry.file).length, failed };
    }

    function describe(result, prefix) {
        let text = `${prefix} (${result.placed} icons).`;
        if (result.newcomers) {
            text += ` ${result.newcomers} newcomer${result.newcomers === 1 ? "" : "s"} added to the tray.`;
        }
        if (result.failed.length) {
            const names = result.failed.slice(0, 5).join(", ");
            const more = result.failed.length > 5 ? ", ..." : "";
            text += ` ${result.failed.length} could not be loaded: ${names}${more}.`;
        }
        return text;
    }


    async function saveNow() {
        timer = null;
        if (restoring) return;

        try {
            await dbPut(KEY, { ...capture(), savedAt: Date.now() });
            status(`Auto-saved at ${clock()}.`);
        } catch (error) {
            console.warn("Auto-save failed:", error);
            status(error.name === "QuotaExceededError"
                ? "Auto-save stopped: the browser's storage is full."
                : "Auto-save is not available in this browser.");
        }
    }

    function scheduleSave() {
        if (restoring) return;
        if (!restoreDone) {
            touchedEarly = true;
            return;
        }
        clearTimeout(timer);
        timer = setTimeout(saveNow, SAVE_DELAY);
    }

    const observer = new MutationObserver(scheduleSave);
    observer.observe(grid, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-echo", "data-bg"]
    });

    document.getElementById("cols").addEventListener("change", scheduleSave);
    document.getElementById("rows").addEventListener("change", scheduleSave);
    document.addEventListener("global-bg-changed", scheduleSave);

    function flush() {
        if (!timer) return;
        clearTimeout(timer);
        saveNow();
    }

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flush();
    });
    window.addEventListener("pagehide", flush);


    async function restoreOnLoad() {
        let saved;
        try {
            saved = await dbGet(KEY);
        } catch (error) {
            console.warn("Auto-save unavailable:", error);
            status("Auto-save is not available in this browser.");
            restoreDone = true;
            return;
        }

        if (!saved) {
            // first visit: hide the tray and start with the Ultimate roster
            setTrayCollapsed(true);
            await trayReady;
            if (!hasImages() && trayItems.length) await applyCssPreset("ultimate");
            restoreDone = true;
            status("Your roster is saved automatically in this browser.");
            if (hasImages()) scheduleSave();
            return;
        }

        try {
            status("Restoring your last roster...");
            const result = await applyState(saved);

            let text = describe(result, "Restored your last roster");
            if (touchedEarly) text += " It replaced changes made while it was loading.";
            status(text);
        } catch (error) {
            console.error(error);
            status("Could not restore your saved roster.");
        } finally {
            restoreDone = true;
        }
    }


    async function downloadProject() {
        const state = capture();
        let newcomerRows = [];
        try {
            newcomerRows = await listNewcomers();
        } catch (error) {
            console.warn("Can't read saved newcomers:", error);
        }

        if (state.slots.every((slot) => slot.kind === "empty") && !newcomerRows.length) {
            alert("Add some icons first. There is nothing to save yet.");
            return;
        }

        saveButton.disabled = true;
        try {
            const newcomers = [];
            for (const row of newcomerRows) {
                newcomers.push({ filename: row.filename, data: await blobToDataUrl(row.blob) });
            }

            const slots = [];
            for (const slot of state.slots) {
                if (slot.kind === "upload") {
                    const { blob, ...rest } = slot;
                    slots.push({ ...rest, data: await blobToDataUrl(blob) });
                } else {
                    slots.push(slot);
                }
            }

            const project = {
                app: APP_ID,
                version: 2,
                savedAt: new Date().toISOString(),
                cols: state.cols,
                rows: state.rows,
                customRows: state.customRows,
                globalBg: state.globalBg,
                newcomers,
                slots
            };

            saveBlob(new Blob([JSON.stringify(project)], { type: "application/json" }),
                "smash-roster-project.json");
            status(`Project file saved at ${clock()}.`);
        } catch (error) {
            console.error(error);
            alert("Could not save the project file.");
        } finally {
            saveButton.disabled = false;
        }
    }

    async function parseProject(text) {
        const project = JSON.parse(text);
        if (project?.app !== APP_ID || !Array.isArray(project.slots)) {
            throw new Error("Not a roster project file");
        }

        project.slots = await Promise.all(project.slots.map(async (slot) => {
            if (slot?.kind === "upload" && typeof slot.data === "string") {
                return { ...slot, blob: await dataUrlToBlob(slot.data) };
            }
            return slot;
        }));

        // older project files have no newcomers, which is fine
        const listed = Array.isArray(project.newcomers) ? project.newcomers.slice(0, MAX_NEWCOMERS) : [];
        const newcomers = await Promise.all(listed.map(async (entry) => {
            if (typeof entry?.filename !== "string" || typeof entry.data !== "string") return null;
            try {
                return { filename: entry.filename.slice(0, 200), blob: await dataUrlToBlob(entry.data) };
            } catch {
                return null;
            }
        }));
        project.newcomers = newcomers.filter(Boolean);
        return project;
    }

    async function loadProjectFile(file) {
        let project;
        try {
            project = await parseProject(await file.text());
            cleanState(project);
        } catch (error) {
            console.error(error);
            alert("That file is not a roster project this page can open.");
            return;
        }

        if (hasImages() && !confirm("Replace the current grid with the roster in this file?")) return;

        try {
            let added = 0;
            try {
                added = await importNewcomers(project.newcomers);
            } catch (error) {
                console.warn("Could not import newcomers:", error);
            }

            const result = await applyState(project);
            result.newcomers = added;
            status(describe(result, "Loaded project file"));
            restoreDone = true;
            scheduleSave();
        } catch (error) {
            console.error(error);
            alert("Something went wrong while loading that project file.");
        }
    }

    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.hidden = true;
    document.body.appendChild(picker);

    picker.addEventListener("change", () => {
        const file = picker.files[0];
        picker.value = "";
        if (file) loadProjectFile(file);
    });

    saveButton.addEventListener("click", downloadProject);
    loadButton.addEventListener("click", () => picker.click());

    restoreOnLoad();
})();