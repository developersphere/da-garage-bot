import os
import io

import discord
from systems.log_settings import get_log_channel_id
from discord.ext import commands


USER_LOG_CHANNEL_ID = int(os.getenv("USER_LOG_CHANNEL_ID", "0") or 0)
SERVER_LOG_CHANNEL_ID = int(os.getenv("SERVER_LOG_CHANNEL_ID", "0") or 0)


class ActivityLogging(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def send_log(self, guild, channel_id, embed, file=None):
        if not channel_id:
            return

        channel = guild.get_channel(channel_id)
        if channel:
            try:
                await channel.send(embed=embed, file=file)
            except discord.HTTPException:
                pass

    async def send_deleted_messages(self, guild, channel, messages):
        messages = sorted(
            (m for m in messages if not m.author.bot),
            key=lambda m: m.created_at
        )

        if not messages:
            return

        entries = []

        for message in messages:
            timestamp = message.created_at.strftime("%d/%m/%Y - %H:%M")
            content = message.content or "[No text content]"

            if message.attachments:
                content += "\nAttachments:\n" + "\n".join(
                    attachment.url for attachment in message.attachments
                )

            entries.append(
                f"[{timestamp}] {message.author} ({message.author.id}):\n"
                f"{content}\n"
                f"ID: {message.id}"
            )

        transcript = "\n\n".join(entries)
        buffer = io.BytesIO(transcript.encode("utf-8"))

        timestamp = discord.utils.utcnow().strftime("%Y-%m-%dT%H-%M-%S")
        filename = f"DaGarage_DeletedMessages_{timestamp}.txt"

        embed = discord.Embed(
            title=f"{len(messages)} messages deleted",
            description=f"Channel: {channel.mention}",
            color=discord.Color.red(),
            timestamp=discord.utils.utcnow()
        )

        await self.send_log(
            guild,
            get_log_channel_id(guild.id, "server"),
            embed,
            discord.File(buffer, filename=filename)
        )

    @commands.Cog.listener()
    async def on_member_join(self, member):
        embed = discord.Embed(
            title="Member Joined",
            description=f"{member.mention} (`{member.id}`)",
            color=discord.Color.green(),
            timestamp=discord.utils.utcnow()
        )
        await self.send_log(member.guild, get_log_channel_id(member.guild.id, "members"), embed)

    @commands.Cog.listener()
    async def on_member_remove(self, member):
        embed = discord.Embed(
            title="Member Left",
            description=f"{member} (`{member.id}`)",
            color=discord.Color.orange(),
            timestamp=discord.utils.utcnow()
        )
        await self.send_log(member.guild, get_log_channel_id(member.guild.id, "members"), embed)

    @commands.Cog.listener()
    async def on_message_delete(self, message):
        if not message.guild or message.author.bot:
            return

        await self.send_deleted_messages(
            message.guild,
            message.channel,
            [message]
        )

    @commands.Cog.listener()
    async def on_bulk_message_delete(self, messages):
        messages = list(messages)
        if not messages:
            return

        guild = messages[0].guild
        channel = messages[0].channel

        if guild:
            await self.send_deleted_messages(guild, channel, messages)

    @commands.Cog.listener()
    async def on_message_edit(self, before, after):
        if not before.guild or before.author.bot:
            return
        if before.content == after.content:
            return

        embed = discord.Embed(
            title="Message Edited",
            description=(
                f"Author: {before.author.mention} (`{before.author.id}`)\n"
                f"Channel: {before.channel.mention}\n"
                f"[Jump to message]({after.jump_url})\n"
                "Message content is not recorded."
            ),
            color=discord.Color.gold(),
            timestamp=discord.utils.utcnow()
        )
        await self.send_log(before.guild, get_log_channel_id(before.guild.id, "server"), embed)


async def setup(bot):
    await bot.add_cog(ActivityLogging(bot))
