const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const {ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChannelType,
    PermissionFlagsBits,
    StringSelectMenuBuilder
} = require("discord.js");

const APPLICATION_CHANNEL_ID = "1577407061350817965";
const APPLICATION_LOG_CHANNEL_ID = "1577405966604042240";
const SUPPORT_STAFF_ROLE_ID = "1577408624253341696";

const { QUESTIONS } = require("./application-questions");

const STORE_PATH = path.join(__dirname, "../data/applications.json");

function loadStore() {
    try {
        const data = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));

        return {
            panelMessageId: data.panelMessageId || null,
            applications: data.applications || {},
            drafts: data.drafts || {}
        };
    } catch {
        return {
            panelMessageId: null,
            applications: {},
            drafts: {}
        };
    }
}

function saveStore(store) {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
}

function applicationPanel() {
    return {
        embeds: [
            new EmbedBuilder()
                .setColor(0xD4A017)
                .setTitle("Moderator Applications")
                .setDescription(
                    "Interested in joining the moderation team?\n\n" +
                    "Select the button below to receive your application form in DMs. " +
                    "All server members are welcome to apply."
                )
                .setFooter({ text: "Da Garage • Applications" })
        ],
        components: [
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId("da_app:begin")
                    .setLabel("Apply for Moderator")
                    .setStyle(ButtonStyle.Primary)
            )
        ]
    };
}

async function ensureApplicationPanel(client) {
    try {
        const channel = await client.channels.fetch(APPLICATION_CHANNEL_ID);

        if (!channel || !channel.isTextBased() || !channel.messages) {
            console.error("[APPLICATIONS] Application panel channel is unavailable.");
            return;
        }

        const store = loadStore();
        let message = null;

        if (store.panelMessageId) {
            message = await channel.messages.fetch(store.panelMessageId).catch(() => null);
        }

        if (message) {
            await message.edit(applicationPanel());
        } else {
            message = await channel.send(applicationPanel());
            store.panelMessageId = message.id;
            saveStore(store);
        }

        console.log("[APPLICATIONS] Moderator application panel is ready.");
    } catch (error) {
        console.error("[APPLICATIONS] Panel setup failed:", error.message);
    }
}

function buildApplicationModal(guildId) {
    const modal = new ModalBuilder()
        .setCustomId(`da_app:submit:${guildId}`)
        .setTitle("Moderator Application");

    const questions = [
        ["motivation", "Why do you want to become a moderator?"],
        ["experience", "Do you have previous moderation experience?"],
        ["rules", "How would you handle someone breaking the rules?"],
        ["conflicts", "How would you handle disagreements between members?"],
        ["availability", "How active can you be on the server?"]
    ];

    for (const [id, label] of questions) {
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId(id)
                    .setLabel(label)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMinLength(10)
                    .setMaxLength(1000)
            )
        );
    }

    return modal;
}

function reviewButtons(guildId, applicationId, disabled = false) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`da_app:decision:accept:${guildId}:${applicationId}`)
                .setLabel("Accept")
                .setStyle(ButtonStyle.Success)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`da_app:decision:accept_reason:${guildId}:${applicationId}`)
                .setLabel("Accept with Reason")
                .setStyle(ButtonStyle.Success)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`da_app:decision:deny:${guildId}:${applicationId}`)
                .setLabel("Decline")
                .setStyle(ButtonStyle.Danger)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`da_app:decision:deny_reason:${guildId}:${applicationId}`)
                .setLabel("Decline with Reason")
                .setStyle(ButtonStyle.Danger)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`da_app:decision:moreinfo:${guildId}:${applicationId}`)
                .setLabel("Request More Info")
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(disabled)
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`da_app:decision:ticket:${guildId}:${applicationId}`)
                .setLabel("Open Private Ticket with User")
                .setStyle(ButtonStyle.Primary)
                .setDisabled(disabled)
        )
    ];
}

function applicationEmbed(application) {
    const embed = new EmbedBuilder()
        .setColor(0xD4A017)
        .setTitle("New Moderator Application")
        .setDescription(
            `**Applicant:** <@${application.userId}>\n` +
            `**User ID:** \`${application.userId}\`\n` +
            `**Application ID:** \`${application.id}\`\n` +
            `**Status:** ${application.status}`
        )
        .setTimestamp(new Date(application.submittedAt));

    const labels = {
        motivation: "Why they want to be a moderator",
        experience: "Previous moderation experience",
        rules: "Handling rule violations",
        conflicts: "Handling member disagreements",
        availability: "Availability"
    };

    for (const [key, label] of Object.entries(labels)) {
        embed.addFields({
            name: label,
            value: application.answers[key].slice(0, 1024)
        });
    }

    return embed;
}

