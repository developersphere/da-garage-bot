require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");

const TOKEN =
    process.env.DISCORD_TOKEN ||
    process.env.DISCORD_BOT_TOKEN ||
    process.env.BOT_TOKEN ||
    process.env.TOKEN;

const STORE = path.join(__dirname, "../data/reaction-roles.json");
const API = "https://discord.com/api/v10";

const args = process.argv.slice(2);

function fail(message) {
    console.error(`[DA-ROLES ADD ERROR] ${message}`);
    process.exit(1);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function api(endpoint, options = {}, attempt = 0) {
    const response = await fetch(`${API}${endpoint}`, {
        ...options,
        headers: {
            Authorization: `Bot ${TOKEN}`,
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 429 && attempt < 8) {
        const retryAfter = Number(
            data.retry_after ??
            response.headers.get("Retry-After") ??
            1
        );

        const wait = Math.max(250, retryAfter * 1000);

        console.log(
            `[DA-ROLES ADD] Rate limited. Waiting ${Math.ceil(wait / 1000)}s...`
        );

        await sleep(wait);
        return api(endpoint, options, attempt + 1);
    }

    if (!response.ok) {
        throw new Error(
            `Discord API ${response.status}: ${data.message || "Unknown error"}`
        );
    }

    return data;
}

function loadPanels() {
    try {
        return JSON.parse(fs.readFileSync(STORE, "utf8"));
    } catch {
        return {};
    }
}

function savePanels(panels) {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.writeFileSync(STORE, JSON.stringify(panels, null, 2));
}

function emojiKey(emoji) {
    const custom = emoji.match(/^<a?:[^:]+:(\d+)>$/);

    return custom
        ? `custom:${custom[1]}`
        : `unicode:${emoji}`;
}

function reactionPath(emoji) {
    const custom = emoji.match(/^<a?:([^:]+):(\d+)>$/);

    const value = custom
        ? `${custom[1]}:${custom[2]}`
        : emoji;

    return encodeURIComponent(value);
}

function resolveRole(roles, input) {
    const mention = input.match(/^<@&(\d+)>$/);
    const id = mention ? mention[1] : input;

    return roles.find(role => role.id === id) ||
        roles.find(role => role.name.toLowerCase() === input.toLowerCase());
}

function cleanEmbed(embed, newFields) {
    const result = {
        fields: [...(embed.fields || []), ...newFields]
    };

    for (const key of ["title", "description", "url", "color"]) {
        if (embed[key] !== undefined) result[key] = embed[key];
    }

    if (embed.author?.name) {
        result.author = {
            name: embed.author.name,
            ...(embed.author.icon_url
                ? { icon_url: embed.author.icon_url }
                : {}),
            ...(embed.author.url ? { url: embed.author.url } : {})
        };
    }

    if (embed.footer?.text) {
        result.footer = {
            text: embed.footer.text,
            ...(embed.footer.icon_url
                ? { icon_url: embed.footer.icon_url }
                : {})
        };
    }

    if (embed.thumbnail?.url) {
        result.thumbnail = { url: embed.thumbnail.url };
    }

    if (embed.image?.url) {
        result.image = { url: embed.image.url };
    }

    return result;
}

async function main() {
    if (!TOKEN) fail("No Discord bot token found in .env.");
    if (args.length < 3 || args.length % 2 !== 1) {
        fail(
            'Usage: da-roles-add MESSAGE_ID "EMOJI" "ROLE" ["EMOJI" "ROLE"...]'
        );
    }

    const [messageId, ...pairs] = args;

    if (!/^\d{17,20}$/.test(messageId)) {
        fail("Invalid message ID.");
    }

    if (pairs.length / 2 > 20) {
        fail("You can add up to 20 roles per command.");
    }

    const panels = loadPanels();
    const panel = panels[messageId];

    if (!panel) {
        fail("That message ID is not registered in reaction-roles.json.");
    }

    const message = await api(
        `/channels/${panel.channelId}/messages/${messageId}`
    );

    const channel = await api(`/channels/${panel.channelId}`);

    if (!channel.guild_id || channel.guild_id !== panel.guildId) {
        fail("The registered panel channel does not match its server.");
    }

    if (message.channel_id !== panel.channelId) {
        fail("The message does not belong to the registered panel channel.");
    }

    if (!message.embeds?.length) {
        fail("The existing panel has no embed to update.");
    }

    const roles = await api(`/guilds/${panel.guildId}/roles`);
    const bot = await api("/users/@me");
    const botMember = await api(
        `/guilds/${panel.guildId}/members/${bot.id}`
    );

    const botHighestPosition = Math.max(
        0,
        ...botMember.roles.map(id =>
            roles.find(role => role.id === id)?.position ?? 0
        )
    );

    const additions = [];
    const seenEmojis = new Set(Object.keys(panel.roles || {}));

    for (let i = 0; i < pairs.length; i += 2) {
        const emoji = pairs[i];
        const roleInput = pairs[i + 1];

        if (!emoji || !roleInput) {
            fail("Every emoji must have a matching role.");
        }

        const key = emojiKey(emoji);

        if (seenEmojis.has(key)) {
            fail(`Emoji ${emoji} is already registered on this panel.`);
        }

        seenEmojis.add(key);

        const role = resolveRole(roles, roleInput);

        if (!role) {
            fail(`Could not find server role: ${roleInput}`);
        }

        if (role.managed || role.id === panel.guildId) {
            fail(`Role "${role.name}" cannot be assigned by reaction.`);
        }

        if (role.position >= botHighestPosition) {
            fail(
                `Move the bot's highest role above "${role.name}" before adding it.`
            );
        }

        additions.push({ emoji, key, role });
    }

    const existingEmbed = message.embeds[0];
    const existingFields = existingEmbed.fields || [];

    if (existingFields.length + additions.length > 25) {
        fail("Discord embeds support a maximum of 25 fields.");
    }

    for (const item of additions) {
        await api(
            `/channels/${panel.channelId}/messages/${messageId}/reactions/${reactionPath(item.emoji)}/@me`,
            { method: "PUT" }
        );
    }

    const newFields = additions.map(item => ({
        name: "\u200b",
        value: `${item.emoji}\n<@&${item.role.id}>`,
        inline: false
    }));

    const updatedEmbed = cleanEmbed(existingEmbed, newFields);

    await api(
        `/channels/${panel.channelId}/messages/${messageId}`,
        {
            method: "PATCH",
            body: JSON.stringify({
                embeds: [updatedEmbed],
                allowed_mentions: { parse: [] }
            })
        }
    );

    panel.roles = panel.roles || {};

    for (const item of additions) {
        panel.roles[item.key] = item.role.id;
    }

    savePanels(panels);

    console.log("[DA-ROLES ADD] Existing panel updated successfully.");

    for (const item of additions) {
        console.log(`  ${item.emoji} -> ${item.role.name} (${item.role.id})`);
    }

    console.log(`Message ID: ${messageId}`);
}

main().catch(error => fail(error.message));
