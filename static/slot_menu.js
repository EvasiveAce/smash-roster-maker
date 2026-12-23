// small menu for the selected slot: Echo, background, remove
// an empty slot (touch screens only) gets upload and delete instead
// opened by tapping a slot on touch screens, or by the round color dot on desktop
(function () {
    const menu = document.getElementById("slotMenu");
    const echoButton = document.getElementById("menuEcho");
    const removeButton = document.getElementById("menuRemove");
    const uploadButton = document.getElementById("menuUpload");
    const modeBar = document.getElementById("menuMode");
    const colors = document.getElementById("menuColors");
    const color1 = document.getElementById("menuC1");
    const color2 = document.getElementById("menuC2");
    const angle = document.getElementById("menuAngle");
    const defaultButton = document.getElementById("menuModeDefault");

    let cell = null;

    function sync() {
        const empty = cell.classList.contains("empty");
        menu.classList.toggle("for-empty", empty);
        removeButton.textContent = empty ? "Delete slot" : "Remove";
        if (empty) return;

        echoButton.classList.toggle("active", isEcho(cell));

        // with no background of its own the pickers keep their last colors, so switching modes doesn't reset them
        const own = getBg(cell);
        if (own && own.type !== "none") {
            color1.value = own.c1;
            if (own.type === "gradient") {
                color2.value = own.c2;
                angle.value = String(own.angle);
            }
        }

        // "Default" (follow the all-slots background) only exists while one is set
        const globalOn = Boolean(getGlobalBg());
        defaultButton.hidden = !globalOn;

        const mode = own ? own.type : (globalOn ? "default" : "none");
        modeBar.querySelectorAll("button").forEach((button) => {
            button.classList.toggle("active", button.dataset.mode === mode);
        });
        colors.hidden = mode !== "solid" && mode !== "gradient";
        color2.hidden = mode !== "gradient";
        angle.hidden = mode !== "gradient";
    }

    // above the slot if there's room, otherwise below. never under the tray
    function place() {
        const rect = cell.getBoundingClientRect();
        const dock = document.getElementById("trayDock");
        const limit = dock ? dock.getBoundingClientRect().top : window.innerHeight;
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;

        let top = rect.top - h - 8;
        if (top < 8) top = rect.bottom + 8;
        top = Math.max(8, Math.min(top, limit - h - 8));

        const left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left + rect.width / 2 - w / 2));

        menu.style.left = left + "px";
        menu.style.top = top + "px";
    }

    function commit(mode) {
        if (mode === "solid") {
            setBg(cell, { type: "solid", c1: color1.value });
        } else if (mode === "gradient") {
            setBg(cell, { type: "gradient", c1: color1.value, c2: color2.value, angle: Number(angle.value) });
        } else if (mode === "none") {
            setBg(cell, { type: "none" });
        } else {
            setBg(cell, null); // default: follow the all-slots background
        }
    }

    document.addEventListener("cell-selected", (event) => {
        cell = event.detail;
        if (!cell) {
            menu.hidden = true;
            return;
        }
        menu.hidden = false;
        sync();
        place();
    });

    document.addEventListener("global-bg-changed", () => {
        if (cell) sync();
    });

    echoButton.addEventListener("click", () => {
        setEcho(cell, !isEcho(cell));
        sync();
    });

    modeBar.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-mode]");
        if (!button) return;
        commit(button.dataset.mode);
        sync();
        place();
    });

    // no sync() while a color is being picked, so the open picker isn't disturbed
    [color1, color2, angle].forEach((control) => {
        control.addEventListener("input", () => {
            const type = getBg(cell)?.type;
            if (type === "solid" || type === "gradient") commit(type);
        });
    });

    uploadButton.addEventListener("click", () => {
        const target = cell;
        selectCell(null);
        fillTarget = target;
        fileInput.click();
    });

    removeButton.addEventListener("click", () => {
        const target = cell;
        selectCell(null);
        target.querySelector(".remove-btn")?.click();
    });

    // the menu is fixed to the screen, so close it instead of letting it drift off its slot
    window.addEventListener("scroll", () => {
        if (cell) selectCell(null);
    }, { passive: true });

    document.querySelector(".stage").addEventListener("scroll", () => {
        if (cell) selectCell(null);
    }, { passive: true });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && cell) selectCell(null);
    });
})();