async function isSupportStaff(interaction, guildId) {
    try {
        const guild = await interaction.client.guilds.fetch(guildId);
        const member = await guild.members.fetch(interaction.user.id);

        return member.roles.cache.has(SUPPORT_STAFF_ROLE_ID);
    } catch {
        return false;
    }
}

async function updateReviewMessage(client, application, disabled = false) {
    const channel = await client.channels.fetch(APPLICATION_LOG_CHANNEL_ID);
    const message = await channel.messages.fetch(application.reviewMessageId);

    await message.edit({
        embeds: [applicationEmbed(application)],
        components: reviewButtons(application.guildId, application.id, disabled)
    });
}


async function sendApplicationQuestion(dm, draft) {
    const question = QUESTIONS[draft.index];

    if (!question) return;

    const embed = new EmbedBuilder()
        .setColor(0xD4A017)
        .setTitle(`Moderator Application • ${draft.index + 1}/${QUESTIONS.length}`)
        .setDescription(question.title)
        .setFooter({ text: "Da Garage • Reply to this DM to answer" });

    const components = [];

    if (question.type === "text") {
        components.push(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`da_app:write:${draft.userId}`)
                    .setLabel("Write Answer")
                    .setStyle(ButtonStyle.Primary)
            )
        );
    }

    if (question.type === "select") {
        components.push(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(`da_app:answer:${draft.userId}`)
                    .setPlaceholder("Select your answer")
                    .addOptions(
                        question.options.map((option, index) => ({
                            label: option.slice(0, 100),
                            value: option,
                            description: `Answer ${index + 1}`
                        }))
                    )
            )
        );
    }

    components.push(
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`da_app:cancel:${draft.userId}`)
                .setLabel("Cancel Application")
                .setStyle(ButtonStyle.Danger)
        )
    );

    await dm.send({ embeds: [embed], components });
}

async function submitApplicationDraft(client, draft) {
    const store = loadStore();

    const existing = Object.values(store.applications).find(
        app => app.guildId === draft.guildId &&
            app.userId === draft.userId &&
            app.status === "Pending"
    );

    if (existing) {
        delete store.drafts[draft.userId];
        saveStore(store);
        await client.users.fetch(draft.userId).then(user =>
            user.send("You already have a pending Moderator application.")
        ).catch(() => {});
        return;
    }

    const applicationId = crypto.randomUUID();

    const application = {
        id: applicationId,
        guildId: draft.guildId,
        userId: draft.userId,
        username: draft.username,
        submittedAt: new Date().toISOString(),
        status: "Pending",
        answers: draft.answers,
        reviewMessageId: null
    };

    try {
        const logChannel = await client.channels.fetch(APPLICATION_LOG_CHANNEL_ID);

        if (!logChannel || !logChannel.isTextBased()) {
            throw new Error("Application log channel is unavailable.");
        }

        const reviewMessage = await logChannel.send({
            content: `<@&${SUPPORT_STAFF_ROLE_ID}>`,
            embeds: [applicationEmbed(application)],
            components: reviewButtons(application.guildId, applicationId)
        });

        application.reviewMessageId = reviewMessage.id;
        store.applications[applicationId] = application;
        delete store.drafts[draft.userId];
        saveStore(store);

        await client.users.fetch(draft.userId).then(user =>
            user.send("Your Moderator application has been submitted successfully. Support Staff will review it.")
        ).catch(() => {});

        console.log(`[APPLICATIONS] Received application ${applicationId} from ${draft.username}.`);
    } catch (error) {
        console.error("[APPLICATIONS] Submission failed:", error);
        await client.users.fetch(draft.userId).then(user =>
            user.send("I couldn't submit your application. Please contact the Support Staff team.")
        ).catch(() => {});
    }
}

async function handleApplicationMessage(message) {
    if (message.author.bot || message.guild) return;

    const store = loadStore();
    const draft = store.drafts[message.author.id];

    if (!draft) return;

    const question = QUESTIONS[draft.index];

    if (!question || question.type !== "text") return;

    const answer = message.content.trim();

    if (!answer) {
        await message.reply("Please send a text answer to continue.");
        return;
    }

    if (answer.length > question.maxLength) {
        await message.reply(`Your answer is too long. Maximum: ${question.maxLength} characters.`);
        return;
    }

    draft.answers[question.id] = answer;
    draft.index++;

    store.drafts[message.author.id] = draft;
    saveStore(store);

    if (draft.index >= QUESTIONS.length) {
        await submitApplicationDraft(message.client, draft);
        return;
    }

    await sendApplicationQuestion(message.channel, draft);
}

