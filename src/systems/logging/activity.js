const { EmbedBuilder, Events } = require("discord.js");

const USER_LOG_CHANNEL_ID = process.env.USER_LOG_CHANNEL_ID;
const SERVER_LOG_CHANNEL_ID = process.env.SERVER_LOG_CHANNEL_ID;

const COLORS = {
    messageEdit: 0xF1C40F,
    messageDelete: 0xE74C3C,
    bulkDelete: 0xC0392B,
    join: 0x2ECC71,
    leave: 0x992D22,
    role: 0x9B59B6,
    voice: 0x3498DB,
    profile: 0xE67E22,
    server: 0x2980B9,
    channel: 0x1ABC9C,
    invite: 0x16A085,
    thread: 0x34495E
};

function clip(value, limit = 1000) {
    if (!value) return "None";
    return String(value).slice(0, limit);
}

function createEmbed(title, description, color) {
    return new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(clip(description, 4000))
        .setTimestamp()
        .setFooter({ text: "Da Garage | Activity Logs" });
}

async function sendLog(guild, channelId, embed) {
    if (!guild || !channelId) return;

    try {
        const channel = await guild.channels.fetch(channelId);
        if (!channel || !channel.isTextBased()) return;

        await channel.send({ embeds: [embed] });
    } catch (error) {
        console.error("[Activity Logs]", error.message);
    }
}

function userInfo(user) {
    return user
        ? `${user.tag || user.username} (${user.id})`
        : "Unknown user";
}

