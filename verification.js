const { createCaptchaImage } = require("./captcha-image");
const OWNER_ROLE_IDS = (process.env.OWNER_ROLE_IDS || "").split(",").map(id => id.trim()).filter(Boolean);
const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    PermissionsBitField,
    ChannelType
} = require("discord.js");

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "verification.json");

const PREFIX = "!";
const CODE_LENGTH = 6;
const CAPTCHA_DURATION = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const COOLDOWN_DURATION = 60 * 1000;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

let store = {
    configs: {},
    challenges: {},
    cooldowns: {},
    verified: {}
};

let saveQueue = Promise.resolve();

async function loadStore() {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });

    try {
        const raw = await fs.promises.readFile(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw);

        store = {
            configs: parsed.configs || {},
            challenges: parsed.challenges || {},
            cooldowns: parsed.cooldowns || {},
            verified: parsed.verified || {}
        };
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.error("[VERIFICATION] Failed to load storage:", error);
        }

        await saveStore();
    }
}

function saveStore() {
    saveQueue = saveQueue.then(async () => {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });

        const temporaryFile = `${DATA_FILE}.tmp`;

        await fs.promises.writeFile(
            temporaryFile,
            JSON.stringify(store, null, 2),
            "utf8"
        );

        await fs.promises.rename(temporaryFile, DATA_FILE);
    });

    return saveQueue;
}

function userKey(guildId, userId) {
    return `${guildId}:${userId}`;
}

function createCode() {
    let code = "";

    for (let i = 0; i < CODE_LENGTH; i++) {
        code += ALPHABET[crypto.randomInt(ALPHABET.length)];
    }

    return code;
}

function hashCode(code, key) {
    return crypto
        .createHash("sha256")
        .update(`${key}:${code}`)
        .digest("hex");
}

function safeCompare(a, b) {
    const first = Buffer.from(a, "hex");
    const second = Buffer.from(b, "hex");

    return first.length === second.length &&
        crypto.timingSafeEqual(first, second);
}

function getConfig(guildId) {
    return store.configs[guildId] || null;
}

function isAdministrator(member) {
    return member.permissions.has(
        PermissionsBitField.Flags.Administrator
    );
}

async function sendLog(guild, config, title, description, color) {
    if (!config.logChannelId) return;

    try {
        const channel = await guild.channels.fetch(config.logChannelId);
        if (!channel || !channel.isTextBased()) return;

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(title)
            .setDescription(description)
            .setTimestamp();

        await channel.send({ embeds: [embed] });
    } catch (error) {
        console.error("[VERIFICATION] Log error:", error.message);
    }
}

async function assignUnverified(member, config) {
    if (!config) return;

    try {
        const verifiedRole = await member.guild.roles.fetch(
            config.verifiedRoleId
        );

        const unverifiedRole = await member.guild.roles.fetch(
            config.unverifiedRoleId
        );

        if (!verifiedRole || !unverifiedRole) return;

        if (member.roles.cache.has(verifiedRole.id)) return;

        if (!member.roles.cache.has(unverifiedRole.id)) {
            await member.roles.add(
                unverifiedRole,
                "Automatic verification role"
            );
        }
    } catch (error) {
        console.error(
            "[VERIFICATION] Could not assign unverified role:",
            error.message
        );
    }
}

async function beginCaptcha(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const key = userKey(guildId, userId);
    const config = getConfig(guildId);

    if (!config) {
        return interaction.reply({
            content: "Verification has not been configured in this server.",
            ephemeral: true
        });
    }

    const cooldown = store.cooldowns[key] || 0;

    if (Date.now() < cooldown) {
        const seconds = Math.ceil((cooldown - Date.now()) / 1000);

        return interaction.reply({
            content: `Too many failed attempts. Try again in ${seconds} seconds.`,
            ephemeral: true
        });
    }

    const previous = store.challenges[key];

    if (previous && Date.now() <= previous.expiresAt &&
        previous.attempts >= MAX_ATTEMPTS) {
        return interaction.reply({
            content: "You have used all your attempts. Please wait for the cooldown.",
            ephemeral: true
        });
    }

    const attempts = previous && Date.now() <= previous.expiresAt
        ? previous.attempts
        : 0;

    const code = createCode();

    store.challenges[key] = {
        hash: hashCode(code, key),
        attempts,
        expiresAt: Date.now() + CAPTCHA_DURATION
    };

    await saveStore();

    const image = await createCaptchaImage(code);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("garage_verify:input")
            .setLabel("Enter CAPTCHA")
            .setStyle(ButtonStyle.Success)
    );

    return interaction.reply({
        content: "Enter the code displayed in the image.",
        files: [{
            attachment: image,
            name: "verification-captcha.png"
        }],
        components: [row],
        ephemeral: true
    });
}

