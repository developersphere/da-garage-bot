import io

import discord
import edge_tts
from discord import app_commands
from discord.ext import commands


TTS_VOICE = "en-US-GuyNeural"


class Say(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @app_commands.command(
        name="say",
        description="Send a message with advanced options."
    )
    @app_commands.guild_only()
    @app_commands.default_permissions(administrator=True)
    @app_commands.checks.has_permissions(administrator=True)
    async def say(
        self,
        interaction: discord.Interaction,
        message: str = None,
        channel: discord.TextChannel = None,
        reply_to: str = None,
        embed: bool = False,
        attachment: discord.Attachment = None,
        tts: bool = False,
    ):
        target = channel or interaction.channel

        if not message and not attachment:
            return await interaction.response.send_message(
                "Provide a message or an attachment.",
                ephemeral=True,
            )

        if tts and not message:
            return await interaction.response.send_message(
                "TTS requires message text.",
                ephemeral=True,
            )

        if embed and not message:
            return await interaction.response.send_message(
                "An embed requires message text.",
                ephemeral=True,
            )

        if embed and len(message) > 4096:
            return await interaction.response.send_message(
                "Embed descriptions cannot exceed 4096 characters.",
                ephemeral=True,
            )

        if message and not embed and len(message) > 2000:
            return await interaction.response.send_message(
                "Messages cannot exceed 2000 characters.",
                ephemeral=True,
            )

        permissions = target.permissions_for(interaction.guild.me)

        if not permissions.send_messages:
            return await interaction.response.send_message(
                "I cannot send messages in that channel.",
                ephemeral=True,
            )

        if (embed or attachment or tts) and not permissions.attach_files and tts:
            return await interaction.response.send_message(
                "I need the Attach Files permission to send generated audio.",
                ephemeral=True,
            )

        if embed and not permissions.embed_links:
            return await interaction.response.send_message(
                "I need the Embed Links permission in that channel.",
                ephemeral=True,
            )

        if attachment and not permissions.attach_files:
            return await interaction.response.send_message(
                "I need the Attach Files permission in that channel.",
                ephemeral=True,
            )

        await interaction.response.defer(ephemeral=True)

        reference = None

        if reply_to:
            if not reply_to.isdigit():
                return await interaction.followup.send(
                    "The reply message ID must contain only numbers.",
                    ephemeral=True,
                )

            if not permissions.read_message_history:
                return await interaction.followup.send(
                    "I need Read Message History permission to reply.",
                    ephemeral=True,
                )

            try:
                reference = await target.fetch_message(int(reply_to))
            except discord.NotFound:
                return await interaction.followup.send(
                    "That message could not be found in the selected channel.",
                    ephemeral=True,
                )
            except discord.Forbidden:
                return await interaction.followup.send(
                    "I cannot access that message.",
                    ephemeral=True,
                )

        files = []

        try:
            if attachment:
                files.append(await attachment.to_file())

            if tts:
                communicator = edge_tts.Communicate(
                    message,
                    TTS_VOICE,
                )

                audio = bytearray()

                async for chunk in communicator.stream():
                    if chunk["type"] == "audio":
                        audio.extend(chunk["data"])

                if not audio:
                    raise RuntimeError("Edge TTS returned no audio.")

                files.append(
                    discord.File(
                        io.BytesIO(audio),
                        filename="da-garage-tts.mp3",
                    )
                )

            message_embed = None

            if embed:
                message_embed = discord.Embed(
                    description=message,
                    color=discord.Color.dark_grey(),
                )

            sent = await target.send(
                content=None if embed else (None if tts else message),
                embed=message_embed,
                files=files or None,
                reference=reference,
                mention_author=False,
                allowed_mentions=discord.AllowedMentions(
                    users=True,
                    roles=False,
                    everyone=False,
                ),
            )

            await interaction.followup.send(
                f"Message sent successfully in {target.mention}.\n"
                f"[Jump to message]({sent.jump_url})",
                ephemeral=True,
            )

        except discord.Forbidden:
            await interaction.followup.send(
                "I don't have permission to send that message or attachment.",
                ephemeral=True,
            )
        except Exception as error:
            print(f"[SAY] Error: {error}")
            await interaction.followup.send(
                "Could not generate or send the message. Check the bot logs.",
                ephemeral=True,
            )


async def setup(bot):
    await bot.add_cog(Say(bot))
