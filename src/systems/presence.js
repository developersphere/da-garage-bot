const { ActivityType } = require("discord.js");

const GUILD_ID = "1462298009827279022";
const TWITCH_URL = "https://www.twitch.tv/dagarage_bot";

async function updateStreamingPresence(client) {
    try {
        const guild =
            client.guilds.cache.get(GUILD_ID) ||
            await client.guilds.fetch(GUILD_ID);

        const memberCount = guild.memberCount;

        await client.user.setPresence({
            status: "online",
            activities: [
                {
                    name: `Da Garage | ${memberCount} Members`,
                    type: ActivityType.Streaming,
                    url: TWITCH_URL
                }
            ]
        });

        console.log(
            `[PRESENCE] Twitch streaming activity updated: ${memberCount} members.`
        );
    } catch (error) {
        console.error("[PRESENCE] Update failed:", error.message);
    }
}

function initializePresence(client) {
    const update = () => updateStreamingPresence(client);

    if (client.isReady()) {
        update();
    } else {
        client.once("ready", update);
    }

    client.on("guildMemberAdd", member => {
        if (member.guild.id === GUILD_ID) update();
    });

    client.on("guildMemberRemove", member => {
        if (member.guild.id === GUILD_ID) update();
    });
}

module.exports = { initializePresence };