function initializeActivityLogging(client) {
    // USER LOGS: Message edits
    client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
        if (!newMessage.guild || newMessage.author?.bot) return;

        try {
            if (oldMessage.partial) oldMessage = await oldMessage.fetch();

            const oldContent = oldMessage.content || "";
            const newContent = newMessage.content || "";

            if (oldContent === newContent) return;

            const embed = createEmbed(
                "Message Edited",
                `**User:** ${userInfo(newMessage.author)}\n` +
                `**Channel:** <#${newMessage.channelId}>\n\n` +
                `**Before:**\n${clip(oldContent)}\n\n` +
                `**After:**\n${clip(newContent)}`,
                COLORS.messageEdit
            );

            await sendLog(newMessage.guild, USER_LOG_CHANNEL_ID, embed);
        } catch (error) {
            console.error("[Message Edit Log]", error.message);
        }
    });

    // USER LOGS: Message deletion
    client.on(Events.MessageDelete, async (message) => {
        if (!message.guild || message.author?.bot) return;

        const embed = createEmbed(
            "Message Deleted",
            `**User:** ${userInfo(message.author)}\n` +
            `**Channel:** <#${message.channelId}>\n` +
            `**Content:**\n${clip(message.content || "Unavailable (uncached message)")}`,
            COLORS.messageDelete
        );

        await sendLog(message.guild, USER_LOG_CHANNEL_ID, embed);
    });

    // USER LOGS: Bulk message deletion
    client.on(Events.MessageBulkDelete, async (messages, channel) => {
        const guild = channel.guild;
        if (!guild) return;

        const embed = createEmbed(
            "Bulk Messages Deleted",
            `**Channel:** <#${channel.id}>\n` +
            `**Messages deleted:** ${messages.size}\n` +
            `**Note:** Individual message contents may not be available.`,
            COLORS.bulkDelete
        );

        await sendLog(guild, USER_LOG_CHANNEL_ID, embed);
    });

    // USER LOGS: Member joins
    client.on(Events.GuildMemberAdd, async (member) => {
        const embed = createEmbed(
            "Member Joined",
            `**User:** ${userInfo(member.user)}\n` +
            `**Account created:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
            COLORS.join
        );

        await sendLog(member.guild, USER_LOG_CHANNEL_ID, embed);
    });

    // USER LOGS: Member leaves
    client.on(Events.GuildMemberRemove, async (member) => {
        const embed = createEmbed(
            "Member Left",
            `**User:** ${userInfo(member.user)}\n` +
            `**Roles:** ${member.roles.cache.map(role => role.name).join(", ") || "None"}`,
            COLORS.leave
        );

        await sendLog(member.guild, USER_LOG_CHANNEL_ID, embed);
    });

    // USER LOGS: Nickname, username, avatar, roles and boosting
    client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
        const changes = [];

        if (oldMember.nickname !== newMember.nickname) {
            changes.push(
                `**Nickname:** ${oldMember.nickname || "None"} → ${newMember.nickname || "None"}`
            );
        }

        if (oldMember.user.username !== newMember.user.username) {
            changes.push(
                `**Username:** ${oldMember.user.username} → ${newMember.user.username}`
            );
        }

        if (oldMember.user.avatar !== newMember.user.avatar) {
            changes.push("**Avatar:** Updated");
        }

        const addedRoles = newMember.roles.cache.filter(
            role => !oldMember.roles.cache.has(role.id)
        );

        const removedRoles = oldMember.roles.cache.filter(
            role => !newMember.roles.cache.has(role.id)
        );

        if (addedRoles.size) {
            changes.push(`**Roles added:** ${addedRoles.map(role => role.name).join(", ")}`);
        }

        if (removedRoles.size) {
            changes.push(`**Roles removed:** ${removedRoles.map(role => role.name).join(", ")}`);
        }

        if (!oldMember.premiumSince && newMember.premiumSince) {
            changes.push("**Server boost:** Started boosting");
        }

        if (oldMember.premiumSince && !newMember.premiumSince) {
            changes.push("**Server boost:** Stopped boosting");
        }

        if (!changes.length) return;

        const embed = createEmbed(
            "Member Updated",
            `**User:** ${userInfo(newMember.user)}\n\n${changes.join("\n")}`,
            changes.some(change => change.includes("Roles"))
                ? COLORS.role
                : COLORS.profile
        );

        await sendLog(newMember.guild, USER_LOG_CHANNEL_ID, embed);
    });

    // USER LOGS: Voice activity
    client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
        const member = newState.member || oldState.member;
        const guild = newState.guild;

        if (!member || member.user.bot) return;

        const changes = [];

        if (oldState.channelId !== newState.channelId) {
            if (!oldState.channelId) {
                changes.push(`Joined <#${newState.channelId}>`);
            } else if (!newState.channelId) {
                changes.push(`Left <#${oldState.channelId}>`);
            } else {
                changes.push(`Moved from <#${oldState.channelId}> to <#${newState.channelId}>`);
            }
        }

        const states = [
            ["serverMute", "Server muted", "Server unmuted"],
            ["serverDeaf", "Server deafened", "Server undeafened"],
            ["selfMute", "Muted microphone", "Unmuted microphone"],
            ["selfDeaf", "Deafened audio", "Undeafened audio"],
            ["selfVideo", "Camera enabled", "Camera disabled"],
            ["streaming", "Started streaming", "Stopped streaming"]
        ];

        for (const [property, onText, offText] of states) {
            if (oldState[property] !== newState[property]) {
                changes.push(newState[property] ? onText : offText);
            }
        }

        if (!changes.length) return;

        const embed = createEmbed(
            "Voice Activity",
            `**User:** ${userInfo(member.user)}\n${changes.map(change => `• ${change}`).join("\n")}`,
            COLORS.voice
        );

        await sendLog(guild, USER_LOG_CHANNEL_ID, embed);
    });

    // SERVER LOGS: Server updates
    client.on(Events.GuildUpdate, async (oldGuild, newGuild) => {
        const changes = [];

        if (oldGuild.name !== newGuild.name) {
            changes.push(`**Name:** ${oldGuild.name} → ${newGuild.name}`);
        }

        if (oldGuild.description !== newGuild.description) {
            changes.push("**Description:** Updated");
        }

        if (oldGuild.icon !== newGuild.icon) {
            changes.push("**Server icon:** Updated");
        }

        if (oldGuild.verificationLevel !== newGuild.verificationLevel) {
            changes.push("**Verification level:** Updated");
        }

        if (!changes.length) return;

        await sendLog(
            newGuild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Server Updated", changes.join("\n"), COLORS.server)
        );
    });

    // SERVER LOGS: Channels and categories
    client.on(Events.ChannelCreate, async (channel) => {
        if (!channel.guild) return;

        const category = channel.type === 4;

        await sendLog(
            channel.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed(
                category ? "Category Created" : "Channel Created",
                `**Name:** ${channel.name}\n**ID:** ${channel.id}`,
                category ? 0x5865F2 : COLORS.channel
            )
        );
    });

    client.on(Events.ChannelDelete, async (channel) => {
        if (!channel.guild) return;

        const category = channel.type === 4;

        await sendLog(
            channel.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed(
                category ? "Category Deleted" : "Channel Deleted",
                `**Name:** ${channel.name}\n**ID:** ${channel.id}`,
                category ? 0x5865F2 : COLORS.channel
            )
        );
    });

    client.on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
        if (!newChannel.guild) return;

        const changes = [];

        if (oldChannel.name !== newChannel.name) {
            changes.push(`**Name:** ${oldChannel.name} → ${newChannel.name}`);
        }

        if (oldChannel.topic !== newChannel.topic) {
            changes.push("**Topic:** Updated");
        }

        if (oldChannel.nsfw !== newChannel.nsfw) {
            changes.push(`**NSFW:** ${newChannel.nsfw ? "Enabled" : "Disabled"}`);
        }

        if (oldChannel.parentId !== newChannel.parentId) {
            changes.push(
                `**Category:** ${oldChannel.parentId ? `<${oldChannel.parentId}>` : "None"} → ${newChannel.parentId ? `<${newChannel.parentId}>` : "None"}`
            );
        }

        const oldOverwrites = oldChannel.permissionOverwrites?.cache;
        const newOverwrites = newChannel.permissionOverwrites?.cache;

        if (oldOverwrites && newOverwrites) {
            const ids = new Set([...oldOverwrites.keys(), ...newOverwrites.keys()]);
            let changed = 0;

            for (const id of ids) {
                const before = oldOverwrites.get(id);
                const after = newOverwrites.get(id);

                if (!before || !after ||
                    before.allow.bitfield !== after.allow.bitfield ||
                    before.deny.bitfield !== after.deny.bitfield) {
                    changed++;
                }
            }

            if (changed) {
                changes.push(`**Permission overwrites:** ${changed} changed`);
            }
        }

        if (!changes.length) return;

        const category = newChannel.type === 4;

        await sendLog(
            newChannel.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed(
                category ? "Category Edited" : "Channel Updated",
                `**Name:** ${newChannel.name}\n**ID:** ${newChannel.id}\n${changes.join("\n")}`,
                category ? 0x5865F2 : COLORS.channel
            )
        );
    });

    // SERVER LOGS: Role changes
    client.on(Events.GuildRoleCreate, async (role) => {
        await sendLog(
            role.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Role Created", `**Role:** ${role.name}\n**ID:** ${role.id}`, COLORS.role)
        );
    });

    client.on(Events.GuildRoleDelete, async (role) => {
        await sendLog(
            role.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Role Deleted", `**Role:** ${role.name}\n**ID:** ${role.id}`, COLORS.role)
        );
    });

    client.on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
        const changes = [];

        if (oldRole.name !== newRole.name) {
            changes.push(`**Name:** ${oldRole.name} → ${newRole.name}`);
        }

        if (oldRole.hexColor !== newRole.hexColor) {
            changes.push(`**Color:** ${oldRole.hexColor} → ${newRole.hexColor}`);
        }

        if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) {
            changes.push("**Permissions:** Updated");
        }

        if (!changes.length) return;

        await sendLog(
            newRole.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Role Updated", `**Role:** ${newRole.name}\n${changes.join("\n")}`, COLORS.role)
        );
    });

    // SERVER LOGS: Invites
    client.on(Events.InviteCreate, async (invite) => {
        if (!invite.guild) return;

        await sendLog(
            invite.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Invite Created", `**Code:** ${invite.code}\n**Channel:** ${invite.channel ? `<#${invite.channel.id}>` : "Unknown"}\n**Created by:** ${userInfo(invite.inviter)}`, COLORS.invite)
        );
    });

    client.on(Events.InviteDelete, async (invite) => {
        if (!invite.guild) return;

        await sendLog(
            invite.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Invite Deleted", `**Code:** ${invite.code}`, COLORS.invite)
        );
    });

    // SERVER LOGS: Threads
    client.on(Events.ThreadCreate, async (thread) => {
        await sendLog(
            thread.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Thread Created", `**Thread:** ${thread.name}\n**Parent:** <#${thread.parentId}>`, COLORS.thread)
        );
    });

    client.on(Events.ThreadDelete, async (thread) => {
        await sendLog(
            thread.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Thread Deleted", `**Thread:** ${thread.name}\n**ID:** ${thread.id}`, COLORS.thread)
        );
    });

    client.on(Events.ThreadUpdate, async (oldThread, newThread) => {
        if (oldThread.name === newThread.name && oldThread.archived === newThread.archived && oldThread.locked === newThread.locked) {
            return;
        }

        await sendLog(
            newThread.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed(
                "Thread Updated",
                `**Thread:** ${newThread.name}\n**Archived:** ${newThread.archived}\n**Locked:** ${newThread.locked}`,
                COLORS.thread
            )
        );
    });


        // EXTENDED SERVER ACTIVITY LOGS

    // EMOJI LOGS
    client.on(Events.GuildEmojiCreate, async (emoji) => {
        await sendLog(
            emoji.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Emoji Created", `**Name:** ${emoji.name}\n**ID:** ${emoji.id}`, 0xF1C40F)
        );
    });

    client.on(Events.GuildEmojiDelete, async (emoji) => {
        await sendLog(
            emoji.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Emoji Deleted", `**Name:** ${emoji.name}\n**ID:** ${emoji.id}`, 0xF1C40F)
        );
    });

    client.on(Events.GuildEmojiUpdate, async (oldEmoji, newEmoji) => {
        const changes = [];

        if (oldEmoji.name !== newEmoji.name) {
            changes.push(`**Name:** ${oldEmoji.name} → ${newEmoji.name}`);
        }

        if (oldEmoji.animated !== newEmoji.animated) {
            changes.push("**Animation:** Updated");
        }

        if (!changes.length) return;

        await sendLog(
            newEmoji.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Emoji Updated", `**ID:** ${newEmoji.id}\n${changes.join("\n")}`, 0xF1C40F)
        );
    });

    // STICKER LOGS
    client.on(Events.GuildStickerCreate, async (sticker) => {
        await sendLog(
            sticker.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Sticker Created", `**Name:** ${sticker.name}\n**ID:** ${sticker.id}`, 0xE67E22)
        );
    });

    client.on(Events.GuildStickerDelete, async (sticker) => {
        await sendLog(
            sticker.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Sticker Deleted", `**Name:** ${sticker.name}\n**ID:** ${sticker.id}`, 0xE67E22)
        );
    });

    client.on(Events.GuildStickerUpdate, async (oldSticker, newSticker) => {
        const changes = [];

        if (oldSticker.name !== newSticker.name) changes.push("Name changed");
        if (oldSticker.description !== newSticker.description) changes.push("Description changed");
        if (oldSticker.tags !== newSticker.tags) changes.push("Tags changed");

        if (!changes.length) return;

        await sendLog(
            newSticker.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Sticker Updated", `**Sticker:** ${newSticker.name}\n**ID:** ${newSticker.id}\n${changes.join("\n")}`, 0xE67E22)
        );
    });

    // SCHEDULED EVENT LOGS
    client.on(Events.GuildScheduledEventCreate, async (event) => {
        await sendLog(
            event.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Scheduled Event Created", `**Event:** ${event.name}\n**ID:** ${event.id}\n**Start:** ${event.scheduledStartAt || "Unknown"}`, 0x3498DB)
        );
    });

    client.on(Events.GuildScheduledEventDelete, async (event) => {
        await sendLog(
            event.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Scheduled Event Deleted", `**Event:** ${event.name}\n**ID:** ${event.id}`, 0x3498DB)
        );
    });

    client.on(Events.GuildScheduledEventUpdate, async (oldEvent, newEvent) => {
        const changes = [];

        if (oldEvent.name !== newEvent.name) changes.push("Name changed");
        if (oldEvent.description !== newEvent.description) changes.push("Description changed");
        if (oldEvent.scheduledStartTimestamp !== newEvent.scheduledStartTimestamp) changes.push("Start time changed");
        if (oldEvent.scheduledEndTimestamp !== newEvent.scheduledEndTimestamp) changes.push("End time changed");
        if (oldEvent.status !== newEvent.status) changes.push("Status changed");
        if (oldEvent.entityMetadata?.location !== newEvent.entityMetadata?.location) changes.push("Location changed");

        if (!changes.length) return;

        await sendLog(
            newEvent.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Scheduled Event Updated", `**Event:** ${newEvent.name}\n**ID:** ${newEvent.id}\n${changes.join("\n")}`, 0x3498DB)
        );
    });

    // STAGE SESSION LOGS
    client.on(Events.StageInstanceCreate, async (stage) => {
        await sendLog(
            stage.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Stage Session Started", `**Channel:** <#${stage.channelId}>\n**Topic:** ${stage.topic || "None"}`, COLORS.thread)
        );
    });

    client.on(Events.StageInstanceDelete, async (stage) => {
        await sendLog(
            stage.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Stage Session Ended", `**Channel:** <#${stage.channelId}>\n**Topic:** ${stage.topic || "None"}`, COLORS.thread)
        );
    });

    client.on(Events.StageInstanceUpdate, async (oldStage, newStage) => {
        if (oldStage.topic === newStage.topic &&
            oldStage.privacyLevel === newStage.privacyLevel) return;

        await sendLog(
            newStage.guild,
            SERVER_LOG_CHANNEL_ID,
            createEmbed("Stage Session Updated", `**Channel:** <#${newStage.channelId}>\n**Topic:** ${newStage.topic || "None"}`, COLORS.thread)
        );
    });

    console.log("[Activity Logs] User and server logging initialized.");
}

module.exports = { initializeActivityLogging };
