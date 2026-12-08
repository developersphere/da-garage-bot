const { EmbedBuilder } = require("discord.js");

const commands = new Map();

function registerCommand(name, category, type) {
    if (!name || !category || !["prefix", "slash"].includes(type)) {
        throw new TypeError("Invalid command registration.");
    }

    const key = `${type}:${name}`;

    commands.set(key, {
        name,
        category,
        type
    });
}

function registerCommands(names, category, type) {
    for (const name of names) {
        registerCommand(name, category, type);
    }
}

function createHelpEmbed(prefix = "!") {
    const categories = new Map();

    for (const command of commands.values()) {
        if (!categories.has(command.category)) {
            categories.set(command.category, []);
        }

        const displayName = command.type === "slash"
            ? `/${command.name}`
            : `${prefix}${command.name}`;

        categories.get(command.category).push(displayName);
    }

    const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle("Da Garage Commands")
        .setDescription("Available commands");

    for (const [category, names] of categories) {
        embed.addFields({
            name: category,
            value: names.sort().join(" • ").slice(0, 1024) || "None",
            inline: false
        });
    }

    embed.setFooter({ text: "Da Garage Bot" });

    return embed;
}

module.exports = {
    registerCommand,
    registerCommands,
    createHelpEmbed
};
