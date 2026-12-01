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

            console.log(`[REACTION DEBUG] ${action}: ${user.tag}`);

            if (reaction.partial) {
                reaction = await reaction.fetch();
            }

            if (reaction.message.partial) {
                await reaction.message.fetch();
            }

            const messageId = reaction.message.id;
            const panels = loadPanels();
            const panel = panels[messageId];

            if (!panel) {
                console.log(`[REACTION DEBUG] Panel not registered: ${messageId}`);
                return;
            }

            const key = reactionKey(reaction);
            const roleId = panel.roles?.[key];

            console.log(`[REACTION DEBUG] Panel: ${messageId}`);
            console.log(`[REACTION DEBUG] Emoji key: ${key}`);

            if (!roleId) {
                console.log(`[REACTION DEBUG] No role mapped to ${key}`);
                return;
            }

            const guild =
                reaction.message.guild ||
                await client.guilds.fetch(panel.guildId);

            if (guild.id !== panel.guildId) {
                throw new Error("Panel guild ID does not match.");
            }

            const member = await guild.members.fetch(user.id);
            const role = await guild.roles.fetch(roleId);
            const botMember = await guild.members.fetchMe();

            if (!role || role.managed || role.id === guild.id) {
                throw new Error(`Invalid or managed role: ${roleId}`);
            }

            if (!botMember.permissions.has("ManageRoles")) {
                throw new Error("Bot is missing Manage Roles permission.");
            }

            if (role.position >= botMember.roles.highest.position) {
                throw new Error(`Role hierarchy prevents assigning ${role.name}.`);
            }

            if (adding) {
                if (member.roles.cache.has(role.id)) {
                    console.log(`[REACTION DEBUG] ${user.tag} already has ${role.name}.`);
                    return;
                }

                await member.roles.add(role, "Reaction role selection");
                console.log(`[REACTION ROLE] Added ${role.name} to ${user.tag}`);
            } else {
                if (!member.roles.cache.has(role.id)) {
                    console.log(`[REACTION DEBUG] ${user.tag} does not have ${role.name}.`);
                    return;
                }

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
