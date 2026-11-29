require("dotenv").config();

const {
    REST,
    Routes,
    SlashCommandBuilder,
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
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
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

deploy().catch(error => {
    console.error("Global command deployment failed:", error);
    process.exitCode = 1;
});
