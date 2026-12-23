const grid = document.getElementById("grid");
const fileInput = document.getElementById("file");
const exportButton = document.getElementById("export");

// icons are 164x134 and already have a 9px border, so tiles overlap by 9
// the preview is half size
const TILE_W = 164;
const TILE_H = 134;
const OVERLAP = 9;
const SCALE = 0.5;
const ECHO_URL = "static/Echo.png";
const DRAG_THRESHOLD = 6;
const LONG_PRESS = 300; // touch: hold this long before a drag starts, so scrolling still works
const TOUCH_LIFT = 36; // touch: draw the dragged icon above the finger
const EDGE_SCROLL = 48; // dragging this close to an edge scrolls the page
const EDGE_SPEED = 14;
const MIN_SCALE = 0.36; // phones: tiles never get smaller than this on their own, the grid scrolls instead
const ZOOM_STEP = 1.25;

const rootStyle = document.documentElement.style;
rootStyle.setProperty("--tile-w", TILE_W * SCALE + "px");
rootStyle.setProperty("--tile-h", TILE_H * SCALE + "px");
rootStyle.setProperty("--border-width", OVERLAP * SCALE + "px");

const items = new Map(); // id -> { file, url }
let nextId = 1;
let fillTarget = null;
let drag = null;
let suppressClick = false;
let gridScale = SCALE; // shrinks below SCALE when the grid is wider than the screen
let zoomScale = null; // phones: null = automatic, a number = the size picked with the zoom buttons
let layoutInfo = { widest: 1, rows: 1 };

// phones and tablets: keep tiles a usable size and let the grid scroll.
// desktop: shrink the whole grid so it fits on one screen
const scrollMode = window.matchMedia("(max-width: 700px), (pointer: coarse)");

// row sizes from a CSS preset, like [12, 12, 11, 11, 10]. null = just use cols
// gets reset when the slot count or the boxes change
let customRows = null;


// holds the page still while a finger is carrying an icon.
// preventDefault on touchmove isn't enough on every phone, so overflow is locked too
let pinned = null;

function lockScroll() {
    pinned = { x: window.scrollX, y: window.scrollY };
    document.documentElement.classList.add("drag-lock");
}

function unlockScroll() {
    pinned = null;
    document.documentElement.classList.remove("drag-lock");
}

window.addEventListener("scroll", () => {
    if (pinned) window.scrollTo(pinned.x, pinned.y);
});

function readInt(id, fallback) {
    const input = document.getElementById(id);
    let n = parseInt(input.value, 10);
    if (!Number.isFinite(n)) n = fallback;
    n = Math.max(1, Math.min(100, n));
    input.value = n;
    return n;
}

function isImage(file) {
    return file.type.startsWith("image/");
}

function hasFiles(event) {
    return Array.from(event.dataTransfer?.types || []).includes("Files");
}

function isEcho(cell) {
    return cell.dataset.echo === "1";
}

function hasImages() {
    return Array.from(grid.children).some((cell) => cell.classList.contains("filled"));
}

// no hover on touch screens, so a tap selects a slot and shows its buttons
const noHover = window.matchMedia("(hover: none)");

function selectCell(cell) {
    const was = cell?.classList.contains("selected");
    document.querySelectorAll(".cell.selected").forEach((other) => other.classList.remove("selected"));
    if (cell && !was) cell.classList.add("selected");

    // slot_menu.js shows the menu for the selected slot
    document.dispatchEvent(new CustomEvent("cell-selected", { detail: cell && !was ? cell : null }));
}


function rowLengths(count, cols) {
    if (customRows && customRows.reduce((a, b) => a + b, 0) === count) {
        return customRows;
    }
    customRows = null;
    const lengths = [];
    for (let left = count; left > 0; left -= cols) {
        lengths.push(Math.min(cols, left));
    }
    return lengths;
}

