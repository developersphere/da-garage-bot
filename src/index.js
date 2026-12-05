const { calculate } = require("./systems/calculator");
require("dotenv").config();

const { executeModeration, executeModerationInteraction } = require("./systems/moderation/prefix");
const { initializeActivityLogging } = require("./systems/logging/activity");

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
    console.log("[DEBUG MESSAGE]", {
        id: message.id,
        content: message.content,
        author: message.author.tag
    });
    if (message.author.bot || !message.guild) return;
    const content = message.content.trim();

    if (!content.startsWith(PREFIX)) return;

    const commandText = content.slice(PREFIX.length).trim();
    if (!commandText) return;

    const parts = commandText.split(/\s+/);
    const command = parts.shift().toLowerCase();
    const args = parts;

    if (await executeModeration(message, command, args)) {
        return;
    }

    if (command === "ping") {
        console.log("[PING HANDLER EXECUTED]", {
            messageId: message.id,
            timestamp: new Date().toISOString()
        });

        return message.reply(
            `Pong! ${client.ws.ping}ms`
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
require("./applications").registerApplications(client);
require("../verification").setupVerification(client);

require("./systems/presence").initializePresence(client);

client.login(process.env.DISCORD_TOKEN);
