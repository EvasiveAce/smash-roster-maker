const ICON_W = 164;
const ICON_H = 134;
const BORDER = 9;
const INNER_W = ICON_W - 2 * BORDER;
const INNER_H = ICON_H - 2 * BORDER;

// preview canvas is 4x so it looks smooth
const SUPERSAMPLE = 4;

const LABEL = {
    size: 20,
    baselineGap: 5,
    maxWidth: ICON_W - 2 * BORDER - 8,
    minSize: 8,
    outline: 0.22
};

const $ = (id) => document.getElementById(id);

const stage = $("stage");
const view = $("view");
const fileInput = $("file");
const removeBtn = $("removeBtn");
const fitBtn = $("fitBtn");
const fillBtn = $("fillBtn");
const flipBtn = $("flipBtn");
const zoomInput = $("zoom");
const zoomValue = $("zoomValue");
const nameInput = $("name");
const showLabelInput = $("showLabel");
const capsInput = $("caps");
const sizeInput = $("labelSize");
const sizeValue = $("sizeValue");
const liftInput = $("labelLift");
const liftValue = $("liftValue");
const fontSelect = $("labelFont");
const resetSizeBtn = $("resetSize");
const resetLiftBtn = $("resetLift");
const statusEl = $("status");

view.width = ICON_W * SUPERSAMPLE;
view.height = ICON_H * SUPERSAMPLE;
const viewCtx = view.getContext("2d");

const state = { img: null, url: null, x: ICON_W / 2, y: ICON_H / 2, scale: 1, flip: false };

let frame = null;

// every font here is free for commercial use (SIL Open Font License) and is
// loaded by the Google Fonts link in icon-maker.html.
// scale evens out how big each font looks at the same point size
const FONTS = [
    { name: "Montserrat Black", family: "Montserrat", weight: 900, scale: 1 },
    { name: "Archivo Black", family: "Archivo Black", weight: 400, scale: 1 },
    { name: "Anton", family: "Anton", weight: 400, scale: 1.12 },
    { name: "Bebas Neue", family: "Bebas Neue", weight: 400, scale: 1.2 },
    { name: "Oswald Bold", family: "Oswald", weight: 700, scale: 1.1 },
    { name: "Russo One", family: "Russo One", weight: 400, scale: 1 },
    { name: "Fredoka Bold", family: "Fredoka", weight: 700, scale: 1 },
    { name: "Bangers", family: "Bangers", weight: 400, scale: 1.1 },
    { name: "Press Start 2P", family: "Press Start 2P", weight: 400, scale: 0.7 }
];

FONTS.forEach((font, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = font.name;
    fontSelect.appendChild(option);
});

const currentFont = () => FONTS[Number(fontSelect.value)] || FONTS[0];


function labelFont(size) {
    const font = currentFont();
    return `${font.weight} ${size}px "${font.family}", Arial, sans-serif`;
}

// a web font draws as a fallback until it has loaded, so wait for it
function ensureFont() {
    const font = currentFont();
    const spec = `${font.weight} 20px "${font.family}"`;
    const sample = (nameInput.value + "ABCabc").toUpperCase() + nameInput.value;
    return document.fonts.load(spec, sample).catch(() => {});
}

function drawFrame(ctx) {
    if (frame) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(frame, 0, 0, ICON_W, ICON_H);
        ctx.imageSmoothingEnabled = true;
        return;
    }
    // plain border till EmptyIcon.png loads
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, ICON_W, BORDER);
    ctx.fillRect(0, ICON_H - BORDER, ICON_W, BORDER);
    ctx.fillRect(0, 0, BORDER, ICON_H);
    ctx.fillRect(ICON_W - BORDER, 0, BORDER, ICON_H);
}

