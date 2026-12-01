const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");

const IGNORED = new Set([
    "node_modules",
    ".git",
    ".cache",
    "coverage",
    "data"
]);

const WATCH_EXTENSIONS = new Set([
    ".js", ".cjs", ".mjs", ".json", ".ts", ".py"
]);

let child = null;
let restarting = false;
let restartTimer = null;
let previousSnapshot = null;

function getFiles(directory, results = []) {
    for (const entry of fs.readdirSync(directory, {
        withFileTypes: true
    })) {
        if (IGNORED.has(entry.name) || entry.name.startsWith(".env")) {
            continue;
        }

        const fullPath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            getFiles(fullPath, results);
            continue;
        }

        if (
            entry.isFile() &&
            WATCH_EXTENSIONS.has(path.extname(entry.name)) &&
            entry.name !== "package-lock.json"
        ) {
            results.push(fullPath);
        }
    }

    return results;
}

function createSnapshot() {
    const snapshot = new Map();

    for (const file of getFiles(ROOT)) {
        const relative = path.relative(ROOT, file);

        try {
            const content = fs.readFileSync(file);
            const hash = crypto
                .createHash("sha256")
                .update(content)
                .digest("hex");

            snapshot.set(relative, hash);
        } catch {}
    }

    return snapshot;
}

function startBot() {
    if (restarting) return;

    const childEnv = { ...process.env };
    delete process.env.DA_GARAGE_CODE_UPDATE;

    child = spawn(
        process.execPath,
        ["src/index.js"],
        {
            cwd: ROOT,
            stdio: "inherit",
            env: childEnv
        }
    );

    child.on("error", error => {
        console.error("[WATCHER] Bot process error:", error);
    });

    child.on("exit", (code, signal) => {
        console.log(
            `[WATCHER] Bot exited. Code: ${code}, Signal: ${signal}`
        );
    });

    console.log("[WATCHER] Bot started.");
}

function restartBot(changes) {
    if (restarting) return;

    restarting = true;
    process.env.DA_GARAGE_CODE_UPDATE = new Date().toISOString();

    console.log("\n[WATCHER] Code changes detected:");

    for (const file of changes) {
        console.log(`  - ${file}`);
    }

    console.log("[WATCHER] Restarting bot...");

    if (!child || child.killed) {
        restarting = false;
        startBot();
        return;
    }

    const oldChild = child;

    oldChild.once("exit", () => {
        child = null;
        restarting = false;
        startBot();
    });

    oldChild.kill("SIGTERM");

    setTimeout(() => {
        if (child === oldChild && !oldChild.killed) {
            oldChild.kill("SIGKILL");
        }
    }, 5000);
}

function checkForChanges() {
    const current = createSnapshot();

    if (previousSnapshot === null) {
        previousSnapshot = current;
        startBot();
        return;
    }

    const changes = new Set();

    for (const [file, hash] of current) {
        if (previousSnapshot.get(file) !== hash) {
            changes.add(file);
        }
    }

    for (const file of previousSnapshot.keys()) {
        if (!current.has(file)) {
            changes.add(file);
        }
    }

    previousSnapshot = current;

    if (changes.size === 0) return;

    clearTimeout(restartTimer);

    restartTimer = setTimeout(() => {
        restartBot([...changes]);
    }, 1500);
}

console.log("[WATCHER] Monitoring bot source files...");
checkForChanges();

setInterval(checkForChanges, 1500);

function shutdown() {
    console.log("\n[WATCHER] Shutting down...");

    clearTimeout(restartTimer);

    if (child && !child.killed) {
        child.kill("SIGTERM");
    }

    setTimeout(() => process.exit(0), 1000);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
