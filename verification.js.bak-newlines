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
const DEFAULT_UNVERIFIED_ROLE_ID = "1578722356812054538";
const DEFAULT_VERIFIED_ROLE_ID = "1576208181779112106";


const PREFIX = "!";
const CODE_LENGTH = 6;
const CAPTCHA_DURATION = 30 * 1000;
const MAX_ATTEMPTS = 2;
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
    if (!store.configs[guildId]) {
        store.configs[guildId] = {
            unverifiedRoleId: DEFAULT_UNVERIFIED_ROLE_ID,
            verifiedRoleId: DEFAULT_VERIFIED_ROLE_ID
        };
    }

    return store.configs[guildId];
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

async function applyUnverifiedVisibility(guild, config = getConfig(guild.id)) {
    if (guild.id !== "1462298009827279022") return;
    if (!config?.unverifiedRoleId) return;

    let role = guild.roles.cache.get(config.unverifiedRoleId);

    if (!role) {
        role = await guild.roles.fetch(config.unverifiedRoleId, {
            force: true
        }).catch(error => {
            console.error(
                "[VERIFICATION] Unverified role fetch failed:",
                guild.id,
                error.message
            );
            return null;
        });
    }

    if (!role) {
        console.error(
            "[VERIFICATION] Unverified role not found:",
            config.unverifiedRoleId,
            "Guild:",
            guild.id
        );
        return;
    }

    const channels = await guild.channels.fetch();
    const visibleCategory = channels.get("1465191584898355425");

    if (!visibleCategory || visibleCategory.type !== 4) {
        console.error("[VERIFICATION] Visible verification category not found:", "1465191584898355425");
        return;
    }

    for (const channel of channels.values()) {
        if (!channel?.permissionOverwrites) continue;

        // Keep the designated verification category visible.
        if (channel.id === "1465191584898355425") {
            await channel.permissionOverwrites.edit(
                role.id,
                { ViewChannel: true },
                { reason: "Verification access: designated category" }
            );
            continue;
        }

        // Preserve individual permissions inside the designated category.
        if (channel.parentId === "1465191584898355425") continue;

        // Hide every other category, channel, and uncategorized channel.
        await channel.permissionOverwrites.edit(
            role.id,
            { ViewChannel: false },
            { reason: "Temporary verification access restriction" }
        );
    }

    console.log("[VERIFICATION] Unverified visibility synchronized:", guild.id);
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

        if (!verifiedRole || !unverifiedRole) {
            console.error("[VERIFICATION] Configured role missing:", {
                guildId: member.guild.id,
                verifiedRoleId: config.verifiedRoleId,
                unverifiedRoleId: config.unverifiedRoleId
            });
            return;
        }

        if (member.roles.cache.has(verifiedRole.id)) {
            console.log("[VERIFICATION] Member already has verified role:", member.id);
            return;
        }

        if (!member.roles.cache.has(unverifiedRole.id)) {
            await member.roles.add(
                unverifiedRole,
                "Automatic verification role"
            );
        }

        await applyUnverifiedVisibility(member.guild, config);
    } catch (error) {
        console.error(
            "[VERIFICATION] Could not assign unverified role:",
            error.message
        );
    }
}

const captchaReplyInteractions = new Map();

function scheduleCaptchaExpiry(key, expiresAt) {
    setTimeout(async () => {
        try {
            const current = store.challenges[key];

            if (!current || current.expiresAt !== expiresAt) return;

            if (Date.now() < current.expiresAt) {
                return scheduleCaptchaExpiry(key, current.expiresAt);
            }

            delete store.challenges[key];
            await saveStore();

            const originalInteraction = captchaReplyInteractions.get(key);

            if (originalInteraction) {
                await originalInteraction.editReply({
                    content: "Verification Process Expired, Please Try Again.",
                    attachments: [],
                    components: []
                }).catch(error => {
                    console.error("[VERIFICATION] Expiry message update failed:", error.message);
                });
            }

            captchaReplyInteractions.delete(key);
            console.log("[VERIFICATION] CAPTCHA expired:", key);
        } catch (error) {
            console.error("[VERIFICATION] CAPTCHA expiry error:", error);
        }
    }, Math.max(0, expiresAt - Date.now()));
}