async function openCaptchaModal(interaction) {
    const key = userKey(interaction.guildId, interaction.user.id);
    const challenge = store.challenges[key];

    if (!challenge || Date.now() > challenge.expiresAt) {
        delete store.challenges[key];
        await saveStore();

        return interaction.reply({
            content: "Your CAPTCHA expired. Press Verify to generate a new one.",
            ephemeral: true
        });
    }

    const modal = new ModalBuilder()
        .setCustomId("garage_verify:submit")
        .setTitle("Complete Verification");

    const input = new TextInputBuilder()
        .setCustomId("captcha_code")
        .setLabel("Enter the six-character code")
        .setPlaceholder("Example: K7P9XM")
        .setStyle(TextInputStyle.Short)
        .setMinLength(CODE_LENGTH)
        .setMaxLength(CODE_LENGTH)
        .setRequired(true);

    modal.addComponents(
        new ActionRowBuilder().addComponents(input)
    );

    await interaction.showModal(modal);
}

async function submitCaptcha(interaction) {
    const guild = interaction.guild;
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const key = userKey(guildId, userId);

    const challenge = store.challenges[key];
    const config = getConfig(guildId);

    if (!config) {
        return interaction.reply({
            content: "Verification is not configured.",
            ephemeral: true
        });
    }

    if (!challenge || Date.now() > challenge.expiresAt) {
        delete store.challenges[key];
        await saveStore();

        return interaction.reply({
            content: "Your CAPTCHA expired. Please start again.",
            ephemeral: true
        });
    }

    if (store.cooldowns[key] && Date.now() < store.cooldowns[key]) {
        return interaction.reply({
            content: "You are temporarily on cooldown.",
            ephemeral: true
        });
    }

    const submitted = interaction.fields
        .getTextInputValue("captcha_code")
        .trim()
        .toUpperCase();

    const submittedHash = hashCode(submitted, key);

    if (!safeCompare(challenge.hash, submittedHash)) {
        challenge.attempts += 1;

        if (challenge.attempts >= MAX_ATTEMPTS) {
            delete store.challenges[key];
            store.cooldowns[key] = Date.now() + COOLDOWN_DURATION;

            await saveStore();

            await sendLog(
                guild,
                config,
                "CAPTCHA Attempts Exhausted",
                `Member: <@${userId}>\nAttempts: ${MAX_ATTEMPTS}`,
                0xE74C3C
            );

            return interaction.reply({
                content: "Too many incorrect attempts. Please wait 60 seconds before trying again.",
                ephemeral: true
            });
        }

        await saveStore();

        return interaction.reply({
            content: `Incorrect CAPTCHA. Attempts remaining: ${MAX_ATTEMPTS - challenge.attempts}.`,
            ephemeral: true
        });
    }

    try {
        const member = await guild.members.fetch(userId);

        const unverifiedRole = await guild.roles.fetch(
            config.unverifiedRoleId
        );

        const verifiedRole = await guild.roles.fetch(
            config.verifiedRoleId
        );

        if (!verifiedRole || !unverifiedRole) {
            throw new Error("Configured verification roles no longer exist.");
        }

        if (member.roles.cache.has(unverifiedRole.id)) {
            await member.roles.remove(
                unverifiedRole,
                "CAPTCHA verification completed"
            );
        }

        if (!member.roles.cache.has(verifiedRole.id)) {
            await member.roles.add(
                verifiedRole,
                "CAPTCHA verification completed"
            );
        }

        delete store.challenges[key];
        delete store.cooldowns[key];

        store.verified[key] = {
            verifiedAt: Date.now()
        };

        await saveStore();

        await interaction.reply({
            content: "Verification successful! You now have access to the server.",
            ephemeral: true
        });

        await sendLog(
            guild,
            config,
            "Member Verified",
            `Member: <@${userId}>\nUser ID: \`${userId}\``,
            0x2ECC71
        );
    } catch (error) {
        console.error("[VERIFICATION] Role assignment failed:", error);

        return interaction.reply({
            content: "Verification passed, but I couldn't update your roles. Please contact server staff.",
            ephemeral: true
        });
    }
}

