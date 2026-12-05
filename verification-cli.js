require("dotenv").config();

const { createPanel } = require("./verification");
const fs = require("node:fs");
const path = require("node:path");

const file = path.join(__dirname, "data", "verification.json");
const args = process.argv.slice(2);

const UNVERIFIED = "1578722356812054538";
const VERIFIED = "1576208181779112106";

function help() {
    console.log(`
Da Garage Verification CLI

Commands:
  ./!verify setup GUILD_ID CHANNEL_ID [LOG_CHANNEL_ID]
  ./!verify panel GUILD_ID
  ./!verify info GUILD_ID
  ./!verify reset GUILD_ID USER_ID
  ./!verify delete GUILD_ID
  ./!verify help
`);
}

function load() {
    if (!fs.existsSync(file)) {
        return { configs: {}, challenges: {}, cooldowns: {}, verified: {} };
    }

    return JSON.parse(fs.readFileSync(file, "utf8"));
}

function save(data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

const [command, guildId, channelId, extra] = args;

if (!command || command === "help") {
    help();
    process.exit(0);
}

const data = load();

if (command === "setup") {
    if (!guildId || !channelId) {
        console.error("Usage: ./!verify setup GUILD_ID CHANNEL_ID [LOG_CHANNEL_ID]");
        process.exit(1);
    }

    data.configs[guildId] = {
        ...(data.configs[guildId] || {}),
        channelId,
        unverifiedRoleId: UNVERIFIED,
        verifiedRoleId: VERIFIED,
        ...(extra ? { logChannelId: extra } : {})
    };

    save(data);
    console.log("Verification configuration saved.");
    console.log("Unverified role:", UNVERIFIED);
    console.log("Verified role:", VERIFIED);
} else if (command === "panel") {
    (async () => {
        const config = data.configs[guildId];

        if (!guildId || !config) {
            throw new Error("Configure this guild first with ./!verify setup.");
        }

        if (!config.channelId) {
            throw new Error("No verification channel is configured.");
        }

        const token = process.env.DISCORD_TOKEN;
        if (!token) {
            throw new Error("DISCORD_TOKEN is missing from your local .env file.");
        }

        const headers = {
            Authorization: `Bot ${token}`,
            "Content-Type": "application/json"
        };

        const api = "https://discord.com/api/v10";
        const meResponse = await fetch(`${api}/users/@me`, { headers });

        if (!meResponse.ok) {
            throw new Error("Discord authentication failed. Check your local bot token.");
        }

        const bot = await meResponse.json();

        const messagesResponse = await fetch(
            `${api}/channels/${config.channelId}/messages?limit=50`,
            { headers }
        );

        if (!messagesResponse.ok) {
            throw new Error("Cannot read the verification channel. Check channel permissions.");
        }

        const messages = await messagesResponse.json();

        const existing = messages.find(message =>
            message.author?.id === bot.id &&
            message.embeds?.some(embed =>
                embed.title === "Server Verification"
            )
        );

        const panel = createPanel();

        const body = {
            embeds: panel.embeds.map(embed => embed.toJSON()),
            components: panel.components.map(component => component.toJSON())
        };

        const url = existing
            ? `${api}/channels/${config.channelId}/messages/${existing.id}`
            : `${api}/channels/${config.channelId}/messages`;

        const response = await fetch(url, {
            method: existing ? "PATCH" : "POST",
            headers,
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            const details = await response.text();
            throw new Error(`Discord rejected the panel: ${response.status} ${details}`);
        }

        const published = await response.json();

        config.panelMessageId = published.id;
        save(data);

        console.log(existing ? "Verification panel updated." : "Verification panel published.");
        console.log("Channel:", config.channelId);
        console.log("Message:", published.id);
    })().catch(error => {
        console.error("[VERIFY PANEL]", error.message);
        process.exitCode = 1;
    });
} else if (command === "delete") {
    if (!guildId || !data.configs[guildId]) {
        console.error("No verification configuration found for this guild.");
        process.exit(1);
    }

    delete data.configs[guildId];

    for (const key of Object.keys(data.challenges)) {
        if (key.startsWith(guildId + ":")) delete data.challenges[key];
    }

    for (const key of Object.keys(data.cooldowns)) {
        if (key.startsWith(guildId + ":")) delete data.cooldowns[key];
    }

    for (const key of Object.keys(data.verified)) {
        if (key.startsWith(guildId + ":")) delete data.verified[key];
    }

    save(data);
    console.log("Verification configuration and records deleted for guild:", guildId);
    console.log("The verification panel message, if already published, must be deleted separately.");
} else if (command === "info") {
    if (!guildId || !data.configs[guildId]) {
        console.error("No verification configuration found.");
        process.exit(1);
    }

    console.log(JSON.stringify(data.configs[guildId], null, 2));
} else if (command === "reset") {
    const userId = channelId;

    if (!guildId || !userId) {
        console.error("Usage: ./!verify reset GUILD_ID USER_ID");
        process.exit(1);
    }

    const key = `${guildId}:${userId}`;

    delete data.challenges[key];
    delete data.cooldowns[key];
    delete data.verified[key];

    save(data);
    console.log("Verification records reset for:", userId);
} else {
    console.error("Unknown command:", command);
    help();
    process.exit(1);
}
