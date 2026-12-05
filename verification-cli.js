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
    if (!guildId || !data.configs[guildId]) {
        console.error("Configure this guild first with !verify setup.");
        process.exit(1);
    }

    console.log("Panel configuration exists.");
    console.log("The bot will publish or refresh the panel on startup.");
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
