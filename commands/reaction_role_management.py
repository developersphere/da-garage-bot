import sqlite3

import discord
from discord.ext import commands

from config import GUILD_ID
from bot.permissions import owner_only


class ReactionRoleManagement(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @commands.hybrid_command(
        name="rr-list",
        description="List configured reaction-role mappings."
    )
    async def rr_list(self, ctx):
        if ctx.guild is None or ctx.guild.id != GUILD_ID:
            return await ctx.send("This command is unavailable here.")

        if not await owner_only(ctx):
            return

        with sqlite3.connect("data/da-garage.sqlite") as db:
            rows = db.execute(
                """SELECT message_id, emoji, role_id
                FROM reaction_roles
                WHERE guild_id = ?
                ORDER BY message_id""",
                (ctx.guild.id,)
            ).fetchall()

        if not rows:
            return await ctx.send("No reaction-role mappings are configured.")

        embed = discord.Embed(
            title="Da Garage | Reaction Roles",
            color=discord.Color.dark_grey()
        )

        for message_id, emoji, role_id in rows[:25]:
            role = ctx.guild.get_role(role_id)
            embed.add_field(
                name=f"Message {message_id}",
                value=f"Emoji: {emoji}\nRole: {role.mention if role else f'Unknown role ({role_id})'}",
                inline=False
            )

        if len(rows) > 25:
            embed.set_footer(text=f"Showing 25 of {len(rows)} mappings.")

        await ctx.send(embed=embed)


async def setup(bot):
    await bot.add_cog(ReactionRoleManagement(bot))
