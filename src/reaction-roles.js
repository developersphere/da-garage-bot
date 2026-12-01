const fs = require("node:fs");
const path = require("node:path");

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
        try {
            if (user.bot) return;

            if (reaction.partial) {
                reaction = await reaction.fetch();
            }

            const panels = loadPanels();
            const panel = panels[reaction.message.id];

            if (!panel) return;

            const roleId = panel.roles[reactionKey(reaction)];
            if (!roleId) return;

            const guild = reaction.message.guild;
            if (!guild) return;

            const member = await guild.members.fetch(user.id);
            const role = await guild.roles.fetch(roleId);

            if (!role || role.managed) return;

            if (adding) {
                await member.roles.add(role, "Reaction role selection");
                console.log(`[REACTION ROLE] Added ${role.name} to ${user.tag}`);
            } else {
                await member.roles.remove(role, "Reaction role deselection");
                console.log(`[REACTION ROLE] Removed ${role.name} from ${user.tag}`);
            }
        } catch (error) {
            console.error("[REACTION ROLE ERROR]", error);
        }
    }

    client.on("messageReactionAdd", (reaction, user) => {
        handleReaction(reaction, user, true);
    });

    client.on("messageReactionRemove", (reaction, user) => {
        handleReaction(reaction, user, false);
    });

    console.log("[REACTION ROLES] Event handlers registered.");
}

module.exports = {
    registerReactionRoles,
    loadPanels,
    savePanels,
    emojiKey
};