function drawLabel(ctx) {
    let text = nameInput.value.trim();
    if (!showLabelInput.checked || !text) return;
    if (capsInput.checked) text = text.toUpperCase();

    let size = LABEL.size * currentFont().scale * sizeInput.value / 100;
    ctx.font = labelFont(size);

    const width = ctx.measureText(text).width;
    if (width > LABEL.maxWidth) {
        size = Math.max(LABEL.minSize, size * LABEL.maxWidth / width);
        ctx.font = labelFont(size);
    }

    const y = ICON_H - BORDER - LABEL.baselineGap - Number(liftInput.value);

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, size * LABEL.outline);
    ctx.strokeStyle = "#000";
    ctx.fillStyle = "#fff";
    ctx.strokeText(text, ICON_W / 2, y);
    ctx.fillText(text, ICON_W / 2, y);
}

// k = scale (4 for the preview)
function drawIcon(ctx, k) {
    ctx.save();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, ICON_W, ICON_H);

    if (state.img) {
        const w = state.img.naturalWidth * state.scale;
        const h = state.img.naturalHeight * state.scale;

        ctx.save();
        ctx.imageSmoothingQuality = "high";
        ctx.translate(state.x, state.y);
        if (state.flip) ctx.scale(-1, 1);
        ctx.drawImage(state.img, -w / 2, -h / 2, w, h);
        ctx.restore();
    }

    drawFrame(ctx);
    drawLabel(ctx);
    ctx.restore();
}

let redrawQueued = false;

function redraw() {
    if (redrawQueued) return;
    redrawQueued = true;
    requestAnimationFrame(() => {
        redrawQueued = false;
        drawIcon(viewCtx, SUPERSAMPLE);
    });
}


function fitScale(mode) {
    const w = state.img.naturalWidth;
    const h = state.img.naturalHeight;
    return mode === "cover"
        ? Math.max(INNER_W / w, INNER_H / h)
        : Math.min(INNER_W / w, INNER_H / h);
}

// slider says 100% when the whole picture fits
function baseScale() {
    return state.img ? fitScale("contain") : 1;
}

function syncZoom() {
    const percent = Math.round(state.scale / baseScale() * 100);
    zoomInput.value = percent;
    zoomValue.textContent = percent + "%";
}

// zoom around a point so it stays under the cursor
function zoomAbout(newScale, px, py) {
    if (!state.img) return;

    newScale = Math.max(baseScale() * 0.1, Math.min(baseScale() * 8, newScale));
    const ratio = newScale / state.scale;

    state.x = px + (state.x - px) * ratio;
    state.y = py + (state.y - py) * ratio;
    state.scale = newScale;

    syncZoom();
    redraw();
}

function setFit(mode) {
    if (!state.img) return;
    state.scale = fitScale(mode);
    state.x = ICON_W / 2;
    state.y = ICON_H / 2;
    syncZoom();
    redraw();
}

function enableImageControls(on) {
    [removeBtn, fitBtn, fillBtn, flipBtn, zoomInput].forEach((control) => {
        control.disabled = !on;
    });
}

function removeImage() {
    if (state.url) URL.revokeObjectURL(state.url);
    state.img = null;
    state.url = null;
    state.flip = false;

    flipBtn.classList.remove("on");
    stage.classList.remove("has-image");
    enableImageControls(false);
    zoomInput.value = 100;
    zoomValue.textContent = "100%";
    redraw();
}

function loadImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
        alert("Please choose an image file (PNG, JPG, WebP...).");
        return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
        if (state.url) URL.revokeObjectURL(state.url);
        state.img = img;
        state.url = url;
        state.flip = false;

        flipBtn.classList.remove("on");
        stage.classList.add("has-image");
        enableImageControls(true);
        setFit("contain");
    };
    img.onerror = () => {
        URL.revokeObjectURL(url);
        alert("That image could not be opened.");
    };
    img.src = url;
}

$("chooseBtn").addEventListener("click", () => fileInput.click());
removeBtn.addEventListener("click", removeImage);

fileInput.addEventListener("change", () => {
    loadImageFile(fileInput.files[0]);
    fileInput.value = "";
});

stage.addEventListener("click", () => {
    if (!state.img) fileInput.click();
});

