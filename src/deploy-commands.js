require("dotenv").config();

const {
    REST,
    Routes,
    SlashCommandBuilder,
    ChannelType,
    PermissionFlagsBits
} = require("discord.js");

const commands = [
    new SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check the bot's latency"),

    new SlashCommandBuilder()
        .setName("calculator")
        .setDescription("Calculate a mathematical expression")
        .addStringOption(option =>
            option.setName("expression")
                .setDescription("Mathematical expression")
                .setRequired(true)
                .setMaxLength(200)
        ),

    new SlashCommandBuilder()
        .setName("ban")
        .setDescription("Ban a server member")
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
        .addUserOption(option =>
            option.setName("user").setDescription("Member to ban").setRequired(true)
        )
        .addStringOption(option =>
            option.setName("reason").setDescription("Reason for the ban").setMaxLength(500)
        ),

    new SlashCommandBuilder()
        .setName("kick")
        .setDescription("Kick a server member")
        .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
        .addUserOption(option =>
            option.setName("user").setDescription("Member to kick").setRequired(true)
        )
        .addStringOption(option =>
            option.setName("reason").setDescription("Reason for the kick").setMaxLength(500)
        ),

    new SlashCommandBuilder()
        .setName("timeout")
        .setDescription("Timeout a server member")
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(option =>
            option.setName("user").setDescription("Member to timeout").setRequired(true)
        )
        .addStringOption(option =>
            option.setName("duration").setDescription("Duration, e.g. 10m, 2h, 1d").setRequired(true)
        )
        .addStringOption(option =>
            option.setName("reason").setDescription("Reason").setMaxLength(500)
        ),

    new SlashCommandBuilder()
        .setName("untimeout")
        .setDescription("Remove a member's timeout")
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(option =>
            option.setName("user").setDescription("Member").setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("warn")
        .setDescription("Warn a server member")
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(option =>
            option.setName("user").setDescription("Member to warn").setRequired(true)
        )
        .addStringOption(option =>
            option.setName("reason").setDescription("Reason").setMaxLength(500)
        ),

    new SlashCommandBuilder()
        .setName("warnings")
        .setDescription("View a member's warnings")
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(option =>
            option.setName("user").setDescription("Member").setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("purge")
        .setDescription("Delete recent messages")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addIntegerOption(option =>
            option.setName("amount")
                .setDescription("Number of messages to delete (1-100)")
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(100)
        ),

    new SlashCommandBuilder()
        .setName("lock")
        .setDescription("Lock this channel")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

    new SlashCommandBuilder()
        .setName("unlock")
        .setDescription("Unlock this channel")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    new SlashCommandBuilder()
        .setName("afk")
        .setDescription("Manage your AFK status")
        .addSubcommand(subcommand =>
            subcommand.setName("set")
                .setDescription("Enable your AFK status")
                .addStringOption(option =>
                    option.setName("reason")
                        .setDescription("Why you are AFK")
                        .setMaxLength(1000)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("edit")
                .setDescription("Edit your AFK reason")
                .addStringOption(option =>
                    option.setName("reason")
                        .setDescription("Your new AFK reason")
                        .setRequired(true)
                        .setMaxLength(1000)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("stats")
                .setDescription("View your AFK statistics")
        )
        .addSubcommand(subcommand =>
            subcommand.setName("off")
                .setDescription("Remove your AFK status")
        )
        .addSubcommand(subcommand =>
            subcommand.setName("check")
                .setDescription("Check another user's AFK status")
                .addUserOption(option =>
                    option.setName("user")
                        .setDescription("User to check")
                        .setRequired(true)
                )
        ),

    new SlashCommandBuilder()
        .setName("help")
        .setDescription("Show available commands"),

    new SlashCommandBuilder()
        .setName("say")
        .setDescription("Send a custom message or embed")
        .addStringOption(o => o.setName("text").setDescription("Message content").setMaxLength(2000))
        .addChannelOption(o => o.setName("channel").setDescription("Destination channel").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addBooleanOption(o => o.setName("embed").setDescription("Send as an embed"))
        .addStringOption(o => o.setName("color").setDescription("Embed hex color, e.g. #FF0000").setMaxLength(7))
        .addStringOption(o => o.setName("title").setDescription("Embed title").setMaxLength(256))
        .addStringOption(o => o.setName("description").setDescription("Embed description").setMaxLength(4096))
        .addStringOption(o => o.setName("footer").setDescription("Embed footer").setMaxLength(2048))
        .addStringOption(o => o.setName("author").setDescription("Embed author").setMaxLength(256))
        .addStringOption(o => o.setName("thumbnail").setDescription("Thumbnail URL").setMaxLength(4000))
        .addStringOption(o => o.setName("image").setDescription("Image URL").setMaxLength(4000))
        .addStringOption(o => o.setName("url").setDescription("Embed title URL").setMaxLength(4000))
        .addStringOption(o => o.setName("reply_to").setDescription("Message ID to reply to").setMaxLength(20))
        .addBooleanOption(o => o.setName("mention").setDescription("Allow user and role mentions"))
        .addIntegerOption(o => o.setName("delete_after").setDescription("Delete sent message after seconds").setMinValue(1).setMaxValue(86400))
        .addBooleanOption(o => o.setName("timestamp").setDescription("Add embed timestamp"))
        .addStringOption(o => o.setName("field_name").setDescription("Optional embed field name").setMaxLength(256))
        .addStringOption(o => o.setName("field_value").setDescription("Optional embed field value").setMaxLength(1024))
        .addBooleanOption(o => o.setName("field_inline").setDescription("Display field inline")),
].map(command => command.toJSON());

async function deploy() {
    const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;

    if (!DISCORD_TOKEN || !CLIENT_ID) {
        throw new Error("DISCORD_TOKEN or CLIENT_ID is missing from .env");
    }

    const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

    await rest.put(
        Routes.applicationCommands(CLIENT_ID),
        { body: commands }
    );

    console.log("Successfully registered global application commands.");

    if (GUILD_ID) {
        await rest.put(
            Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
            { body: [] }
        );

        console.log("Removed old guild-specific commands.");
    }
}

module.exports = { deployCommands: deploy };

if (require.main === module) {
    deploy().catch(error => {
        console.error("Global command deployment failed:", error);
        process.exitCode = 1;
    });
}