// zoom buttons win. otherwise desktop fits the whole grid in the room left on screen,
// and phones fit the width but never go below MIN_SCALE, so a big grid scrolls instead of getting tiny
function fitScale(widest, rows) {
    const stage = document.querySelector(".stage");
    if (stage.clientWidth <= 0) return SCALE;
    const fullW = (widest - 1) * (TILE_W - OVERLAP) + TILE_W;
    const fullH = (rows - 1) * (TILE_H - OVERLAP) + TILE_H;

    if (zoomScale) return zoomScale;
    if (scrollMode.matches) {
        return Math.max(MIN_SCALE, Math.min(SCALE, stage.clientWidth / fullW));
    }

    // measured from the window, not from the stage, so it does not depend on the page's own
    // layout and the answer is the same whether the grid is empty, small or huge
    const dock = document.getElementById("trayDock");
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const room = Math.max(120, window.innerHeight - top - (dock ? dock.offsetHeight : 0) - 12);
    return Math.max(0.05, Math.min(SCALE, stage.clientWidth / fullW, room / fullH));
}

function applyLayout() {
    const cells = Array.from(grid.children);
    const lengths = rowLengths(cells.length, readInt("cols", 20));
    const widest = Math.max(1, ...lengths);

    layoutInfo = { widest, rows: Math.max(1, lengths.length) };
    gridScale = fitScale(widest, layoutInfo.rows);
    const w = TILE_W * gridScale;
    const h = TILE_H * gridScale;
    // too narrow for the Echo and X hover buttons side by side, so the slot menu takes over
    document.body.classList.toggle("small-tiles", w < 70);
    const stepX = (TILE_W - OVERLAP) * gridScale;
    const stepY = (TILE_H - OVERLAP) * gridScale;

    // the grid gets its own tile size, the tray keeps the normal one
    grid.style.setProperty("--tile-w", w + "px");
    grid.style.setProperty("--tile-h", h + "px");
    grid.style.setProperty("--border-width", OVERLAP * gridScale + "px");

    // center each row under the widest one
    let i = 0;
    lengths.forEach((length, row) => {
        const shift = (widest - length) * stepX / 2;
        for (let col = 0; col < length; col++, i++) {
            const cell = cells[i];
            cell.style.left = col * stepX + shift + "px";
            cell.style.top = row * stepY + "px";
            // filled on top of empty, later on top of earlier
            cell.style.zIndex = cell.classList.contains("filled") ? 10000 + i : i + 1;
        }
    });

    grid.style.width = (widest - 1) * stepX + w + "px";
    grid.style.height = (lengths.length - 1) * stepY + h + "px";
}

function growRows() {
    const needed = Math.ceil(grid.children.length / readInt("cols", 20));
    const rows = document.getElementById("rows");
    if (needed > (parseInt(rows.value, 10) || 10)) rows.value = needed;
}

function shrinkRows() {
    const needed = Math.max(1, Math.ceil(grid.children.length / readInt("cols", 20)));
    document.getElementById("rows").value = needed;
    applyLayout();
}

// live = the person is still typing, so only act on a complete, valid number
// and never rewrite what is in the box
function resizeGrid(live) {
    if (live === true) {
        for (const id of ["cols", "rows"]) {
            const n = Number(document.getElementById(id).value.trim());
            if (!Number.isInteger(n) || n < 1 || n > 100) return;
        }
    }
    customRows = null;
    const cols = readInt("cols", 20);
    const wanted = cols * readInt("rows", 10);

    while (grid.children.length > wanted) {
        // don't delete a filled slot just because rows got smaller
        if (grid.lastElementChild.classList.contains("filled")) {
            document.getElementById("rows").value = Math.ceil(grid.children.length / cols);
            break;
        }
        grid.lastElementChild.remove();
    }
    while (grid.children.length < wanted) {
        grid.appendChild(makeEmptyCell());
    }
    applyLayout();
}


function makeRemoveButton(title, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "remove-btn";
    button.textContent = "×";
    button.title = title;
    button.addEventListener("click", (event) => {
        event.stopPropagation();
        action();
    });
    return button;
}