stage.addEventListener("dragover", (event) => {
    event.preventDefault();
    stage.classList.add("over");
});
stage.addEventListener("dragleave", () => stage.classList.remove("over"));
stage.addEventListener("drop", (event) => {
    event.preventDefault();
    stage.classList.remove("over");
    loadImageFile(event.dataTransfer.files[0]);
});

window.addEventListener("paste", (event) => {
    const image = Array.from(event.clipboardData?.files || [])
        .find((file) => file.type.startsWith("image/"));
    if (image) {
        event.preventDefault();
        loadImageFile(image);
    }
});


// one finger (or the mouse) moves the picture, two fingers pinch to zoom
const pointers = new Map(); // pointerId -> { x, y }

stage.addEventListener("pointerdown", (event) => {
    if (!state.img || (event.pointerType === "mouse" && event.button !== 0)) return;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stage.classList.add("dragging");
});

stage.addEventListener("pointermove", (event) => {
    const point = pointers.get(event.pointerId);
    if (!point) return;

    const rect = view.getBoundingClientRect();
    const kx = ICON_W / rect.width;
    const ky = ICON_H / rect.height;

    if (pointers.size >= 2) {
        const [a, b] = Array.from(pointers.values());
        const beforeDist = Math.hypot(a.x - b.x, a.y - b.y);
        const beforeX = (a.x + b.x) / 2;
        const beforeY = (a.y + b.y) / 2;

        point.x = event.clientX;
        point.y = event.clientY;

        const afterDist = Math.hypot(a.x - b.x, a.y - b.y);
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;

        // follow the midpoint, then zoom around it
        state.x += (midX - beforeX) * kx;
        state.y += (midY - beforeY) * ky;
        if (beforeDist > 0) {
            zoomAbout(state.scale * afterDist / beforeDist, (midX - rect.left) * kx, (midY - rect.top) * ky);
            return;
        }
    } else {
        state.x += (event.clientX - point.x) * kx;
        state.y += (event.clientY - point.y) * ky;
        point.x = event.clientX;
        point.y = event.clientY;
    }
    redraw();
});

function stopDragging(event) {
    pointers.delete(event.pointerId);
    if (!pointers.size) stage.classList.remove("dragging");
}
stage.addEventListener("pointerup", stopDragging);
stage.addEventListener("pointercancel", stopDragging);

stage.addEventListener("wheel", (event) => {
    if (!state.img) return;
    event.preventDefault();

    const rect = view.getBoundingClientRect();
    const px = (event.clientX - rect.left) * ICON_W / rect.width;
    const py = (event.clientY - rect.top) * ICON_H / rect.height;
    zoomAbout(state.scale * Math.exp(-event.deltaY * 0.0015), px, py);
}, { passive: false });


// arrow keys nudge the picture 1 icon pixel, Shift makes it 10
const NUDGE = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1]
};

window.addEventListener("keydown", (event) => {
    const move = NUDGE[event.key];
    if (!move || !state.img) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    // leave arrows alone in the name box, sliders and font list
    if (event.target.matches("input:not([type=checkbox]), select, textarea")) return;

    event.preventDefault(); // stop the page scrolling
    const step = event.shiftKey ? 10 : 1;
    state.x += move[0] * step;
    state.y += move[1] * step;
    redraw();
});


zoomInput.addEventListener("input", () => {
    zoomAbout(baseScale() * zoomInput.value / 100, ICON_W / 2, ICON_H / 2);
});

fitBtn.addEventListener("click", () => setFit("contain"));
fillBtn.addEventListener("click", () => setFit("cover"));

flipBtn.addEventListener("click", () => {
    state.flip = !state.flip;
    flipBtn.classList.toggle("on", state.flip);
    redraw();
});

// reset buttons only light up when the slider has been moved
function syncResets() {
    resetSizeBtn.disabled = sizeInput.value === sizeInput.defaultValue;
    resetLiftBtn.disabled = liftInput.value === liftInput.defaultValue;
}

