const { calculate } = require("./systems/calculator");
require("dotenv").config();

const { deployCommands } = require("./deploy-commands");

const { executeModeration, executeModerationInteraction } = require("./systems/moderation/prefix");
const { initializeActivityLogging } = require("./systems/logging/activity");
const {
    registerCommands,
    createHelpEmbed
} = require("./systems/commands/registry");

registerCommands([
    "ban", "kick", "timeout", "untimeout",
    "warn", "warnings", "purge", "lock", "unlock"
], "Moderation", "prefix");

registerCommands([
    "ban", "kick", "timeout", "untimeout",
    "warn", "warnings", "purge", "lock", "unlock"
], "Moderation", "slash");

registerCommands([
    "ping", "calc", "calculator", "help"
], "Prefix Commands", "prefix");

registerCommands([
    "ping", "calculator", "help", "afk"
], "Slash Commands", "slash");

registerCommands([
    "afk set", "afk edit", "afk stats", "afk off", "afk check"
], "Subcommands", "slash");

registerCommands([
    "role", "role-delete", "say"
], "Owner", "prefix");

const {
    Client,
    GatewayIntentBits,
    Events,
    Partials
} = require("discord.js");

const PREFIX = process.env.PREFIX || "!";

const client = new Client({
    partials: [Partials.Message, Partials.Channel, Partials.User, Partials.Reaction, Partials.GuildMember],
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildInvites
    ]
});



initializeActivityLogging(client);

client.once(Events.ClientReady, (readyClient) => {
    console.log("--------------------------------");
    console.log("       DA GARAGE BOT");
    console.log("--------------------------------");
    console.log(`Logged in as ${readyClient.user.tag}`);
    console.log(`Prefix: ${PREFIX}`);
    console.log("Discord gateway: Online");
    console.log("--------------------------------");
});

// AUTOMATIC MEMBER ROLE SYSTEM
const MEMBER_ROLE_ID = "1576964023646162994";

client.on(Events.GuildMemberAdd, async (member) => {
    try {
        const role = await member.guild.roles.fetch(MEMBER_ROLE_ID);

        if (!role) {
            console.error("[Member Role] Configured role was not found.");
            return;
        }

        const botMember =
            member.guild.members.me ||
            await member.guild.members.fetch(client.user.id);

        if (!botMember.permissions.has("ManageRoles")) {
            console.error("[Member Role] Bot is missing Manage Roles permission.");
            return;
        }

        if (role.position >= botMember.roles.highest.position) {
            console.error("[Member Role] Role hierarchy prevents assignment.");
            return;
        }

        if (member.roles.cache.has(MEMBER_ROLE_ID)) return;

        await member.roles.add(role, "Automatic member role on server join");

        console.log(`[Member Role] Assigned to ${member.user.tag}`);
    } catch (error) {
        console.error("[Member Role] Assignment failed:", error);
    }
});