function setEcho(cell, on) {
    const tile = cell.querySelector(".tile");
    if (!tile) return;

    let overlay = tile.querySelector(".echo-overlay");
    if (on && !overlay) {
        overlay = document.createElement("img");
        overlay.className = "echo-overlay";
        overlay.alt = "Echo";
        overlay.draggable = false;
        overlay.src = ECHO_URL;
        tile.appendChild(overlay);
    } else if (!on && overlay) {
        overlay.remove();
    }

    if (on) cell.dataset.echo = "1";
    else delete cell.dataset.echo;

    const button = cell.querySelector(".echo-btn");
    if (button) {
        button.classList.toggle("active", on);
        button.title = on ? "Marked as Echo, click to unmark" : "Mark as Echo fighter";
    }
}

// per-slot background: nothing (null), a solid color, or a two-color gradient.
// it shows through the transparent parts of the icon
const BG_ANGLES = [180, 90, 135, 45]; // css angles: down, right, diagonal down, diagonal up
const HEX = /^#[0-9a-f]{6}$/i;

// also used on saved files, which are untrusted. a plain "#rrggbb" is an older save
function cleanBg(raw) {
    if (typeof raw === "string") raw = HEX.test(raw) ? { type: "solid", c1: raw } : null;
    if (!raw || typeof raw !== "object") return null;

    const hex = (value, fallback) =>
        typeof value === "string" && HEX.test(value) ? value.toLowerCase() : fallback;

    if (raw.type === "none") return { type: "none" }; // this slot opts out of the "all slots" background
    if (raw.type === "solid") return { type: "solid", c1: hex(raw.c1, "#2a6fdb") };
    if (raw.type === "gradient") {
        const angle = Number(raw.angle);
        return {
            type: "gradient",
            c1: hex(raw.c1, "#2a6fdb"),
            c2: hex(raw.c2, "#8e2de2"),
            angle: BG_ANGLES.includes(angle) ? angle : 180
        };
    }
    return null;
}

function bgCss(bg) {
    if (!bg || bg.type === "none") return "";
    if (bg.type === "solid") return bg.c1;
    return `linear-gradient(${bg.angle}deg, ${bg.c1}, ${bg.c2})`;
}

function getBg(cell) {
    try {
        return cleanBg(JSON.parse(cell.dataset.bg));
    } catch {
        return null;
    }
}

// a slot's own setting: null = follow the "all slots" background,
// { type: "none" } = no background even when "all slots" has one, or a solid / gradient of its own
function setBg(cell, raw) {
    if (!cell.querySelector(".tile")) return;

    const bg = cleanBg(raw);
    if (bg) cell.dataset.bg = JSON.stringify(bg);
    else delete cell.dataset.bg;

    refreshBg(cell);
}

// background for every slot that doesn't have its own. null = off
let globalBg = null;

function getGlobalBg() {
    return globalBg;
}

// what is actually shown behind a slot: its own, else the "all slots" one
function effectiveBg(cell) {
    const own = getBg(cell);
    if (own) return own.type === "none" ? null : own;
    return globalBg;
}

function refreshBg(cell) {
    if (!cell.classList.contains("filled")) return;
    const tile = cell.querySelector(".tile");
    if (!tile) return;

    const css = bgCss(effectiveBg(cell));
    tile.style.background = css;
    const dot = cell.querySelector(".bg-btn");
    if (dot) dot.style.background = css;
}

function setGlobalBg(raw) {
    const bg = cleanBg(raw);
    globalBg = bg && bg.type !== "none" ? bg : null;
    Array.from(grid.children).forEach(refreshBg);
    document.dispatchEvent(new CustomEvent("global-bg-changed"));
}

// same maths as css linear-gradient(<angle>deg, ...), for the PNG export
function paintBg(ctx, bg, x, y, w, h) {
    if (!bg || bg.type === "none") return;
    if (bg.type === "solid") {
        ctx.fillStyle = bg.c1;
    } else {
        const rad = bg.angle * Math.PI / 180;
        const dx = Math.sin(rad);
        const dy = -Math.cos(rad);
        const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
        const gradient = ctx.createLinearGradient(
            x + w / 2 - dx * half, y + h / 2 - dy * half,
            x + w / 2 + dx * half, y + h / 2 + dy * half
        );
        gradient.addColorStop(0, bg.c1);
        gradient.addColorStop(1, bg.c2);
        ctx.fillStyle = gradient;
    }
    ctx.fillRect(x, y, w, h);
}

