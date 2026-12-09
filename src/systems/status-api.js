const http = require("node:http");
const crypto = require("node:crypto");
const { setPresenceStatus } = require("./presence");

const STATUS_API_SERVER = Symbol.for("da-garage.status-api.server");

const VALID_STATUSES = new Set([
    "online",
    "dnd",
    "idle",
    "invisible"
]);

function startStatusApi(client) {
    if (client[STATUS_API_SERVER]) {
        console.warn("[STATUS API] Already started for this client. Skipping duplicate startup.");
        return;
    }

    const secret = process.env.GARAGE_STATUS_SECRET;

    if (!secret || secret.length < 32) {
        console.warn("[STATUS API] Disabled: GARAGE_STATUS_SECRET must be at least 32 characters.");
        return;
    }

    const port = Number(
        process.env.GARAGE_STATUS_PORT ||
        process.env.PORT ||
        3000
    );

    const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url.split("?")[0] === "/health") {
        const ready = client.isReady();

        res.writeHead(ready ? 200 : 503, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        });

        res.end(JSON.stringify({
            status: ready ? "ok" : "unavailable",
            bot: "Da Garage",
            ready
        }));

        return;
    }

        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");

        if (req.method !== "POST" || req.url !== "/status") {
            res.writeHead(404);
            return res.end(JSON.stringify({ error: "Not found" }));
        }

        const authorization = req.headers.authorization || "";
        const supplied = Buffer.from(
            authorization.startsWith("Bearer ")
                ? authorization.slice(7)
                : ""
        );
        const expected = Buffer.from(secret);

        if (
            supplied.length !== expected.length ||
            !crypto.timingSafeEqual(supplied, expected)
        ) {
            res.writeHead(401);
            return res.end(JSON.stringify({ error: "Unauthorized" }));
        }

        let body = "";

        req.on("data", chunk => {
            body += chunk;

            if (body.length > 1024) {
                req.destroy();
            }
        });

        req.on("end", async () => {
            try {
                const data = JSON.parse(body || "{}");
                const status = String(data.status || "").toLowerCase();

                if (!VALID_STATUSES.has(status)) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({
                        error: "Invalid status. Use online, dnd, idle, or invisible."
                    }));
                }

                if (!client.isReady()) {
                    res.writeHead(503);
                    return res.end(JSON.stringify({ error: "Bot is not ready." }));
                }

                await setPresenceStatus(client, status);

                res.writeHead(200);
                res.end(JSON.stringify({
                    success: true,
                    status
                }));
            } catch (error) {
                console.error("[STATUS API]", error);
                if (!res.headersSent) {
                    res.writeHead(400);
                    res.end(JSON.stringify({ error: "Invalid request." }));
                }
            }
        });
    });

    client[STATUS_API_SERVER] = server;

    server.listen(port, "0.0.0.0", () => {
        console.log(`[STATUS API] Listening on port ${port}`);
    });

    server.on("error", error => {
        if (client[STATUS_API_SERVER] === server) {
            delete client[STATUS_API_SERVER];
        }
        console.error("[STATUS API] Server error:", error);
    });

    server.on("close", () => {
        if (client[STATUS_API_SERVER] === server) {
            delete client[STATUS_API_SERVER];
        }
    });
}

module.exports = { startStatusApi };
