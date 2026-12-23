// builds static/roster.json from the icon folders
// pages can't list folders, so run this before every push: node build-roster.js
const fs = require("fs");
const path = require("path");

const TABS = [
    ["veterans", "roster"],
    ["newcomers", "newcomers"]
];
const EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function walk(dir, rel = "") {
    const found = [];
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const next = rel ? rel + "/" + entry.name : entry.name;
        if (entry.isDirectory()) found.push(...walk(dir, next));
        else if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) found.push(next);
    }
    return found;
}

const isEcho = (stem) => /(^|[\s._-])echo$/i.test(stem);

function displayName(filename) {
    const stem = path.parse(filename).name;
    const name = stem
        .replace(/(^|[\s._-])echo$/i, "")
        .replace(/^\d+([a-z](?=[\s._-]))?[\s._-]*/, "")
        .replace(/[_-]+/g, " ")
        .trim();
    return (name || stem).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function sectionName(dir) {
    return dir
        .split("/")
        .map((part) => part.replace(/^\d+[\s._-]*/, "").replace(/_/g, " ").trim() || part)
        .join(" / ");
}

const roster = [];

for (const [tab, folder] of TABS) {
    const root = path.join(__dirname, "static", folder);
    if (!fs.existsSync(root)) continue;

    const files = walk(root).map((file) => ({ dir: path.dirname(file) === "." ? "" : path.dirname(file), name: path.basename(file) }));

    // loose files first, then folders. numbers sort as numbers (2 before 10)
    files.sort((a, b) =>
        (a.dir !== "") - (b.dir !== "") ||
        natural.compare(a.dir, b.dir) ||
        natural.compare(a.name, b.name));

    for (const { dir, name } of files) {
        const parts = ["static", folder, ...(dir ? dir.split("/") : []), name];
        roster.push({
            name: displayName(name),
            filename: name,
            section: dir ? sectionName(dir) : "",
            echo: isEcho(path.parse(name).name),
            tab,
            url: parts.map(encodeURIComponent).join("/")
        });
    }
}

fs.writeFileSync(path.join(__dirname, "static", "roster.json"), JSON.stringify(roster, null, 2));
console.log(`Wrote static/roster.json (${roster.length} icons)`);