function makeBgButton(cell) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "bg-btn";
    button.title = "Background color";
    button.addEventListener("click", (event) => {
        event.stopPropagation();
        selectCell(cell);
    });
    return button;
}

function makeEchoButton(cell) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "echo-btn";
    button.textContent = "Echo";
    button.title = "Mark as Echo fighter";
    button.addEventListener("click", (event) => {
        event.stopPropagation();
        setEcho(cell, !isEcho(cell));
    });
    return button;
}

function addFileDropHandlers(cell) {
    cell.addEventListener("dragover", (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        cell.classList.add("file-over");
    });

    cell.addEventListener("dragleave", () => cell.classList.remove("file-over"));

    cell.addEventListener("drop", (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        cell.classList.remove("file-over");
        addFiles(event.dataTransfer.files, cell);
    });
}

function makeEmptyCell() {
    const cell = document.createElement("div");
    cell.className = "cell empty";
    cell.title = "Click to upload an image";

    const tile = document.createElement("div");
    tile.className = "tile";
    cell.appendChild(tile);

    cell.addEventListener("click", () => {
        // touch: tapping opens the menu (upload / delete slot). mouse: straight to the picker
        if (noHover.matches) {
            selectCell(cell);
            return;
        }
        fillTarget = cell;
        fileInput.click();
    });

    cell.appendChild(makeRemoveButton("Delete this empty slot", () => {
        cell.remove();
        shrinkRows();
    }));

    addFileDropHandlers(cell);
    return cell;
}

function makeFilledCell(file) {
    const id = nextId++;
    const url = URL.createObjectURL(file);
    items.set(id, { file, url });

    const cell = document.createElement("div");
    cell.className = "cell filled";
    cell.dataset.id = id;
    cell.title = "Click for background options. Hold and drag onto another slot to swap, or drop an image to replace";

    const tile = document.createElement("div");
    tile.className = "tile";

    const img = document.createElement("img");
    img.alt = file.name;
    img.draggable = false;
    img.src = url;

    tile.appendChild(img);
    tile.appendChild(makeEchoButton(cell));
    tile.appendChild(makeBgButton(cell));
    tile.appendChild(makeRemoveButton("Remove image but keep the slot", () => {
        URL.revokeObjectURL(url);
        items.delete(id);
        cell.replaceWith(makeEmptyCell());
        applyLayout();
    }));
    cell.appendChild(tile);
    refreshBg(cell);

    // click (or tap) opens the background menu. a drag swaps instead, and its click is suppressed
    cell.addEventListener("click", () => selectCell(cell));

    addFileDropHandlers(cell);
    return cell;
}

// next empty cell after index, wraps around. -1 starts from the top
function findEmptyAfter(index) {
    const cells = Array.from(grid.children);
    for (let step = 1; step <= cells.length; step++) {
        const cell = cells[(index + step) % cells.length];
        if (cell.classList.contains("empty")) return cell;
    }
    return null;
}

function replaceCellWithFile(cell, file) {
    const oldId = Number(cell.dataset.id);
    const old = items.get(oldId);
    if (old) {
        URL.revokeObjectURL(old.url);
        items.delete(oldId);
    }
    const next = makeFilledCell(file);
    cell.replaceWith(next);
    return next;
}

// first file goes in preferredCell, the rest fill empties after it,
// then new slots get added on the end
function addFiles(fileList, preferredCell = null) {
    const files = Array.from(fileList).filter(isImage);
    let from = -1;

    files.forEach((file, n) => {
        const target = n === 0 && preferredCell?.isConnected
            ? preferredCell
            : findEmptyAfter(from);

        let cell;
        if (target) {
            cell = replaceCellWithFile(target, file);
        } else {
            cell = makeFilledCell(file);
            grid.appendChild(cell);
        }
        from = Array.from(grid.children).indexOf(cell);
    });

    if (files.length) {
        growRows();
        applyLayout();
    }
}

