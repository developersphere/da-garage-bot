import re

import discord
from discord.ext import commands

from systems.log_settings import get_log_channel_id


class Owner(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @commands.command(name="role")
    @commands.guild_only()
    @commands.has_guild_permissions(administrator=True)
    async def role(self, ctx, targets: str, role: discord.Role):

        if role >= ctx.guild.me.top_role:
            return await ctx.reply("I cannot assign a role equal to or higher than my top role.")

        if role.is_default() or role.managed:
            return await ctx.reply("That role cannot be assigned with this command.")

        if targets.lower() == "@all":
            members = [
                member for member in ctx.guild.members
                if not member.bot
                and role not in member.roles
                and member.top_role < ctx.guild.me.top_role
            ]
        else:
            ids = re.findall(r"\d{15,25}", targets)
            if not ids:
                return await ctx.reply(
                    "Usage: `!role @Member,@Member @Role` or `!role @all @Role`"
                )

            members = []
            for user_id in dict.fromkeys(map(int, ids)):
                member = ctx.guild.get_member(user_id)
                if member and not member.bot and role not in member.roles:
                    if member.top_role < ctx.guild.me.top_role:
                        members.append(member)

        if not members:
            return await ctx.reply("No eligible members were found.")

        updated = 0
        failed = 0

        for member in members:
            try:
                await member.add_roles(role, reason=f"Role assigned by {ctx.author}")
                updated += 1
            except discord.HTTPException:
                failed += 1

        log_channel = ctx.guild.get_channel(get_log_channel_id(ctx.guild.id, "moderation"))
        if log_channel:
            await log_channel.send(
                f"**Administrator role assignment**\n"
                f"Executor: {ctx.author.mention}\n"
                f"Role: {role.mention}\n"
                f"Updated: `{updated}` · Failed: `{failed}`"
            )

        await ctx.reply(
            f"Role assignment complete. Updated: **{updated}** · Failed: **{failed}**."
        )


async def setup(bot):
    await bot.add_cog(Owner(bot))
