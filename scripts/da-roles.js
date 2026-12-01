require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");

const API = "https://discord.com/api/v10";

const TOKEN =
    process.env.DISCORD_TOKEN ||
    process.env.DISCORD_BOT_TOKEN ||
    process.env.BOT_TOKEN ||
    process.env.TOKEN;

const {
    loadPanels,
    savePanels,
    emojiKey
} = require("../src/reaction-roles");

async function api(endpoint, options = {}) {
    const response = await fetch(`${API}${endpoint}`, {
        ...options,
        headers: {
            Authorization: `Bot ${TOKEN}`,
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 429) {
        const retryAfter = Math.max(
            1,
            Number(data.retry_after ?? response.headers.get("Retry-After") ?? 1)
        );

        console.log(
            `[DA-ROLES] Rate limited. Waiting ${retryAfter} seconds...`
        );

        await new Promise(resolve =>
            setTimeout(resolve, retryAfter * 1000)
        );

        return api(endpoint, options);
    }

    if (!response.ok) {
        throw new Error(
            `Discord API ${response.status}: ${data.message || "Unknown error"}`
        );
    }

    return data;
}

function usage() {
    console.log(`
da-roles CHANNEL_ID TITLE DESCRIPTION INSTRUCTION EMOJI ROLE [EMOJI ROLE...]

Example:
da-roles 123456789012345678 "Reaction Roles" "Choose roles" "React below." "🥹" "test"
`);
}

async function main() {
    const args = process.argv.slice(2);

    if (args.length < 6 || (args.length - 4) % 2 !== 0) {
        usage();
        process.exit(1);
    }

    if (!TOKEN) {
        throw new Error("Discord bot token missing from .env.");
    }

    const [channelId, title, description, instruction, ...pairs] = args;

    if (!/^\d{17,20}$/.test(channelId)) {
        throw new Error("Invalid channel ID.");
    }

    const roles = [];

    for (let i = 0; i < pairs.length; i += 2) {
        roles.push({
            emoji: pairs[i],
            name: pairs[i + 1]
        });
    }

    if (roles.length > 20) {
        throw new Error("Maximum 20 reaction roles per panel.");
    }

    const keys = roles.map(item => emojiKey(item.emoji));

    if (new Set(keys).size !== keys.length) {
        throw new Error("Duplicate emojis are not allowed.");
    }

    const channel = await api(`/channels/${channelId}`);

    if (!channel.guild_id) {
        throw new Error("The target channel must belong to a server.");
    }

    const guildId = channel.guild_id;

    const [guildRoles, botUser] = await Promise.all([
        api(`/guilds/${guildId}/roles`),
        api("/users/@me")
    ]);

    const botMember = await api(
        `/guilds/${guildId}/members/${botUser.id}`
    );

    const highestPosition = Math.max(
        ...botMember.roles.map(id =>
            guildRoles.find(role => role.id === id)?.position ?? 0
        ),
        0
    );

    const resolved = roles.map(item => {
        const role = guildRoles.find(
            role => role.name.toLowerCase() === item.name.toLowerCase()
        );

        if (!role) {
            throw new Error(`Role not found: ${item.name}`);
        }

        if (role.managed || role.position >= highestPosition) {
            throw new Error(
                `Role "${role.name}" is above the bot's role hierarchy or managed.`
            );
        }

        return { ...item, roleId: role.id };
    });

    const embed = {
        title,
        description: `${description}\n\n${instruction}`,
        color: 0x5865F2,
        fields: resolved.map(item => ({
            name: item.emoji,
            value: `<@&${item.roleId}>`,
            inline: true
        })),
        footer: {
            text: "React below to select or remove your roles."
        }
    };

    const message = await api(
        `/channels/${channelId}/messages`,
        {
            method: "POST",
            body: JSON.stringify({
                embeds: [embed],
                allowed_mentions: { parse: [] }
            })
        }
    );

    const panels = loadPanels();

    panels[message.id] = {
        guildId,
        channelId,
        roles: Object.fromEntries(
            resolved.map(item => [
                emojiKey(item.emoji),
                item.roleId
            ])
        )
    };

    savePanels(panels);

    for (const item of resolved) {
        const reaction = /^<a?:[^:]+:\d+>$/.test(item.emoji)
            ? item.emoji.slice(1, -1).split(":").slice(-2).join(":")
            : item.emoji;

        await api(
            `/channels/${channelId}/messages/${message.id}/reactions/${encodeURIComponent(reaction)}/@me`,
            { method: "PUT" }
        );
    }

    console.log("--------------------------------");
    console.log("[DA-ROLES] Panel created.");
    console.log(`Guild: ${guildId}`);
    console.log(`Channel: ${channelId}`);
    console.log(`Message: ${message.id}`);
    console.log(`Reaction roles: ${resolved.length}`);
    console.log("--------------------------------");
}

main().catch(error => {
    console.error("[DA-ROLES ERROR]", error.message);
    process.exitCode = 1;
});