function clearGrid() {
    for (const item of items.values()) URL.revokeObjectURL(item.url);
    items.clear();

    Array.from(grid.children).forEach((cell) => {
        if (cell.classList.contains("filled")) cell.replaceWith(makeEmptyCell());
    });
    applyLayout();
}


function swapCells(a, b) {
    const cells = Array.from(grid.children);
    const i = cells.indexOf(a);
    const j = cells.indexOf(b);
    if (i < 0 || j < 0) return;

    [cells[i], cells[j]] = [cells[j], cells[i]];
    cells.forEach((cell) => grid.appendChild(cell));
}

function slotAtPoint(x, y) {
    const cell = document.elementFromPoint(x, y)?.closest(".cell");
    if (!cell || !grid.contains(cell) || cell === drag.cell) return null;
    return cell;
}

function createDragGhost(cell, rect) {
    const ghost = cell.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.style.cssText = "";
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    document.body.appendChild(ghost);
    return ghost;
}

// keeps scrolling while a drag is held near an edge, otherwise far slots can't be reached on a phone
let scrollVec = { x: 0, y: 0 };
let scrollFrame = 0;
let lastPoint = null;

function stopAutoScroll() {
    scrollVec = { x: 0, y: 0 };
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
}

function autoScrollTick() {
    if (!scrollVec.x && !scrollVec.y) {
        scrollFrame = 0;
        return;
    }
    document.querySelector(".stage").scrollLeft += scrollVec.x * EDGE_SPEED;
    // a held finger pins the page in place, so move the pin along with the scroll
    if (pinned) pinned = { x: window.scrollX, y: window.scrollY + scrollVec.y * EDGE_SPEED };
    window.scrollBy(0, scrollVec.y * EDGE_SPEED);

    // the pointer didn't move but the slot under it did, so re-aim the highlight
    if (lastPoint) document.dispatchEvent(new PointerEvent("pointermove", { ...lastPoint, bubbles: true }));
    scrollFrame = requestAnimationFrame(autoScrollTick);
}

function updateAutoScroll(event) {
    lastPoint = {
        clientX: event.clientX,
        clientY: event.clientY,
        pointerId: event.pointerId,
        pointerType: event.pointerType
    };

    // a finger drag only auto-scrolls when the grid is bigger than the screen (phones and tablets)
    if (event.pointerType !== "mouse" && !scrollMode.matches) {
        scrollVec = { x: 0, y: 0 };
        return;
    }

    const dock = document.getElementById("trayDock");
    const dockTop = dock ? dock.getBoundingClientRect().top : window.innerHeight;
    const stageBox = document.querySelector(".stage").getBoundingClientRect();

    let x = 0;
    let y = 0;
    // over the tray itself never scrolls
    if (event.clientY < dockTop) {
        if (event.clientX < stageBox.left + EDGE_SCROLL) x = -1;
        else if (event.clientX > Math.min(stageBox.right, window.innerWidth) - EDGE_SCROLL) x = 1;

        if (event.clientY < EDGE_SCROLL) y = -1;
        else if (event.clientY > dockTop - EDGE_SCROLL) y = 1;
    }

    scrollVec = { x, y };
    if ((x || y) && !scrollFrame) scrollFrame = requestAnimationFrame(autoScrollTick);
}

function endDrag() {
    if (!drag) return;
    clearTimeout(drag.holdTimer);
    stopAutoScroll();
    drag.ghost?.remove();
    drag.cell.classList.remove("drag-source", "lifted");
    unlockScroll();
    drag.target?.classList.remove("drop-target");
    document.body.classList.remove("is-dragging");
    drag = null;
}

