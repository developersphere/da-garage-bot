const {
    PermissionFlagsBits,
    EmbedBuilder
} = require("discord.js");

const fs = require("node:fs");
const path = require("node:path");

const WARNING_FILE = path.join(
    process.cwd(),
    "data",
    "warnings.json"
);

const PREFIX_NOTICE =
    "-# ⚠️ Prefix commands may be affected by future Discord platform changes. Please use slash commands where available.\n" +
    "-# Reminder: <t:1815091200:R>";

async function replyWithNotice(message, payload) {
    if (typeof payload === "string") {
        return message.reply(payload + "\n" + PREFIX_NOTICE);
    }

    const options = { ...payload };
    const embeds = [...(options.embeds || [])];

    if (embeds.length) {
        const first = EmbedBuilder.from(embeds[0]);
        const description = first.data.description || "";

        first.setDescription(
            (description ? description + "\n\n" : "") + PREFIX_NOTICE
        );

        embeds[0] = first;
        options.embeds = embeds;
    } else {
        options.content = [options.content, PREFIX_NOTICE]
            .filter(Boolean)
            .join("\n");
    }

    return message.reply(options);
}

function loadWarnings() {
    try {
        if (!fs.existsSync(WARNING_FILE)) {
            return {};
        }

        return JSON.parse(
            fs.readFileSync(WARNING_FILE, "utf8")
        );
    } catch (error) {
        console.error("[Moderation] Warning database error:", error);
        return null;
    }
}

function saveWarnings(data) {
    fs.mkdirSync(path.dirname(WARNING_FILE), {
        recursive: true
    });

    const temporaryFile = `${WARNING_FILE}.tmp`;

    fs.writeFileSync(
        temporaryFile,
        JSON.stringify(data, null, 2)
    );

    fs.renameSync(temporaryFile, WARNING_FILE);
}

