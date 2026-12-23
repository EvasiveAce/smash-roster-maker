// "Background for all slots" bar above the grid.
// a slot's own background (set from its menu) wins over this one
(function () {
    const modeBar = document.getElementById("allMode");
    const colors = document.getElementById("allColors");
    const color1 = document.getElementById("allC1");
    const color2 = document.getElementById("allC2");
    const angle = document.getElementById("allAngle");
    const clearButton = document.getElementById("allClear");

    let busy = false; // our own change, so the open color picker isn't reset

    function sync() {
        const bg = getGlobalBg();

        // with it off the pickers keep their last colors
        if (bg) {
            color1.value = bg.c1;
            if (bg.type === "gradient") {
                color2.value = bg.c2;
                angle.value = String(bg.angle);
            }
        }

        // the panel can be closed, so the button shows a dot while a background is on
        document.getElementById("toggleBg")?.classList.toggle("has-value", Boolean(bg));

        const mode = bg ? bg.type : "none";
        modeBar.querySelectorAll("button").forEach((button) => {
            button.classList.toggle("active", button.dataset.mode === mode);
        });
        colors.hidden = mode === "none";
        color2.hidden = mode !== "gradient";
        angle.hidden = mode !== "gradient";
    }

    function commit(mode) {
        busy = true;
        if (mode === "solid") {
            setGlobalBg({ type: "solid", c1: color1.value });
        } else if (mode === "gradient") {
            setGlobalBg({ type: "gradient", c1: color1.value, c2: color2.value, angle: Number(angle.value) });
        } else {
            setGlobalBg(null);
        }
        busy = false;
    }

    modeBar.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-mode]");
        if (!button) return;
        commit(button.dataset.mode);
        sync();
    });

    [color1, color2, angle].forEach((control) => {
        control.addEventListener("input", () => {
            const type = getGlobalBg()?.type;
            if (type) commit(type);
        });
    });

    // slots that have their own setting stop following the all-slots one
    function hasOverrides() {
        return Array.from(grid.children).some((cell) => cell.dataset.bg);
    }

    function syncClear() {
        clearButton.disabled = !hasOverrides();
    }

    clearButton.addEventListener("click", () => {
        Array.from(grid.children).forEach((cell) => {
            if (cell.dataset.bg) setBg(cell, null);
        });
        syncClear();
    });

    new MutationObserver(syncClear).observe(grid, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-bg"]
    });

    document.addEventListener("global-bg-changed", () => {
        if (!busy) sync();
    });

    sync();
    syncClear();
})();