const fs = require("node:fs");
const path = require("node:path");
const { EmbedBuilder } = require("discord.js");

const STORE = path.join(__dirname, "../data/reaction-roles.json");

function loadPanels() {
    try {
        return JSON.parse(fs.readFileSync(STORE, "utf8"));
    } catch {
        return {};
    }
}

function emojiKey(emoji) {
    const custom = emoji.match(/^<a?:[^:]+:(\d+)>$/);
    return custom ? `custom:${custom[1]}` : `unicode:${emoji}`;
}

function reactionKey(reaction) {
    return reaction.emoji.id
        ? `custom:${reaction.emoji.id}`
        : `unicode:${reaction.emoji.name}`;
}

function savePanels(panels) {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.writeFileSync(STORE, JSON.stringify(panels, null, 2));
}

async function registerReactionRoles(client) {
    async function handleReaction(reaction, user, adding) {
        const action = adding ? "ADD" : "REMOVE";

        try {
            if (user.bot) return;

            console.log(`[REACTION ROLE DEBUG] ${action} event received from ${user.tag}`);

            if (reaction.partial) {
                reaction = await reaction.fetch();
            }

            const panels = loadPanels();
            const panel = panels[reaction.message.id];

            if (!panel) {
                console.log(`[REACTION ROLE DEBUG] Unregistered message: ${reaction.message.id}`);
                return;
            }

            const key = reactionKey(reaction);
            const roleId = panel.roles?.[key];

            console.log(`[REACTION ROLE DEBUG] Message: ${reaction.message.id}`);
            console.log(`[REACTION ROLE DEBUG] Emoji: ${key}`);
            console.log(`[REACTION ROLE DEBUG] Role ID: ${roleId || "NOT FOUND"}`);

            if (!roleId) return;

            const guild = reaction.message.guild;
            if (!guild) {
                console.log("[REACTION ROLE DEBUG] Message has no guild.");
                return;
            }

            const member = await guild.members.fetch(user.id);
            const role = await guild.roles.fetch(roleId);

            if (!role || role.managed) {
                console.log("[REACTION ROLE DEBUG] Role missing or managed.");
                return;
            }

            if (adding) {
                await member.roles.add(role, "Reaction role selection");
                console.log(`[REACTION ROLE] Added ${role.name} to ${user.tag}`);
            } else {
                await member.roles.remove(role, "Reaction role deselection");
                console.log(`[REACTION ROLE] Removed ${role.name} from ${user.tag}`);
            }
        } catch (error) {
            console.error(`[REACTION ROLE ERROR] ${action}:`, error);
        }
    }

    client.on("messageReactionAdd", (reaction, user) => {
        handleReaction(reaction, user, true);
    });

    client.on("messageReactionRemove", (reaction, user) => {
        handleReaction(reaction, user, false);
    });


    client.once("ready", async () => {
        const updateTime = process.env.DA_GARAGE_CODE_UPDATE;
        if (!updateTime) return;

        const panels = loadPanels();

        console.log("[REACTION ROLES] Refreshing panels after code update...");

        for (const [messageId, panel] of Object.entries(panels)) {
            try {
                const channel = await client.channels.fetch(panel.channelId);
                if (!channel || !channel.messages) continue;

                const message = await channel.messages.fetch(messageId);
                if (!message.embeds.length) continue;

                const embed = EmbedBuilder.from(message.embeds[0]);

                embed.setFooter({
                    text: `DA GARAGE BOT • Updated ${new Date(updateTime).toLocaleString()}`
                });

                await message.edit({ embeds: [embed] });

                console.log(`[REACTION ROLES] Updated panel ${messageId}`);

                await new Promise(resolve => setTimeout(resolve, 750));
            } catch (error) {
                console.error(
                    `[REACTION ROLES] Could not update panel ${messageId}:`,
                    error.message
                );
            }
        }
    });

    console.log("[REACTION ROLES] Event handlers registered.");
}

module.exports = {
    registerReactionRoles,
    loadPanels,
    savePanels,
    emojiKey
};