sizeInput.addEventListener("input", () => {
    sizeValue.textContent = sizeInput.value + "%";
    syncResets();
    redraw();
});

liftInput.addEventListener("input", () => {
    liftValue.textContent = liftInput.value;
    syncResets();
    redraw();
});

resetSizeBtn.addEventListener("click", () => {
    sizeInput.value = sizeInput.defaultValue;
    sizeInput.dispatchEvent(new Event("input"));
});

resetLiftBtn.addEventListener("click", () => {
    liftInput.value = liftInput.defaultValue;
    liftInput.dispatchEvent(new Event("input"));
});

// the typed name can need letters from a part of the font that hasn't loaded yet
nameInput.addEventListener("input", () => {
    redraw();
    ensureFont().then(redraw);
});

[showLabelInput, capsInput].forEach((control) => {
    control.addEventListener("input", redraw);
});

fontSelect.addEventListener("change", () => {
    redraw();
    ensureFont().then(redraw);
});

// a picture used at its real size (like a 146 x 116 one from Photoshop) is
// copied straight onto the icon, so it isn't enlarged and shrunk again

// main reason is previous photoshop images are now able to copy and port directly
// without quality loss, purely for my use
function renderActualSize() {
    const output = document.createElement("canvas");
    output.width = ICON_W;
    output.height = ICON_H;
    const ctx = output.getContext("2d");

    const w = state.img.naturalWidth;
    const h = state.img.naturalHeight;
    // whole pixels only, half pixels look blurry
    const left = Math.round(state.x - w / 2);
    const top = Math.round(state.y - h / 2);

    ctx.save();
    ctx.translate(left + w / 2, top + h / 2);
    if (state.flip) ctx.scale(-1, 1);
    ctx.drawImage(state.img, -w / 2, -h / 2);
    ctx.restore();

    drawFrame(ctx);

    // the name is still drawn at 4x and halved, same as other icons
    const label = document.createElement("canvas");
    label.width = view.width;
    label.height = view.height;
    const labelCtx = label.getContext("2d");
    labelCtx.scale(SUPERSAMPLE, SUPERSAMPLE);
    drawLabel(labelCtx);
    ctx.drawImage(shrink(label), 0, 0);

    return output;
}

// halve the 4x canvas until it's 164x134, looks sharper than one big shrink
function shrink(source) {
    let w = source.width;
    let h = source.height;

    while (w / 2 >= ICON_W) {
        w = Math.round(w / 2);
        h = Math.round(h / 2);

        const step = document.createElement("canvas");
        step.width = w;
        step.height = h;

        const ctx = step.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(source, 0, 0, w, h);
        source = step;
    }
    return source;
}

function renderOutputCanvas() {
    if (state.img && Math.abs(state.scale - 1) < 0.001) return renderActualSize();

    drawIcon(viewCtx, SUPERSAMPLE);
    return shrink(view);
}

async function iconBlob() {
    await ensureFont();
    return new Promise((resolve) => renderOutputCanvas().toBlob(resolve, "image/png"));
}

function iconFileName() {
    const name = nameInput.value.replace(/[\\/:*?"<>|]+/g, "").trim();
    return (name || "icon") + ".png";
}

$("download").addEventListener("click", async () => {
    const blob = await iconBlob();
    if (blob) saveBlob(blob, iconFileName());
    else alert("Could not create the PNG.");
});

$("sendNewcomer").addEventListener("click", async () => {
    const blob = await iconBlob();
    if (!blob) {
        alert("Could not create the PNG.");
        return;
    }

    try {
        await addNewcomer(iconFileName(), blob);
        statusEl.textContent = "Added to the Newcomers tab.";
    } catch (error) {
        console.error(error);
        statusEl.textContent = "This browser wouldn't let the page save it. Use Download instead.";
    }
});


const frameImage = new Image();
frameImage.onload = () => {
    frame = frameImage;
    redraw();
};
frameImage.src = "static/EmptyIcon.png";

ensureFont().then(redraw);
redraw();