grid.addEventListener("pointerdown", (event) => {
    // one drag at a time, a second finger is ignored
    if (drag || trayDrag || event.button !== 0 || event.target.closest("button")) return;

    const cell = event.target.closest(".cell");
    if (!cell) return;

    const touch = event.pointerType !== "mouse";
    drag = {
        cell,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        offsetX: 0,
        offsetY: 0,
        touch,
        armed: !touch, // touch has to be held first, so a swipe still scrolls the page
        holdTimer: null,
        active: false,
        ghost: null,
        target: null
    };

    if (touch) {
        const mine = drag;
        mine.holdTimer = setTimeout(() => {
            if (drag !== mine) return;
            mine.armed = true;
            mine.cell.classList.add("lifted");
            lockScroll();
            navigator.vibrate?.(15);
        }, LONG_PRESS);
    }
});

document.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;

    if (!drag.active) {
        const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
        const slop = drag.touch && !drag.armed ? 10 : DRAG_THRESHOLD;
        if (moved < slop) return;

        // finger moved before the hold finished, so this is a scroll
        if (!drag.armed) {
            endDrag();
            return;
        }

        drag.active = true;
        selectCell(null);
        const rect = drag.cell.getBoundingClientRect();
        drag.offsetX = drag.startX - rect.left;
        drag.offsetY = drag.startY - rect.top;
        drag.cell.classList.remove("lifted");
        drag.ghost = createDragGhost(drag.cell, rect);
        drag.cell.classList.add("drag-source");
        document.body.classList.add("is-dragging");
    }

    const lift = drag.touch ? TOUCH_LIFT : 0;
    drag.ghost.style.left = event.clientX - drag.offsetX + "px";
    drag.ghost.style.top = event.clientY - drag.offsetY - lift + "px";

    const target = slotAtPoint(event.clientX, event.clientY);
    if (target !== drag.target) {
        drag.target?.classList.remove("drop-target");
        target?.classList.add("drop-target");
        drag.target = target;
    }

    updateAutoScroll(event);
});

document.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;

    const { active, cell, target } = drag;
    endDrag();
    if (!active) return;

    // browser sends a click after a drag, ignore it or empty slots open the picker
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);

    if (target) {
        swapCells(cell, target);
        applyLayout();
    }
});

document.addEventListener("pointercancel", (event) => {
    if (drag && event.pointerId === drag.pointerId) endDrag();
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") endDrag();
});

document.addEventListener("click", (event) => {
    if (!suppressClick) return;
    event.stopPropagation();
    event.preventDefault();
    suppressClick = false;
}, true);

// tapping anywhere else hides the buttons on a selected slot
document.addEventListener("click", (event) => {
    const keep = noHover.matches ? ".cell, .slot-menu" : ".cell.filled, .slot-menu";
    if (!event.target.closest(keep)) selectCell(null);
});


for (let i = readInt("cols", 20) * readInt("rows", 10); i > 0; i--) {
    grid.appendChild(makeEmptyCell());
}
applyLayout();

fileInput.addEventListener("change", () => {
    const target = fillTarget;
    fillTarget = null;
    addFiles(fileInput.files, target);
    fileInput.value = "";
});

document.getElementById("addEmpty").addEventListener("click", () => {
    grid.appendChild(makeEmptyCell());
    growRows();
    applyLayout();
});

document.getElementById("clearAll").addEventListener("click", () => {
    if (hasImages() && confirm("Remove every image from the grid?")) clearGrid();
});

// the room for the grid changes with the window, the tray and the optional panels
new ResizeObserver(applyLayout).observe(document.querySelector(".stage"));

// update while typing (after a short pause) and on the spinner arrows, not only on Enter / blur
let resizeTimer = 0;
["cols", "rows"].forEach((id) => {
    const input = document.getElementById(id);
    input.addEventListener("input", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => resizeGrid(true), 400);
    });
    input.addEventListener("change", () => {
        clearTimeout(resizeTimer);
        resizeGrid();
    });
});

// zoom buttons (phones and tablets)
function zoomTo(next) {
    const stage = document.querySelector(".stage");
    const before = gridScale;
    zoomScale = next === null ? null : Math.max(0.1, Math.min(1, next));
    applyLayout();
    // keep the same part of the grid in view
    stage.scrollLeft = stage.scrollLeft * (gridScale / before);
}