client.on(Events.MessageCreate, async (message) => {
    console.log("[EVENT TRACE]", {
        pid: process.pid,
        listeners: client.listenerCount(Events.MessageCreate),
        messageId: message.id
    });
    console.log("[DEBUG MESSAGE]", {
        id: message.id,
        content: message.content,
        author: message.author.tag
    });
    if (message.author.bot || !message.guild) return;
    const content = message.content.trim();
    const afk = require("./services/afk");
    const { EmbedBuilder } = require("discord.js");

    const afkCommand = content.match(/^\.afk(?:\s+([\s\S]+))?$/i);

    const replyWithAfkNotice = (payload) => {
        const notice =
            "-# ⚠️ Prefix commands may be affected by future Discord platform changes. Please use slash commands where available.\n" +
            "-# Reminder: <t:1815091200:R>";

        if (typeof payload === "string") {
            return message.reply(payload + "\n" + notice);
        }

        const options = { ...payload };
        const embeds = [...(options.embeds || [])];

        if (embeds.length) {
            const embed = require("discord.js").EmbedBuilder.from(embeds[0]);
            const description = embed.data.description || "";
            embed.setDescription(
                (description ? description + "\n\n" : "") + notice
            );
            embeds[0] = embed;
            options.embeds = embeds;
        } else {
            options.content = [options.content, notice]
                .filter(Boolean).join("\n");
        }

        return message.reply(options);
    };

    if (afkCommand) {
        const argument = (afkCommand[1] || "").trim();
        const subcommand = argument.split(/\s+/)[0].toLowerCase();

        if (subcommand === "off") {
            if (!afk.clear(message.author.id)) {
                return replyWithAfkNotice("You are not currently AFK.");
            }

            const embed = new EmbedBuilder()
                .setColor(0x57F287)
                .setDescription("Your AFK status has been removed.")
                .setFooter({ text: "Da Garage AFK" });

            return replyWithAfkNotice({ embeds: [embed] });
        }

        if (subcommand === "edit") {
            const reason = argument.slice(4).trim();

            if (!reason) {
                return replyWithAfkNotice("Usage: .afk edit <reason>");
            }

            const record = afk.edit(message.author.id, reason);

            if (!record) {
                return replyWithAfkNotice("You must be AFK before editing your reason.");
            }

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle("AFK Reason Updated")
                .setDescription("Your AFK reason has been updated.")
                .addFields(
                    { name: "Reason", value: record.reason.slice(0, 1024) },
                    { name: "Original AFK Start", value: "<t:" + record.since + ":R>" }
                )
                .setFooter({ text: "Da Garage AFK" });

            return replyWithAfkNotice({ embeds: [embed] });
        }

        if (subcommand === "stats") {
            const record = afk.get(message.author.id);

            if (!record) {
                return replyWithAfkNotice("You are not currently AFK.");
            }

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle("Your AFK Statistics")
                .setThumbnail(message.author.displayAvatarURL())
                .addFields(
                    { name: "Reason", value: record.reason.slice(0, 1024) },
                    { name: "Started", value: "<t:" + record.since + ":F>", inline: false },
                    { name: "Duration", value: "<t:" + record.since + ":R>", inline: true },
                    { name: "Mentions", value: String(record.mentions), inline: true }
                )
                .setFooter({ text: "Da Garage AFK" });

            return replyWithAfkNotice({ embeds: [embed] });
        }

        const target = message.mentions.users.find(user =>
            !user.bot && user.id !== message.author.id
        );

        if (target) {
            const record = afk.get(target.id);

            if (!record) {
                return replyWithAfkNotice(target.username + " is not AFK.");
            }

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle("AFK Information")
                .setThumbnail(target.displayAvatarURL())
                .setDescription(target.toString() + " is currently AFK.")
                .addFields(
                    { name: "Reason", value: record.reason.slice(0, 1024) },
                    { name: "Since", value: "<t:" + record.since + ":R>", inline: true },
                    { name: "Mentions", value: String(record.mentions), inline: true }
                )
                .setFooter({ text: "Da Garage AFK" });

            return replyWithAfkNotice({
                embeds: [embed],
                allowedMentions: { parse: [] }
            });
        }

        const reason = argument || "No reason provided.";
        const record = afk.set(message.author.id, reason);

        const embed = new EmbedBuilder()
            .setColor(0xFEE75C)
            .setTitle("AFK Enabled")
            .setDescription(message.author.toString() + " is now AFK.")
            .addFields(
                { name: "Reason", value: reason.slice(0, 1024) },
                { name: "Since", value: "<t:" + record.since + ":R>", inline: true }
            )
            .setThumbnail(message.author.displayAvatarURL())
            .setFooter({ text: "Da Garage AFK" });

        return replyWithAfkNotice({
            embeds: [embed],
            allowedMentions: { parse: [] }
        });
    }

    const previousAfk = afk.get(message.author.id);

    if (previousAfk) {
        afk.clear(message.author.id);

        const embed = new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle("Welcome Back")
            .setDescription(message.author.toString() + ", your AFK status has been removed.")
            .setFooter({ text: "Da Garage AFK" });

        await message.reply({
            embeds: [embed],
            allowedMentions: { parse: [] }
        });
    }

    const mentionedAfk = [...message.mentions.users.values()]
        .filter(user => !user.bot && user.id !== message.author.id)
        .map(user => ({
            user,
            record: afk.recordMention(user.id)
        }))
        .filter(entry => entry.record)
        .slice(0, 5);

    if (mentionedAfk.length) {
        const embed = new EmbedBuilder()
            .setColor(0xFEE75C)
            .setTitle("AFK Notice")
            .setDescription("Someone you mentioned is currently AFK.")
            .addFields(
                mentionedAfk.map(({ user, record }) => ({
                    name: user.username,
                    value:
                        "**Reason:** " + record.reason.slice(0, 800) +
                        "\n**Since:** <t:" + record.since + ":R>" +
                        "\n**Mentions:** " + record.mentions,
                    inline: false
                }))
            )
            .setFooter({ text: "Da Garage AFK" });

        await message.reply({
            embeds: [embed],
            allowedMentions: { parse: [] }
        });
    }

    if (!content.startsWith(PREFIX)) return;

    const commandText = content.slice(PREFIX.length).trim();
    if (!commandText) return;

    const parts = commandText.split(/\s+/);
    const command = parts.shift().toLowerCase();
    const args = parts;

    if (command === "help") {
        return message.reply({
            content: "-# ⚠️ Prefix commands may be affected by future Discord platform changes. Please use slash commands where available.\n-# Reminder: <t:1815091200:R>",
            embeds: [createHelpEmbed(PREFIX)]
        });
    }

    if (await executeModeration(message, command, args)) {
        return;
    }

    if (command === "ping") {
        console.log("[PING HANDLER EXECUTED]", {
            messageId: message.id,
            timestamp: new Date().toISOString()
        });

        return message.reply(
            `Pong! ${client.ws.ping}ms\n-# ⚠️ Prefix commands may be affected by future Discord platform changes. Please use slash commands where available.\n-# Reminder: <t:1815091200:R>`
        );
    }

    if (command === "calc" || command === "calculator") {
        const expression = args.join(" ");

        if (!expression) {
            return message.reply(
                "Please provide a calculation. Example: `!calc 25 * 4`"
            );
        }

        try {
            const result = await calculate(expression);

            return message.reply(
                `**Calculator**\nExpression: \`${expression}\`\nResult: \`${result}\``
            );
        } catch (error) {
            return message.reply(
                `Calculation error: ${error.message}`
            );
        }
    }
});

