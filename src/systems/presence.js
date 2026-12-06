const { ActivityType } = require("discord.js");

const GUILD_ID = "1462298009827279022";
const TWITCH_URL = "https://www.twitch.tv/dagarage_bot";

let updateQueue = Promise.resolve();

async function updateStreamingPresence(client) {
    updateQueue = updateQueue
        .catch(() => {})
        .then(async () => {
            const guild =
                client.guilds.cache.get(GUILD_ID) ||
                await client.guilds.fetch(GUILD_ID);

            const members = await guild.members.fetch();
            const memberCount = members.size;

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
                `[PRESENCE] Twitch activity updated: ${memberCount} members.`
            );
        })
        .catch(error => {
            console.error("[PRESENCE] Update failed:", error);
        });

    return updateQueue;
}

function initializePresence(client) {
    client.once("ready", () => {
        updateStreamingPresence(client);
    });

    client.on("guildMemberAdd", member => {
        if (member.guild.id === GUILD_ID) {
            updateStreamingPresence(client);
        }
    });

    client.on("guildMemberRemove", member => {
        if (member.guild.id === GUILD_ID) {
            updateStreamingPresence(client);
        }
    });
}

module.exports = {
    initializePresence,
    updateStreamingPresence
};
