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
    partials: [Partials.Message, Partials.Channel, Partials.User, Partials.GuildMember],
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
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

client.on(Events.MessageCreate, async (message) => {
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

    if (command === "help") {
        return message.reply({
            embeds: [{
                color: 0x5865F2,
                title: "Da Garage | Commands",
                description: "Available prefix commands.",
                fields: [
                    {
                        name: "General",
                        value: "`!help` - Command list\\n`!ping` - Bot latency"
                    },
                    {
                        name: "Calculator",
                        value: "`!calc <expression>` - Calculate\\n`!calculator <expression>` - Calculator alias"
                    },
                    {
                        name: "Moderation",
                        value: "`!ban @user [reason]` - Ban\\n`!kick @user [reason]` - Kick\\n`!timeout @user 10m [reason]` - Timeout\\n`!untimeout @user` - Remove timeout\\n`!warn @user [reason]` - Warn\\n`!warnings @user` - View warnings\\n`!purge 20` - Delete messages\\n`!lock` - Lock channel\\n`!unlock` - Unlock channel"
                    }
                ],
                footer: {
                    text: "Da Garage"
                }
            }]
        });
    }

    if (command === "ping") {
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

client.login(process.env.DISCORD_TOKEN);