document.getElementById("zoomIn").addEventListener("click", () => zoomTo(gridScale * ZOOM_STEP));
document.getElementById("zoomOut").addEventListener("click", () => zoomTo(gridScale / ZOOM_STEP));
document.getElementById("zoomFit").addEventListener("click", () => {
    // desktop: Fit goes back to automatic, which fits the whole grid on screen
    if (!scrollMode.matches) {
        zoomTo(null);
        return;
    }
    const stage = document.querySelector(".stage");
    const fullW = (layoutInfo.widest - 1) * (TILE_W - OVERLAP) + TILE_W;
    zoomTo(Math.min(SCALE, stage.clientWidth / fullW));
    stage.scrollLeft = 0;
});
scrollMode.addEventListener("change", () => {
    zoomScale = null;
    applyLayout();
});

// the tray is fixed to the bottom, so the page keeps that much room under the grid
const dockEl = document.getElementById("trayDock");
if (dockEl) {
    new ResizeObserver(() => {
        rootStyle.setProperty("--dock-h", dockEl.offsetHeight + "px");
        applyLayout();
    }).observe(dockEl);
}

// the room under the header changes when a panel opens or the window is resized
window.addEventListener("resize", applyLayout);
new ResizeObserver(applyLayout).observe(document.body);


function loadImage(url) {
    const img = new Image();
    img.src = url;
    return img.decode().then(() => img);
}

// same layout as the preview, just full size
async function exportPng() {
    if (!hasImages()) {
        alert("Add at least one image before exporting.");
        return;
    }

    exportButton.disabled = true;

    try {
        const cells = Array.from(grid.children);
        const bitmaps = await Promise.all(cells.map((cell) => {
            if (!cell.classList.contains("filled")) return null;
            return createImageBitmap(items.get(Number(cell.dataset.id)).file);
        }));

        // first image sets the tile size
        const { width: w, height: h } = bitmaps.find(Boolean);
        const stepX = w - Math.min(OVERLAP, w - 1);
        const stepY = h - Math.min(OVERLAP, h - 1);

        const lengths = rowLengths(cells.length, readInt("cols", 20));
        const widest = Math.max(...lengths);
        const echo = cells.some(isEcho) ? await loadImage(ECHO_URL) : null;

        const canvas = document.createElement("canvas");
        canvas.width = (widest - 1) * stepX + w;
        canvas.height = (lengths.length - 1) * stepY + h;
        const ctx = canvas.getContext("2d");

        let i = 0;
        lengths.forEach((length, row) => {
            const shift = Math.round((widest - length) * stepX / 2);
            for (let col = 0; col < length; col++, i++) {
                if (!bitmaps[i]) continue;
                const x = col * stepX + shift;
                const y = row * stepY;
                paintBg(ctx, effectiveBg(cells[i]), x, y, w, h);
                drawCover(ctx, bitmaps[i], x, y, w, h);
                if (isEcho(cells[i])) ctx.drawImage(echo, x, y, w, h);
            }
        });

        canvas.toBlob((blob) => {
            if (blob) saveBlob(blob, "smash-roster.png");
            else alert("The grid is too big for this browser to export.");
        }, "image/png");
    } catch (error) {
        console.error(error);
        alert("Could not export the grid.");
    } finally {
        exportButton.disabled = false;
    }
}

// fill the box, crop the overflow
function drawCover(ctx, bitmap, x, y, w, h) {
    const scale = Math.max(w / bitmap.width, h / bitmap.height);
    const sw = w / scale;
    const sh = h / scale;
    ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, x, y, w, h);
}

exportButton.addEventListener("click", exportPng);

// optional panels under the buttons (Load a CSS, Background), closed until asked for
document.querySelectorAll("[data-panel]").forEach((button) => {
    const panel = document.getElementById(button.dataset.panel);
    button.addEventListener("click", () => {
        panel.hidden = !panel.hidden;
        button.classList.toggle("on", !panel.hidden);
        button.setAttribute("aria-expanded", String(!panel.hidden));
    });
});