async function handleInteraction(interaction) {

    if (interaction.isButton() && interaction.customId === "da_app:begin") {
        const guildId = interaction.guildId;

        if (!guildId) {
            await interaction.reply({
                content: "Start your application from the server application panel.",
                ephemeral: true
            });
            return;
        }

        const store = loadStore();
        const existing = Object.values(store.applications).find(
            app => app.guildId === guildId &&
                app.userId === interaction.user.id &&
                app.status === "Pending"
        );

        if (existing) {
            await interaction.reply({
                content: "You already have a pending Moderator application.",
                ephemeral: true
            });
            return;
        }

        try {
            await interaction.client.guilds.fetch(guildId)
                .then(guild => guild.members.fetch(interaction.user.id));

            const dm = await interaction.user.createDM();

            store.drafts[interaction.user.id] = {
                guildId,
                userId: interaction.user.id,
                username: interaction.user.tag,
                index: 0,
                answers: {},
                startedAt: new Date().toISOString()
            };

            saveStore(store);
            await sendApplicationQuestion(dm, store.drafts[interaction.user.id]);

            await interaction.reply({
                content: "Your Moderator application has started. Check your DMs.",
                ephemeral: true
            });
        } catch (error) {
            console.error("[APPLICATIONS] Could not start application:", error.message);
            await interaction.reply({
                content: "I couldn't start your application. Enable server-member DMs and try again.",
                ephemeral: true
            });
        }

        return;
    }

    if (
        interaction.isButton() &&
        interaction.customId.startsWith("da_app:cancel:")
    ) {
        const userId = interaction.customId.split(":")[2];

        if (userId !== interaction.user.id) {
            await interaction.reply({
                content: "This application session belongs to another user.",
                ephemeral: true
            });
            return;
        }

        const store = loadStore();
        delete store.drafts[userId];
        saveStore(store);

        await interaction.update({
            content: "Your application has been cancelled.",
            embeds: [],
            components: []
        });
        return;
    }


    if (
        interaction.isButton() &&
        interaction.customId.startsWith("da_app:write:")
    ) {
        const userId = interaction.customId.split(":")[2];

        if (userId !== interaction.user.id) {
            await interaction.reply({
                content: "This application belongs to another user.",
                ephemeral: true
            });
            return;
        }

        const draft = loadStore().drafts[userId];
        const question = draft && QUESTIONS[draft.index];

        if (!question || question.type !== "text") {
            await interaction.reply({
                content: "This question is no longer active.",
                ephemeral: true
            });
            return;
        }

        const modal = new ModalBuilder()
            .setCustomId(`da_app:text:${userId}`)
            .setTitle("Moderator Application Answer")
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("answer")
                        .setLabel("Your answer")
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(question.maxLength)
                )
            );

        await interaction.showModal(modal);
        return;
    }

    if (
        interaction.isModalSubmit() &&
        interaction.customId.startsWith("da_app:text:")
    ) {
        const userId = interaction.customId.split(":")[2];

        if (userId !== interaction.user.id) {
            await interaction.reply({
                content: "This application belongs to another user.",
                ephemeral: true
            });
            return;
        }

        const store = loadStore();
        const draft = store.drafts[userId];
        const question = draft && QUESTIONS[draft.index];

        if (!question || question.type !== "text") {
            await interaction.reply({
                content: "This question is no longer active.",
                ephemeral: true
            });
            return;
        }

        const answer = interaction.fields.getTextInputValue("answer").trim();

        if (!answer) {
            await interaction.reply({
                content: "Please provide an answer.",
                ephemeral: true
            });
            return;
        }

        draft.answers[question.id] = answer;
        draft.index++;

        store.drafts[userId] = draft;
        saveStore(store);

        await interaction.reply({
            content: "Answer saved successfully.",
            ephemeral: true
        });

        if (draft.index >= QUESTIONS.length) {
            await submitApplicationDraft(interaction.client, draft);
        } else {
            const dm = await interaction.user.createDM();
            await sendApplicationQuestion(dm, draft);
        }

        return;
    }

    if (
        interaction.isStringSelectMenu() &&
        interaction.customId.startsWith("da_app:answer:")
    ) {
        const userId = interaction.customId.split(":")[2];

        if (userId !== interaction.user.id) {
            await interaction.reply({
                content: "This application session belongs to another user.",
                ephemeral: true
            });
            return;
        }

        const store = loadStore();
        const draft = store.drafts[userId];

        if (!draft) {
            await interaction.reply({
                content: "Your application session has expired. Start again from the server panel.",
                ephemeral: true
            });
            return;
        }

        const question = QUESTIONS[draft.index];

        if (!question || question.type !== "select") {
            await interaction.reply({
                content: "This question is no longer active. Please restart your application.",
                ephemeral: true
            });
            return;
        }

        draft.answers[question.id] = interaction.values[0];
        draft.index++;
        store.drafts[userId] = draft;
        saveStore(store);

        await interaction.update({
            content: `Answer saved (${draft.index}/${QUESTIONS.length}).`,
            embeds: [],
            components: []
        });

        if (draft.index >= QUESTIONS.length) {
            await submitApplicationDraft(interaction.client, draft);
        } else {
            const dm = await interaction.user.createDM();
            await sendApplicationQuestion(dm, draft);
        }

        return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("da_app:decision:")) {
        const [, , action, guildId, applicationId] = interaction.customId.split(":");

        if (!(await isSupportStaff(interaction, guildId))) {
            await interaction.reply({
                content: "Only Support Staff can review applications.",
                ephemeral: true
            });
            return;
        }

        const store = loadStore();
        const application = store.applications[applicationId];

        if (!application || application.guildId !== guildId) {
            await interaction.reply({ content: "Application not found.", ephemeral: true });
            return;
        }

        if (application.status !== "Pending") {
            await interaction.reply({
                content: "This application has already been processed.",
                ephemeral: true
            });
            return;
        }

        if (action === "ticket") {
            if (application.privateTicketChannelId) {
                const existing = await interaction.guild.channels
                    .fetch(application.privateTicketChannelId)
                    .catch(() => null);

                if (existing) {
                    await interaction.reply({
                        content: `A private ticket already exists: ${existing}`,
                        ephemeral: true
                    });
                    return;
                }

                application.privateTicketChannelId = null;
            }

            await interaction.deferReply({ ephemeral: true });

            try {
                const guild = await interaction.client.guilds.fetch(guildId);
                const applicant = await guild.members.fetch(application.userId);

                const botMember = await guild.members.fetchMe();

                const panelChannel = await guild.channels
                    .fetch("1577406813496811730")
                    .catch(() => null);

                const parentId = panelChannel?.parentId || null;

                const channel = await guild.channels.create({
                    name: `application-${applicant.user.username}`
                        .toLowerCase()
                        .replace(/[^a-z0-9-]/g, "-")
                        .slice(0, 80),
                    type: ChannelType.GuildText,
                    parent: parentId,
                    topic: `Private moderator application discussion | Application ID: ${applicationId}`,
                    permissionOverwrites: [
                        {
                            id: guild.roles.everyone.id,
                            deny: [PermissionFlagsBits.ViewChannel]
                        },
                        {
                            id: applicant.id,
                            allow: [
                                PermissionFlagsBits.ViewChannel,
                                PermissionFlagsBits.SendMessages,
                                PermissionFlagsBits.ReadMessageHistory,
                                PermissionFlagsBits.AttachFiles
                            ]
                        },
                        {
                            id: SUPPORT_STAFF_ROLE_ID,
                            allow: [
                                PermissionFlagsBits.ViewChannel,
                                PermissionFlagsBits.SendMessages,
                                PermissionFlagsBits.ReadMessageHistory,
                                PermissionFlagsBits.ManageMessages
                            ]
                        },
                        {
                            id: botMember.id,
                            allow: [
                                PermissionFlagsBits.ViewChannel,
                                PermissionFlagsBits.SendMessages,
                                PermissionFlagsBits.ReadMessageHistory,
                                PermissionFlagsBits.ManageChannels,
                                PermissionFlagsBits.ManageMessages
                            ]
                        }
                    ]
                });

                application.privateTicketChannelId = channel.id;
                application.ticketOpenedBy = interaction.user.id;
                application.ticketOpenedAt = new Date().toISOString();

                store.applications[applicationId] = application;
                saveStore(store);

                await channel.send({
                    content: `<@${applicant.id}> <@&${SUPPORT_STAFF_ROLE_ID}>`,
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xD4A017)
                            .setTitle("Private Application Ticket")
                            .setDescription(
                                `A private discussion has been opened regarding **${applicant.user.tag}**'s Moderator application.`
                            )
                            .addFields(
                                { name: "Applicant", value: `<@${applicant.id}>`, inline: true },
                                { name: "Opened by", value: `<@${interaction.user.id}>`, inline: true },
                                { name: "Application ID", value: `\`${applicationId}\`` }
                            )
                            .setTimestamp()
                    ],
                    allowedMentions: {
                        users: [applicant.id],
                        roles: [SUPPORT_STAFF_ROLE_ID]
                    }
                });

                await interaction.editReply(`Private ticket created: ${channel}`);
            } catch (error) {
                console.error("[APPLICATIONS] Private ticket creation failed:", error);

                await interaction.editReply(
                    "I couldn't create the private ticket. Check the bot's Manage Channels permission and role hierarchy."
                );
            }

            return;
        }

        if (action === "moreinfo") {
            const modal = new ModalBuilder()
                .setCustomId(`da_app:moreinfo:${guildId}:${applicationId}`)
                .setTitle("Request More Information")
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("message")
                            .setLabel("What information should the applicant provide?")
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(true)
                            .setMaxLength(1000)
                    )
                );

            await interaction.showModal(modal);
            return;
        }

        const decision = action.startsWith("accept")
            ? "accept"
            : action.startsWith("deny")
                ? "deny"
                : null;

        if (!decision) return;

        if (action.endsWith("_reason")) {
            const modal = new ModalBuilder()
                .setCustomId(`da_app:decisionreason:${decision}:${guildId}:${applicationId}`)
                .setTitle(decision === "accept" ? "Accept Application" : "Decline Application")
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("reason")
                            .setLabel("Reason for your decision")
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(true)
                            .setMinLength(5)
                            .setMaxLength(1000)
                    )
                );

            await interaction.showModal(modal);
            return;
        }

        application.status = decision === "accept" ? "Accepted" : "Denied";
        application.decisionReason = null;
        application.reviewedBy = interaction.user.id;
        application.reviewedAt = new Date().toISOString();

        store.applications[applicationId] = application;
        saveStore(store);

        await interaction.deferUpdate();
        await updateReviewMessage(interaction.client, application, true);

        try {
            const user = await interaction.client.users.fetch(application.userId);
            await user.send(
                decision === "accept"
                    ? "Your Moderator application has been accepted."
                    : "Your Moderator application has been declined."
            );
        } catch {
            console.warn(`[APPLICATIONS] Could not DM applicant ${application.userId}.`);
        }

        return;
        return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("da_app:moreinfo:")) {
        const [, , , guildId, applicationId] = interaction.customId.split(":");

        if (!(await isSupportStaff(interaction, guildId))) {
            await interaction.reply({
                content: "Only Support Staff can request more information.",
                ephemeral: true
            });
            return;
        }

        const store = loadStore();
        const application = store.applications[applicationId];

        if (!application || application.status !== "Pending") {
            await interaction.reply({
                content: "This application is no longer pending.",
                ephemeral: true
            });
            return;
        }

        const message = interaction.fields.getTextInputValue("message");

        try {
            const user = await interaction.client.users.fetch(application.userId);
            await user.send({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xD4A017)
                        .setTitle("More Information Requested")
                        .setDescription(message)
                        .setFooter({ text: "Moderator Application" })
                ]
            });

            application.lastAction = "More information requested";
            application.lastActionBy = interaction.user.id;
            store.applications[applicationId] = application;
            saveStore(store);

            await updateReviewMessage(interaction.client, application);
            await interaction.reply({
                content: "Your message has been sent to the applicant.",
                ephemeral: true
            });
        } catch {
            await interaction.reply({
                content: "I couldn't DM the applicant. Their DMs may be closed.",
                ephemeral: true
            });
        }
    }
}

function registerApplications(client) {
    client.on("interactionCreate", interaction => {
        handleInteraction(interaction).catch(error => {
            console.error("[APPLICATIONS] Interaction error:", error);

            if (!interaction.isRepliable() || interaction.replied || interaction.deferred) return;

            interaction.reply({
                content: "An application system error occurred. Please try again.",
                ephemeral: true
            }).catch(() => {});
        });
    });

    client.once("ready", () => {
        ensureApplicationPanel(client);
    });

    console.log("[APPLICATIONS] Module registered.");
}

module.exports = { registerApplications };
