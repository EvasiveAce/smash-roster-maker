function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// newcomers people add are saved in their browser
// both pages are on the same origin so they share this db
const newcomerChannel = new BroadcastChannel("smash-newcomers");

const newcomerDb = new Promise((resolve, reject) => {
    const request = indexedDB.open("smash-newcomers", 1);
    request.onupgradeneeded = () => {
        request.result.createObjectStore("icons", { keyPath: "id", autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

async function newcomerRequest(mode, run) {
    const db = await newcomerDb;
    return new Promise((resolve, reject) => {
        const request = run(db.transaction("icons", mode).objectStore("icons"));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function listNewcomers() {
    return newcomerRequest("readonly", (store) => store.getAll());
}

async function addNewcomer(filename, blob) {
    const id = await newcomerRequest("readwrite", (store) => store.add({ filename, blob }));
    newcomerChannel.postMessage("changed");
    return id;
}

async function deleteNewcomer(id) {
    await newcomerRequest("readwrite", (store) => store.delete(id));
    newcomerChannel.postMessage("changed");
}