async function beginCaptcha(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const key = userKey(guildId, userId);
    const config = getConfig(guildId);

    await interaction.deferReply({ ephemeral: true });

    if (config?.verifiedRoleId) {
        const member = await interaction.guild.members.fetch(userId);

        if (member.roles.cache.has(config.verifiedRoleId)) {
            return interaction.editReply({
                content: "You are already verified. You cannot use this verification panel again.",
                ephemeral: true
            });
        }
    }

    if (!config) {
        return interaction.editReply({
            content: "Verification has not been configured in this server.",
            ephemeral: true
        });
    }

    const cooldown = store.cooldowns[key] || 0;

    if (Date.now() < cooldown) {
        const seconds = Math.ceil((cooldown - Date.now()) / 1000);

        return interaction.editReply({
            content: `Too many failed attempts. Try again in ${seconds} seconds.`,
            ephemeral: true
        });
    }

    const previous = store.challenges[key];

    if (previous && Date.now() <= previous.expiresAt &&
        previous.attempts >= MAX_ATTEMPTS) {
        return interaction.editReply({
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
    captchaReplyInteractions.set(key, interaction);


    const image = await createCaptchaImage(code);

    store.challenges[key].expiresAt = Date.now() + CAPTCHA_DURATION;
    await saveStore();

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("garage_verify:input")
            .setLabel("Enter CAPTCHA")
            .setStyle(ButtonStyle.Success)
    );

    await interaction.editReply({
        content: [
            "Enter the code displayed in the image.",
            "",
            "-# You have 30 seconds to complete verification and two attempts. Doing nothing cancels the verification process."
        ].join("\n"),
        files: [{
            attachment: image,
            name: "verification-captcha.png"
        }],
        components: [row],
        ephemeral: true
    });

    scheduleCaptchaExpiry(key, store.challenges[key].expiresAt);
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

    await interaction.deferUpdate();

    const originalCaptchaInteraction = captchaReplyInteractions.get(key);

    const updateCaptchaMessage = async options => {
        if (originalCaptchaInteraction) {
            return originalCaptchaInteraction.editReply(options);
        }

        return interaction.followUp({
            ...options,
            ephemeral: true
        });
    };

    const challenge = store.challenges[key];
    const config = getConfig(guildId);

    if (!config) {
        return updateCaptchaMessage({
            content: "Verification is not configured.",
            ephemeral: true
        });
    }

    if (!challenge || Date.now() > challenge.expiresAt) {
        delete store.challenges[key];
        await saveStore();

        return updateCaptchaMessage({
            content: "Your CAPTCHA expired. Please start again.",
            ephemeral: true
        });
    }

    if (store.cooldowns[key] && Date.now() < store.cooldowns[key]) {
        return updateCaptchaMessage({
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
            captchaReplyInteractions.delete(key);
            await saveStore();

            console.log("[VERIFICATION] Final CAPTCHA attempt failed:", userId);

            delete store.challenges[key];
            captchaReplyInteractions.delete(key);
            await saveStore();

            let kicked = false;
            let kickError = null;

            try {
                console.log("[VERIFICATION] Fetching member:", userId);

                const member = await guild.members.fetch(userId);
                const botMember = await guild.members.fetchMe();

                console.log("[VERIFICATION] Member fetched:", member.user.tag);
                console.log("[VERIFICATION] Bot permissions:", botMember.permissions.toArray());

                if (!botMember.permissions.has("KickMembers")) {
                    throw new Error("Bot is missing Kick Members permission.");
                }

                if (member.id === guild.ownerId) {
                    throw new Error("Cannot kick the server owner.");
                }

                if (
                    botMember.roles.highest.comparePositionTo(
                        member.roles.highest
                    ) <= 0
                ) {
                    throw new Error(
                        "Bot's highest role must be above the member's highest role."
                    );
                }

                console.log("[VERIFICATION] Attempting kick:", userId);

                await member.kick(
                    "Failed both verification CAPTCHA attempts."
                );

                kicked = true;
                console.log("[VERIFICATION] Kick successful:", userId);

            } catch (error) {
                kickError = error;
                console.error(
                    "[VERIFICATION] Kick operation failed:",
                    error.code || "NO_CODE",
                    error.message
                );
            }

            try {
                await updateCaptchaMessage({
                    content: kicked
                        ? "Both CAPTCHA attempts were incorrect. You have been kicked."
                        : "Both CAPTCHA attempts were incorrect, but the kick failed. Please contact server staff.",
                    attachments: [],
                    components: []
                });
            } catch (error) {
                console.error(
                    "[VERIFICATION] Interaction update failed:",
                    error.message
                );
            }

            try {
                await sendLog(
                    guild,
                    config,
                    kicked ? "Verification Failed" : "Verification Kick Failed",
                    "Member: <@" + userId + ">\\n" +
                    (kicked
                        ? "Reason: Both CAPTCHA attempts were incorrect. Member successfully kicked."
                        : "Kick error: " + (kickError?.message || "Unknown error")),
                    kicked ? 0xE74C3C : 0xE67E22
                );
            } catch (error) {
                console.error(
                    "[VERIFICATION] Verification log failed:",
                    error.message
                );
            }

            return;
        }

        // Generate a completely new CAPTCHA for the final attempt.
        const newCode = createCode();
        const newImage = await createCaptchaImage(newCode);

        challenge.hash = hashCode(newCode, key);
        challenge.expiresAt = Date.now() + CAPTCHA_DURATION;

        await saveStore();

        scheduleCaptchaExpiry(key, challenge.expiresAt);

        const newRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("garage_verify:input")
                .setLabel("Enter CAPTCHA")
                .setStyle(ButtonStyle.Success)
        );

        return updateCaptchaMessage({
            content: [
                "Incorrect CAPTCHA. Here is your new challenge.",
                "",
                "-# You have 30 seconds and 1 attempt remaining. Doing nothing cancels the verification process."
            ].join("\n"),
            attachments: [],
            files: [{
                attachment: newImage,
                name: "verification-captcha.png"
            }],
            components: [newRow]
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
        captchaReplyInteractions.delete(key);
        delete store.cooldowns[key];

        store.verified[key] = {
            verifiedAt: Date.now()
        };

        await saveStore();

        await updateCaptchaMessage({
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

        return updateCaptchaMessage({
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


async function refreshVerificationPanels(client) {
    for (const [guildId, config] of Object.entries(store.configs)) {
        if (!config.channelId) continue;

        try {
            const channel = await client.channels.fetch(config.channelId);

            if (!channel || !channel.isTextBased() || !channel.messages) {
                console.error("[VERIFICATION] Invalid panel channel:", config.channelId);
                continue;
            }

            let message = config.panelMessageId
                ? await channel.messages.fetch(config.panelMessageId).catch(() => null)
                : null;

            if (message) {
                await message.edit(createPanel());
                console.log("[VERIFICATION] Panel refreshed for guild:", guildId);
            } else {
                message = await channel.send(createPanel());
                config.panelMessageId = message.id;
                await saveStore();
                console.log("[VERIFICATION] Panel published for guild:", guildId);
            }
        } catch (error) {
            console.error("[VERIFICATION] Panel publish failed for guild:", guildId, error);
        }
    }
}

function setupVerification(client) {
    loadStore().then(() => {
        console.log("[VERIFICATION] Storage loaded.");

        const refresh = () => {
            refreshVerificationPanels(client).catch(error => {
                console.error("[VERIFICATION] Startup panel refresh failed:", error);
            });

            for (const guild of client.guilds.cache.values()) {
                applyUnverifiedVisibility(guild).catch(error => {
                    console.error("[VERIFICATION] Startup visibility sync failed:", guild.id, error);
                });
            }
        };


        if (client.isReady()) {
            refresh();
        } else {
            client.once("ready", refresh);
        }
    }).catch(error => {
        console.error("[VERIFICATION] Storage initialization failed:", error);
    });

    client.on("channelCreate", async channel => {
        if (!channel.guild) return;

        await applyUnverifiedVisibility(channel.guild).catch(error => {
            console.error("[VERIFICATION] New channel visibility sync failed:", error);
        });
    });

    client.on("channelUpdate", async (oldChannel, newChannel) => {
        if (!newChannel.guild) return;
        if (oldChannel.parentId === newChannel.parentId) return;

        await applyUnverifiedVisibility(newChannel.guild).catch(error => {
            console.error("[VERIFICATION] Moved channel visibility sync failed:", error);
        });
    });

    client.on("guildMemberAdd", async member => {
        const config = getConfig(member.guild.id);
        await assignUnverified(member, config);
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

module.exports = { setupVerification, createPanel };
