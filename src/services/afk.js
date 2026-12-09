
const fs = require("node:fs");
const path = require("node:path");

const FILE = path.join(process.cwd(), "data", "afk.json");

function load() {
    try {
        const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
        return data && typeof data === "object" && !Array.isArray(data)
            ? data : {};
    } catch {
        return {};
    }
}

function save(data) {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function get(userId) {
    const record = load()[userId];
    if (!record || typeof record !== "object") return null;

    return {
        reason: record.reason || "No reason provided.",
        since: Number(record.since) || Math.floor(Date.now() / 1000),
        mentions: Number(record.mentions) || 0
    };
}

function set(userId, reason) {
    const data = load();

    const record = {
        reason,
        since: Math.floor(Date.now() / 1000),
        mentions: 0
    };

    data[userId] = record;
    save(data);
    return record;
}

function clear(userId) {
    const data = load();
    if (!data[userId]) return false;

    delete data[userId];
    save(data);
    return true;
}

function edit(userId, reason) {
    const data = load();
    if (!data[userId]) return null;

    data[userId].reason = reason;
    save(data);

    return get(userId);
}

function recordMention(userId) {
    const data = load();
    if (!data[userId]) return null;

    data[userId].mentions = (Number(data[userId].mentions) || 0) + 1;
    save(data);
    return get(userId);
}

module.exports = { get, set, edit, clear, recordMention };
