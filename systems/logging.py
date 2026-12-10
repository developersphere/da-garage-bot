import os

import discord
from systems.log_settings import get_log_channel_id
from discord.ext import commands


USER_LOG_CHANNEL_ID = int(os.getenv("USER_LOG_CHANNEL_ID", "0") or 0)
SERVER_LOG_CHANNEL_ID = int(os.getenv("SERVER_LOG_CHANNEL_ID", "0") or 0)


class ActivityLogging(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def send_log(self, guild, channel_id, embed):
        if not channel_id:
            return

        channel = guild.get_channel(channel_id)
        if channel:
            try:
                await channel.send(embed=embed)
            except discord.HTTPException:
                pass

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

        embed = discord.Embed(
            title="Message Deleted",
            description=(
                f"Author: {message.author.mention} (`{message.author.id}`)\n"
                f"Channel: {message.channel.mention}\n"
                "Message content is not recorded."
            ),
            color=discord.Color.orange(),
            timestamp=discord.utils.utcnow()
        )
        await self.send_log(message.guild, get_log_channel_id(message.guild.id, "server"), embed)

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