const OWNER_ROLE_IDS = (process.env.OWNER_ROLE_IDS || "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean);

function hasPermission(message, permission) {
    const member = message.member;

    if (!member) return false;

    const isOwnerRole = OWNER_ROLE_IDS.some(roleId =>
        member.roles.cache.has(roleId)
    );

    return (
        isOwnerRole ||
        member.permissions.has(permission)
    );
}

function parseDuration(input) {
    if (typeof input !== "string") return null;

    const match = input.match(/^(\d+)(s|m|h|d)$/i);

    if (!match) return null;

    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();

    const multipliers = {
        s: 1000,
        m: 60000,
        h: 3600000,
        d: 86400000
    };

    const duration = amount * multipliers[unit];

    if (!Number.isSafeInteger(duration)) return null;

    if (duration < 1000 || duration > 28 * 86400000) {
        return null;
    }

    return duration;
}

function getTarget(message, argument) {
    const id = argument?.replace(/[<@!>]/g, "");

    if (!/^\d{17,20}$/.test(id || "")) {
        return null;
    }

    return message.guild.members.fetch(id).catch(() => null);
}

function canModerate(message, target) {
    if (!target) return "Member not found.";

    if (target.id === message.author.id) {
        return "You cannot moderate yourself.";
    }

    if (target.id === message.guild.ownerId) {
        return "You cannot moderate the server owner.";
    }

    if (
        target.roles.highest.comparePositionTo(
            message.member.roles.highest
        ) >= 0 &&
        message.guild.ownerId !== message.author.id
    ) {
        return "Your highest role must be above the target's highest role.";
    }

    if (!target.manageable && !target.bannable && !target.kickable) {
        return "I cannot moderate this member due to role hierarchy.";
    }

    return null;
}

function createEmbed(title, description, color = 0x5865F2) {
    return new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(description)
        .setFooter({ text: "Da Garage Moderation" })
        .setTimestamp();
}

const MODERATION_LOG_CHANNEL_ID = "1576641517492240525";

async function logModeration(message, command, args) {
    try {
        const channel = await message.guild.channels.fetch(
            MODERATION_LOG_CHANNEL_ID
        );

        if (!channel || !channel.isTextBased() || !channel.send) {
            throw new Error("Moderation log channel is unavailable.");
        }

        const target = args[0] || "Not specified";
        const argumentText = args.join(" ").slice(0, 1000) || "None";

        const embed = new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle("Moderation Command Executed")
            .addFields(
                {
                    name: "Command",
                    value: `${message.isInteraction ? "/" : "!"}${command}`,
                    inline: true
                },
                {
                    name: "Moderator",
                    value: `${message.author.tag} (${message.author.id})`
                },
                {
                    name: "Target",
                    value: target.slice(0, 100),
                    inline: true
                },
                {
                    name: "Arguments",
                    value: argumentText
                },
                {
                    name: "Channel",
                    value: `<#${message.channel.id}>`,
                    inline: true
                },
                {
                    name: "Status",
                    value: "Command invoked",
                    inline: true
                }
            )
            .setTimestamp()
            .setFooter({ text: "Da Garage | Moderation Logs" });

        await channel.send({
            embeds: [embed],
            allowedMentions: { parse: [] }
        });

    } catch (error) {
        console.error("[Moderation Logging]", error);
    }
}

async function executeModeration(message, command, args) {

   console.log("[MODERATION TRACE]", {
       messageId: message.id,
       command,
       timestamp: new Date().toISOString()
   });

    const commands = [
        "ban",
        "kick",
        "timeout",
        "untimeout",
        "warn",
        "warnings",
        "purge",
        "lock",
        "unlock",
        "role",
        "role-delete"
    ];

    if (!commands.includes(command)) return false;

    await logModeration(message, command, args);

    const permissions = {
        ban: PermissionFlagsBits.BanMembers,
        kick: PermissionFlagsBits.KickMembers,
        timeout: PermissionFlagsBits.ModerateMembers,
        untimeout: PermissionFlagsBits.ModerateMembers,
        warn: PermissionFlagsBits.ModerateMembers,
        warnings: PermissionFlagsBits.ModerateMembers,
        purge: PermissionFlagsBits.ManageMessages,
        lock: PermissionFlagsBits.ManageRoles,
        unlock: PermissionFlagsBits.ManageRoles,
        role: PermissionFlagsBits.ManageRoles,
        "role-delete": PermissionFlagsBits.ManageRoles
    };

    if (!hasPermission(message, permissions[command])) {
        await replyWithNotice(message, 
            "You do not have permission to use this command."
        );
        return true;
    }

    if (!message.guild.members.me.permissions.has(
        command === "ban" ? PermissionFlagsBits.BanMembers :
        command === "kick" ? PermissionFlagsBits.KickMembers :
        command === "timeout" || command === "untimeout" ?
            PermissionFlagsBits.ModerateMembers :
        command === "purge" ? PermissionFlagsBits.ManageMessages :
        command === "role" || command === "role-delete" ? PermissionFlagsBits.ManageRoles :
        PermissionFlagsBits.ManageChannels
    )) {
        await replyWithNotice(message, 
            "I am missing the required Discord permission."
        );
        return true;
    }

    try {
        if (command === "purge") {
            const amount = Number(args[0]);

            if (
                !Number.isInteger(amount) ||
                amount < 1 ||
                amount > 100
            ) {
                await replyWithNotice(message, 
                    "Usage: `!purge <1-100>`"
                );
                return true;
            }

            const deleted = await message.channel.bulkDelete(
                amount,
                true
            );

            const response = await message.channel.send(
                `Deleted ${deleted.size} messages.`
            );

            setTimeout(() => {
                response.delete().catch(() => {});
            }, 5000);

            return true;
        }

        if (command === "lock" || command === "unlock") {
            const everyone = message.guild.roles.everyone;

            await message.channel.permissionOverwrites.edit(
                everyone,
                {
                    SendMessages: command === "lock" ? false : null
                }
            );

            await replyWithNotice(message, 
                command === "lock"
                    ? "This channel has been locked."
                    : "This channel has been unlocked."
            );

            return true;
        }

        if (command === "role" || command === "role-delete") {
            const removing = command === "role-delete";

            if (message.author.id !== "1528670298755567676") {
                await replyWithNotice(message, 
                    "You are not authorized to use this command."
                );
                return true;
            }

            const roleIdsInput = args[args.length - 1] || "";
            const targetsInput = args.slice(0, -1).join(" ").trim();
            const roleIds = [...new Set(
                roleIdsInput.split(",").map(id => id.trim()).filter(Boolean)
            )];

            if (
                !roleIds.length ||
                roleIds.some(id => !/^\d{17,20}$/.test(id)) ||
                (!removing && roleIds.length !== 1) ||
                !targetsInput
            ) {
                await replyWithNotice(message, 
                    `Usage: !${command} username, username ROLE_ID${removing ? ",ROLE_ID_2" : ""}\n` +
                    `Use @all to ${removing ? "remove" : "assign"} the role${removing ? "s" : ""} for all manageable members.`
                );
                return true;
            }

            const roles = [];

            for (const roleId of roleIds) {
                const role = await message.guild.roles.fetch(roleId).catch(() => null);

                if (!role || role.id === message.guild.id || role.managed) {
                    await replyWithNotice(message, `Role ${roleId} is invalid or cannot be modified.`);
                    return true;
                }

                if (
                    message.guild.ownerId !== message.author.id &&
                    role.position >= message.member.roles.highest.position
                ) {
                    await replyWithNotice(message, 
                        `Your highest role must be above "${role.name}".`
                    );
                    return true;
                }

                if (!role.editable) {
                    await replyWithNotice(message, 
                        `I cannot modify "${role.name}". Check my role hierarchy.`
                    );
                    return true;
                }

                roles.push(role);
            }

            const allMembers = targetsInput.toLowerCase() === "@all";
            const members = [];

            if (allMembers) {
                await message.guild.members.fetch();

                members.push(...message.guild.members.cache.values());
            } else {
                await message.guild.members.fetch();

                const identifiers = targetsInput.split(",")
                    .map(value => value.trim())
                    .filter(Boolean);

                for (const identifier of identifiers) {
                    const id = identifier.replace(/[<@!>]/g, "");

                    let member = null;

                    if (/^\d{17,20}$/.test(id)) {
                        member = message.guild.members.cache.get(id) || null;
                    } else {
                        const matches = message.guild.members.cache.filter(m =>
                            m.user.username.toLowerCase() === identifier.toLowerCase() ||
                            m.displayName.toLowerCase() === identifier.toLowerCase() ||
                            (m.user.globalName || "").toLowerCase() === identifier.toLowerCase()
                        );

                        if (matches.size === 1) {
                            member = matches.first();
                        } else if (matches.size > 1) {
                            await replyWithNotice(message, 
                                `"${identifier}" matches multiple members. Use their mention or ID.`
                            );
                            return true;
                        }
                    }

                    if (member) members.push(member);
                }
            }

            if (!members.length) {
                await replyWithNotice(message, "No matching members were found.");
                return true;
            }

            let assigned = 0;
            let skipped = 0;

            for (const member of members) {
                for (const role of roles) {
                    if (
                        (removing ? !member.roles.cache.has(role.id) : member.roles.cache.has(role.id)) ||
                        !member.manageable ||
                        member.id === message.guild.ownerId
                    ) {
                        skipped++;
                        continue;
                    }

                    try {
                        if (removing) {
                            await member.roles.remove(
                                role,
                                `Role removed by ${message.author.tag}`
                            );
                        } else {
                            await member.roles.add(
                                role,
                                `Role assigned by ${message.author.tag}`
                            );
                        }

                        assigned++;
                    } catch (error) {
                        skipped++;
                        console.error(
                            `[Moderation] Could not modify ${role.name} for ${member.user.tag}:`,
                            error
                        );
                    }
                }
            }

            await replyWithNotice(message, {
                embeds: [
                    createEmbed(
                        removing ? "Role Removal Complete" : "Role Assignment Complete",
                        `**Roles:** ${roles.map(role => role.name).join(", ")}\n**${removing ? "Removed" : "Assigned"}:** ${assigned}\n**Skipped:** ${skipped}`,
                        0x2ECC71
                    )
                ]
            });

            return true;
        }

        if (command === "ban") {
            const target = await getTarget(message, args[0]);

            if (!target) {
                await replyWithNotice(message, "Usage: `!ban @user [reason]`");
                return true;
            }

            const hierarchyError = canModerate(message, target);

            if (hierarchyError) {
                await replyWithNotice(message, hierarchyError);
                return true;
            }

            if (!target.bannable) {
                await replyWithNotice(message, "I cannot ban this member.");
                return true;
            }

            const reason = args.slice(1).join(" ") || "No reason provided.";

            await target.ban({
                reason: `${reason} | Moderator: ${message.author.tag}`
            });

            await replyWithNotice(message, {
                embeds: [
                    createEmbed(
                        "Member Banned",
                        `**User:** ${target.user.tag}\n**Reason:** ${reason}`,
                        0xE74C3C
                    )
                ]
            });

            return true;
        }

        if (command === "kick") {
            const target = await getTarget(message, args[0]);

            if (!target) {
                await replyWithNotice(message, "Usage: `!kick @user [reason]`");
                return true;
            }

            const hierarchyError = canModerate(message, target);

            if (hierarchyError) {
                await replyWithNotice(message, hierarchyError);
                return true;
            }

            if (!target.kickable) {
                await replyWithNotice(message, "I cannot kick this member.");
                return true;
            }

            const reason = args.slice(1).join(" ") || "No reason provided.";

            await target.kick(
                `${reason} | Moderator: ${message.author.tag}`
            );

            await replyWithNotice(message, {
                embeds: [
                    createEmbed(
                        "Member Kicked",
                        `**User:** ${target.user.tag}\n**Reason:** ${reason}`,
                        0xE67E22
                    )
                ]
            });

            return true;
        }

        if (command === "timeout") {
            const target = await getTarget(message, args[0]);
            const duration = parseDuration(args[1]);

            if (!target || !duration) {
                await replyWithNotice(message, 
                    "Usage: `!timeout @user <duration> [reason]`\nExample: `!timeout @user 10m Spam`"
                );
                return true;
            }

            const hierarchyError = canModerate(message, target);

            if (hierarchyError) {
                await replyWithNotice(message, hierarchyError);
                return true;
            }

            if (!target.moderatable) {
                await replyWithNotice(message, "I cannot timeout this member.");
                return true;
            }

            const reason = args.slice(2).join(" ") || "No reason provided.";

            await target.timeout(
                duration,
                `${reason} | Moderator: ${message.author.tag}`
            );

            await replyWithNotice(message, {
                embeds: [
                    createEmbed(
                        "Member Timed Out",
                        `**User:** ${target.user.tag}\n**Duration:** ${args[1]}\n**Reason:** ${reason}`,
                        0xF1C40F
                    )
                ]
            });

            return true;
        }

        if (command === "untimeout") {
            const target = await getTarget(message, args[0]);

            if (!target) {
                await replyWithNotice(message, "Usage: `!untimeout @user`");
                return true;
            }

            const hierarchyError = canModerate(message, target);

            if (hierarchyError) {
                await replyWithNotice(message, hierarchyError);
                return true;
            }

            if (!target.moderatable) {
                await replyWithNotice(message, "I cannot modify this member's timeout.");
                return true;
            }

            await target.timeout(
                null,
                `Timeout removed by ${message.author.tag}`
            );

            await replyWithNotice(message, 
                `Timeout removed for **${target.user.tag}**.`
            );

            return true;
        }

        if (command === "warn") {
            const target = await getTarget(message, args[0]);

            if (!target) {
                await replyWithNotice(message, "Usage: `!warn @user [reason]`");
                return true;
            }

            const hierarchyError = canModerate(message, target);

            if (hierarchyError) {
                await replyWithNotice(message, hierarchyError);
                return true;
            }

            const warnings = loadWarnings();

            if (!warnings) {
                await replyWithNotice(message, "Warning database could not be loaded.");
                return true;
            }

            const reason = args.slice(1).join(" ") || "No reason provided.";
            const key = `${message.guild.id}:${target.id}`;

            if (!warnings[key]) warnings[key] = [];

            warnings[key].push({
                reason,
                moderator: message.author.id,
                date: new Date().toISOString()
            });

            saveWarnings(warnings);

            await replyWithNotice(message, {
                embeds: [
                    createEmbed(
                        "Member Warned",
                        `**User:** ${target.user.tag}\n**Reason:** ${reason}\n**Total warnings:** ${warnings[key].length}`,
                        0xF1C40F
                    )
                ]
            });

            return true;
        }

        if (command === "warnings") {
            const target = await getTarget(message, args[0]);

            if (!target) {
                await replyWithNotice(message, "Usage: `!warnings @user`");
                return true;
            }

            const warnings = loadWarnings();

            if (!warnings) {
                await replyWithNotice(message, "Warning database could not be loaded.");
                return true;
            }

            const records =
                warnings[`${message.guild.id}:${target.id}`] || [];

            if (!records.length) {
                await replyWithNotice(message, 
                    `**${target.user.tag}** has no warnings.`
                );
                return true;
            }

            const description = records
                .slice(-15)
                .map((warning, index) => {
                    const date = new Date(warning.date).toLocaleDateString();

                    return `**${index + 1}.** ${warning.reason}\nModerator: <@${warning.moderator}> | ${date}`;
                })
                .join("\n\n");

            await replyWithNotice(message, {
                embeds: [
                    createEmbed(
                        `Warnings: ${target.user.tag}`,
                        description,
                        0xF1C40F
                    )
                ]
            });

            return true;
        }

    } catch (error) {
        console.error(`[Moderation] ${command}:`, error);

        await replyWithNotice(message, 
            "The moderation command failed. Check my permissions and role hierarchy."
        ).catch(() => {});
    }

    return true;
}


async function executeModerationInteraction(interaction, command) {
    const member = await interaction.guild.members.fetch(
        interaction.user.id
    );

    const args = [];
    const user = interaction.options.getUser("user");

    if (user) args.push(user.id);

    if (command === "timeout") {
        args.push(interaction.options.getString("duration"));

        const reason = interaction.options.getString("reason");
        if (reason) args.push(reason);
    } else if (["ban", "kick", "warn"].includes(command)) {
        const reason = interaction.options.getString("reason");
        if (reason) args.push(reason);
    } else if (command === "purge") {
        args.push(String(interaction.options.getInteger("amount")));
    }

    await interaction.deferReply({ ephemeral: true });

    const channel = {
        id: interaction.channelId,
        bulkDelete: (...parameters) =>
            interaction.channel.bulkDelete(...parameters),
        send: (...parameters) =>
            interaction.editReply(...parameters),
        permissionOverwrites: interaction.channel.permissionOverwrites
    };

    const message = {
        isInteraction: true,
        guild: interaction.guild,
        member,
        author: interaction.user,
        channel,
        reply: (payload) => interaction.editReply(payload)
    };

    return executeModeration(message, command, args);
}
module.exports = {
    executeModeration,
    executeModerationInteraction
};