console.log(
    "[DIAGNOSTIC] MessageCreate listeners:",
    client.listenerCount(Events.MessageCreate)
);

client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === "help") {
        return interaction.reply({
            embeds: [createHelpEmbed(PREFIX)],
            ephemeral: true
        });
    }

    if (interaction.commandName === "afk") {
        const afk = require("./services/afk");
        const { EmbedBuilder } = require("discord.js");
        const subcommand = interaction.options.getSubcommand();
        const user = interaction.user;

        if (subcommand === "set") {
            const reason = interaction.options.getString("reason") || "No reason provided.";
            const record = afk.set(user.id, reason);

            const embed = new EmbedBuilder()
                .setColor(0xFEE75C)
                .setTitle("AFK Enabled")
                .setDescription("Your AFK status is now enabled.")
                .addFields(
                    { name: "Reason", value: reason.slice(0, 1024) },
                    { name: "Since", value: "<t:" + record.since + ":R>", inline: true }
                )
                .setThumbnail(user.displayAvatarURL())
                .setFooter({ text: "Da Garage AFK" });

            return interaction.reply({
                embeds: [embed],
                ephemeral: true,
                allowedMentions: { parse: [] }
            });
        }

        if (subcommand === "edit") {
            const reason = interaction.options.getString("reason");
            const record = afk.edit(user.id, reason);

            if (!record) {
                return interaction.reply({
                    content: "You must be AFK before editing your reason.",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle("AFK Reason Updated")
                .setDescription("Your AFK reason has been updated.")
                .addFields(
                    { name: "Reason", value: record.reason.slice(0, 1024) },
                    { name: "Original AFK Start", value: "<t:" + record.since + ":R>" }
                )
                .setFooter({ text: "Da Garage AFK" });

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (subcommand === "stats") {
            const record = afk.get(user.id);

            if (!record) {
                return interaction.reply({
                    content: "You are not currently AFK.",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle("Your AFK Statistics")
                .setThumbnail(user.displayAvatarURL())
                .addFields(
                    { name: "Reason", value: record.reason.slice(0, 1024) },
                    { name: "Started", value: "<t:" + record.since + ":F>" },
                    { name: "Duration", value: "<t:" + record.since + ":R>", inline: true },
                    { name: "Mentions", value: String(record.mentions), inline: true }
                )
                .setFooter({ text: "Da Garage AFK" });

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (subcommand === "off") {
            if (!afk.clear(user.id)) {
                return interaction.reply({
                    content: "You are not currently AFK.",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setColor(0x57F287)
                .setDescription("Your AFK status has been removed.")
                .setFooter({ text: "Da Garage AFK" });

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (subcommand === "check") {
            const target = interaction.options.getUser("user");
            const record = afk.get(target.id);

            if (!record) {
                return interaction.reply({
                    content: target.username + " is not AFK.",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle("AFK Information")
                .setThumbnail(target.displayAvatarURL())
                .setDescription(target.username + " is currently AFK.")
                .addFields(
                    { name: "Reason", value: record.reason.slice(0, 1024) },
                    { name: "Since", value: "<t:" + record.since + ":R>", inline: true },
                    { name: "Mentions", value: String(record.mentions), inline: true }
                )
                .setFooter({ text: "Da Garage AFK" });

            return interaction.reply({
                embeds: [embed],
                ephemeral: true,
                allowedMentions: { parse: [] }
            });
        }
    }

    const moderationCommands = [
        "ban", "kick", "timeout", "untimeout",
        "warn", "warnings", "purge", "lock", "unlock"
    ];

    if (moderationCommands.includes(interaction.commandName)) {
        try {
            await executeModerationInteraction(
                interaction,
                interaction.commandName
            );
        } catch (error) {
            console.error(
                `[Slash Moderation] ${interaction.commandName}:`,
                error
            );

            const response = {
                content: "The moderation command failed. Check the bot's permissions and role hierarchy.",
                ephemeral: true
            };

            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(response).catch(() => {});
            } else {
                await interaction.reply(response).catch(() => {});
            }
        }

        return;
    }

    if (interaction.commandName === "say") {
        const ownerRoleIds = (process.env.OWNER_ROLE_IDS || "").split(",").map(id => id.trim()).filter(Boolean);

        if (!interaction.inGuild() || ownerRoleIds.length === 0) {
            return interaction.reply({ content: "You are not authorized to use this command.", ephemeral: true });
        }

        const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        if (!member || !ownerRoleIds.some(id => member.roles.cache.has(id))) {
            return interaction.reply({ content: "You are not authorized to use this command.", ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const { EmbedBuilder, ChannelType, PermissionFlagsBits } = require("discord.js");
            const opts = interaction.options;
            const text = opts.getString("text");
            const embedEnabled = opts.getBoolean("embed") ?? false;
            const description = opts.getString("description");
            const title = opts.getString("title");
            const footer = opts.getString("footer");
            const author = opts.getString("author");
            const thumbnail = opts.getString("thumbnail");
            const image = opts.getString("image");
            const url = opts.getString("url");
            const color = opts.getString("color");
            const replyId = opts.getString("reply_to");
            const mention = opts.getBoolean("mention") ?? false;
            const deleteAfter = opts.getInteger("delete_after");
            const timestamp = opts.getBoolean("timestamp") ?? false;
            const fieldName = opts.getString("field_name");
            const fieldValue = opts.getString("field_value");
            const fieldInline = opts.getBoolean("field_inline") ?? false;
            const channel = opts.getChannel("channel") || interaction.channel;

            if (!channel || !channel.isTextBased() || channel.guildId !== interaction.guildId || typeof channel.send !== "function") {
                return interaction.editReply("Invalid destination channel.");
            }
            if (!embedEnabled && !text) return interaction.editReply("Provide text or enable embed.");
            if (embedEnabled && !text && !description && !title && !fieldName && !author) return interaction.editReply("Your embed has no content.");
            if (Boolean(fieldName) !== Boolean(fieldValue)) return interaction.editReply("Provide both field_name and field_value.");
            if (color && !/^#?[0-9a-fA-F]{6}$/.test(color)) return interaction.editReply("Invalid hex color. Example: #FF0000.");
            if (replyId && !/^\d{17,20}$/.test(replyId)) return interaction.editReply("Invalid reply_to message ID.");

            const botMember = interaction.guild.members.me;
            const permissions = channel.permissionsFor(botMember);
            if (!permissions || !permissions.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
                return interaction.editReply("I cannot view or send messages in that channel.");
            }

            const payload = { allowedMentions: { parse: mention ? ["users", "roles"] : [], repliedUser: mention } };

            if (embedEnabled) {
                if (!permissions.has(PermissionFlagsBits.EmbedLinks)) return interaction.editReply("I need Embed Links permission in that channel.");
                const embed = new EmbedBuilder();
                if (title) embed.setTitle(title);
                if (description) embed.setDescription(description);
                else if (text && !title && !fieldName) embed.setDescription(text);
                if (footer) embed.setFooter({ text: footer });
                if (author) embed.setAuthor({ name: author });
                if (thumbnail) embed.setThumbnail(thumbnail);
                if (image) embed.setImage(image);
                if (url) embed.setURL(url);
                if (color) embed.setColor(parseInt(color.replace("#", ""), 16));
                if (timestamp) embed.setTimestamp();
                if (fieldName && fieldValue) embed.addFields({ name: fieldName, value: fieldValue, inline: fieldInline });
                payload.embeds = [embed];
            }

            if (text && (!embedEnabled || description || title || fieldName)) payload.content = text;

            let sent;
            if (replyId) {
                if (!permissions.has(PermissionFlagsBits.ReadMessageHistory)) return interaction.editReply("I need Read Message History permission to reply.");
                const target = await channel.messages.fetch(replyId).catch(() => null);
                if (!target) return interaction.editReply("Could not find that message in the destination channel.");
                sent = await target.reply(payload);
            } else {
                sent = await channel.send(payload);
            }

            if (deleteAfter) setTimeout(() => sent.delete().catch(() => {}), deleteAfter * 1000);
            return interaction.editReply("Message sent successfully.");
        } catch (error) {
            console.error("[/say]", error);
            return interaction.editReply("Failed to send the message. Check channel permissions, URLs, and embed options.").catch(() => {});
        }
    }

    if (interaction.commandName === "ping") {
        return interaction.reply({
            content: `Pong! ${client.ws.ping}ms`,
            ephemeral: true
        });
    }

    if (interaction.commandName === "calculator") {
        const expression = interaction.options.getString(
            "expression"
        );

        await interaction.deferReply({
            ephemeral: true
        });

        try {
            const result = await calculate(expression);

            return interaction.editReply(
                `**Calculator**\nExpression: \`${expression}\`\nResult: \`${result}\``
            );
        } catch (error) {
            return interaction.editReply(
                `Calculation error: ${error.message}`
            );
        }
    }
});

client.on(Events.Error, (error) => {
    console.error("[Discord Client Error]", error);
});

if (!process.env.DISCORD_TOKEN) {
    console.error("Missing DISCORD_TOKEN in .env");
    process.exit(1);
}

require("./reaction-roles").registerReactionRoles(client);


require("./systems/presence").initializePresence(client);
require("./systems/status-api").startStatusApi(client);

deployCommands()
    .then(() => {
        console.log("[COMMANDS] Global slash commands registered.");
        return client.login(process.env.DISCORD_TOKEN);
    })
    .catch(error => {
        console.error("[COMMANDS] Startup registration failed:", error);
        process.exit(1);
    });