function createPanel() {
    const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle("Server Verification")
        .setDescription(
            [
                "Welcome to the server!",
                "",
                "To unlock server access, complete the CAPTCHA verification.",
                "",
                "**Click the button below to begin.**"
            ].join("\n")
        )
        .setFooter({ text: "Da Garage Bot • Verification System" });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("garage_verify:start")
            .setLabel("Verify")
            .setEmoji("🔐")
            .setStyle(ButtonStyle.Primary)
    );

    return { embeds: [embed], components: [row] };
}

async function handleCommand(message) {
    if (!message.guild || message.author.bot) return;

    const args = message.content.trim().split(/\s+/);
    const command = args[0].toLowerCase();

    if (![
        `${PREFIX}verifysetup`,
        `${PREFIX}verifypanel`,
        `${PREFIX}verifyinfo`,
        `${PREFIX}verifyreset`
    ].includes(command)) return;

    const isOwner = message.member.roles.cache.some(role => OWNER_ROLE_IDS.includes(role.id));
    if (!isAdministrator(message.member) && !isOwner) {
        return message.reply("You need an Owner Role or Administrator permission to use this command.");
    }

    const guildId = message.guild.id;
    const config = getConfig(guildId);

    if (command === `${PREFIX}verifysetup`) {
        const channel = message.mentions.channels.first();
        const roles = [...message.mentions.roles.values()];
        const unverifiedRole = roles[0];
        const verifiedRole = roles[1];
        const logChannel = [...message.mentions.channels.values()][1] || null;

        if (!channel || channel.type !== ChannelType.GuildText ||
            !unverifiedRole || !verifiedRole ||
            unverifiedRole.id === verifiedRole.id) {
            return message.reply(
                "Usage: `!verifysetup #channel @Unverified @Verified [#logs]`"
            );
        }

        if (unverifiedRole.position >= message.guild.members.me.roles.highest.position ||
            verifiedRole.position >= message.guild.members.me.roles.highest.position) {
            return message.reply(
                "Both verification roles must be below my highest role in Server Settings → Roles."
            );
        }

        store.configs[guildId] = {
            channelId: channel.id,
            unverifiedRoleId: unverifiedRole.id,
            verifiedRoleId: verifiedRole.id,
            logChannelId: logChannel ? logChannel.id : null
        };

        await saveStore();

        return message.reply(
            [
                "**Verification configured successfully.**",
                `Channel: ${channel}`,
                `Unverified role: ${unverifiedRole}`,
                `Verified role: ${verifiedRole}`,
                `Logs: ${logChannel || "Disabled"}`,
                "",
                "Run `!verifypanel` to publish the verification panel."
            ].join("\n")
        );
    }

    if (!config) {
        return message.reply("Verification is not configured. Run `!verifysetup` first.");
    }

    if (command === `${PREFIX}verifypanel`) {
        const channel = await message.guild.channels.fetch(config.channelId);

        if (!channel || !channel.isTextBased()) {
            return message.reply("The configured verification channel is unavailable.");
        }

        const result = await upsertVerificationPanel(channel, config);

        return message.reply(
            result.updated
                ? `Verification panel updated in ${channel}.`
                : `Verification panel published in ${channel}.`
        );
    }

    if (command === `${PREFIX}verifyinfo`) {
        const verifiedCount = Object.keys(store.verified)
            .filter(key => key.startsWith(`${guildId}:`))
            .length;

        const embed = new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle("Verification Statistics")
            .addFields(
                { name: "Verified through this system", value: String(verifiedCount), inline: true },
                { name: "Verification channel", value: `<#${config.channelId}>`, inline: true }
            )
            .setTimestamp();

        return message.reply({ embeds: [embed] });
    }

    if (command === `${PREFIX}verifyreset`) {
        const member = message.mentions.members.first();

        if (!member) {
            return message.reply("Usage: `!verifyreset @member`");
        }

        const key = userKey(guildId, member.id);

        delete store.challenges[key];
        delete store.cooldowns[key];
        delete store.verified[key];

        try {
            await member.roles.remove(config.verifiedRoleId);
            await member.roles.add(config.unverifiedRoleId);
        } catch (error) {
            console.error("[VERIFICATION] Reset role error:", error);
            return message.reply("Could not update the member's roles. Check my role permissions and hierarchy.");
        }

        await saveStore();

        return message.reply(`Reset verification for ${member}.`);
    }
}


async function upsertVerificationPanel(channel, config) {
    let panel = null;

    if (config.panelMessageId) {
        try {
            panel = await channel.messages.fetch(config.panelMessageId);
        } catch (error) {
            if (error.code !== 10008) throw error;
        }
    }

    if (panel) {
        await panel.edit(createPanel());
        return { panel, updated: true };
    }

    panel = await channel.send(createPanel());
    config.panelMessageId = panel.id;
    await saveStore();

    return { panel, updated: false };
}

async function refreshVerificationPanels(client) {
    let changed = false;

    for (const [guildId, config] of Object.entries(store.configs)) {
        try {
            const guild = await client.guilds.fetch(guildId);
            const channel = await guild.channels.fetch(config.channelId);

            if (!channel || !channel.isTextBased() ||
                !channel.messages || !channel.send) {
                console.warn("[VERIFICATION] Panel channel unavailable:", guildId);
                continue;
            }

            let panel = null;

            if (config.panelMessageId) {
                try {
                    panel = await channel.messages.fetch(config.panelMessageId);
                } catch (error) {
                    if (error.code !== 10008) throw error;
                }
            }

            if (panel) {
                await panel.edit(createPanel());
                console.log("[VERIFICATION] Panel refreshed:", guildId);
            } else {
                panel = await channel.send(createPanel());
                config.panelMessageId = panel.id;
                changed = true;
                console.log("[VERIFICATION] Replacement panel published:", guildId);
            }
        } catch (error) {
            console.error(
                "[VERIFICATION] Could not refresh panel:",
                guildId,
                error.message
            );
        }
    }

    if (changed) await saveStore();
}

function setupVerification(client) {
    loadStore().then(() => {
        console.log("[VERIFICATION] Storage loaded.");

        const refresh = () => {
            refreshVerificationPanels(client).catch(error => {
                console.error("[VERIFICATION] Startup refresh failed:", error);
            });
        };

        if (client.isReady()) {
            refresh();
        } else {
            client.once("ready", refresh);
        }
    }).catch(error => {
        console.error("[VERIFICATION] Storage initialization failed:", error);
    });

    client.on("guildMemberAdd", async member => {
        const config = getConfig(member.guild.id);
        await assignUnverified(member, config);
    });

    client.on("messageCreate", async message => {
        try {
            await handleCommand(message);
        } catch (error) {
            console.error("[VERIFICATION] Command error:", error);
            if (message.guild) {
                await message.reply("An error occurred while processing that verification command.")
                    .catch(() => {});
            }
        }
    });

    client.on("interactionCreate", async interaction => {
        try {
            if (interaction.isButton()) {
                if (interaction.customId === "garage_verify:start") {
                    return await beginCaptcha(interaction);
                }

                if (interaction.customId === "garage_verify:input") {
                    return await openCaptchaModal(interaction);
                }
            }

            if (
                interaction.isModalSubmit() &&
                interaction.customId === "garage_verify:submit"
            ) {
                return await submitCaptcha(interaction);
            }
        } catch (error) {
            console.error("[VERIFICATION] Interaction error:", error);

            const response = {
                content: "Something went wrong. Please try again or contact server staff.",
                ephemeral: true
            };

            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(response).catch(() => {});
            } else {
                await interaction.reply(response).catch(() => {});
            }
        }
    });

    console.log("[VERIFICATION] Module initialized.");
}

module.exports = { setupVerification };
