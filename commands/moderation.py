import os
import re
import sqlite3

from datetime import timedelta

import discord
from discord.ext import commands

from systems.log_settings import get_log_channel_id


DATABASE = "data/da-garage.sqlite"


def get_db():
    os.makedirs("data", exist_ok=True)
    db = sqlite3.connect(DATABASE)
    db.execute("""
        CREATE TABLE IF NOT EXISTS warnings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            moderator_id INTEGER NOT NULL,
            reason TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    db.commit()
    return db


def parse_duration(value):
    match = re.fullmatch(r"(\d+)([mhdw])", value.lower())

    if not match:
        raise ValueError("Use a duration such as `10m`, `2h`, or `3d`.")

    amount = int(match.group(1))
    unit = match.group(2)

    durations = {
        "m": timedelta(minutes=amount),
        "h": timedelta(hours=amount),
        "d": timedelta(days=amount),
        "w": timedelta(weeks=amount),
    }

    result = durations[unit]

    if result < timedelta(minutes=1) or result > timedelta(days=28):
        raise ValueError("Timeout duration must be between 1 minute and 28 days.")

    return result


class Moderation(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        get_db().close()

    async def audit(self, guild, action, moderator, target, reason):
        channel = guild.get_channel(get_log_channel_id(guild.id, "moderation"))

        if not channel:
            return

        embed = discord.Embed(
            title=f"Moderation | {action}",
            color=discord.Color.orange(),
            timestamp=discord.utils.utcnow()
        )

        embed.add_field(name="Moderator", value=moderator.mention)
        embed.add_field(name="Target", value=f"{target} (`{target.id}`)")
        embed.add_field(name="Reason", value=reason[:1024], inline=False)

        await channel.send(embed=embed)

    async def check_target(self, ctx, member, require_bot=True):
        if member.id == ctx.guild.owner_id:
            await ctx.send("The server owner cannot be targeted.")
            return False

        if ctx.author.id != ctx.guild.owner_id:
            if member.top_role >= ctx.author.top_role:
                await ctx.send(
                    "You cannot target a member with an equal or higher role."
                )
                return False

        if require_bot:
            bot_member = ctx.guild.me

            if bot_member is None or member.top_role >= bot_member.top_role:
                await ctx.send(
                    "My highest role must be above the target's highest role."
                )
                return False

        return True

    @commands.hybrid_command(name="ban", description="Ban a server member.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(ban_members=True)
    async def ban(self, ctx, member: discord.Member, *, reason="No reason provided"):
        if not await self.check_target(ctx, member):
            return

        if member.id == ctx.author.id:
            return await ctx.send("You cannot ban yourself.")

        await member.ban(reason=reason)

        await self.audit(ctx.guild, "Ban", ctx.author, member, reason)
        await ctx.send(f"🔨 Banned **{member}**. Reason: {reason}")

    @commands.hybrid_command(name="kick", description="Kick a server member.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(kick_members=True)
    async def kick(self, ctx, member: discord.Member, *, reason="No reason provided"):
        if not await self.check_target(ctx, member):
            return

        if member.id == ctx.author.id:
            return await ctx.send("You cannot kick yourself.")

        await member.kick(reason=reason)

        await self.audit(ctx.guild, "Kick", ctx.author, member, reason)
        await ctx.send(f"👢 Kicked **{member}**. Reason: {reason}")

    @commands.hybrid_command(name="timeout", description="Timeout a server member.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(moderate_members=True)
    async def timeout(
        self,
        ctx,
        member: discord.Member,
        duration: str,
        *,
        reason="No reason provided"
    ):
        if not await self.check_target(ctx, member):
            return

        try:
            delta = parse_duration(duration)
        except ValueError as error:
            return await ctx.send(str(error))

        await member.timeout(delta, reason=reason)

        await self.audit(ctx.guild, "Timeout", ctx.author, member, reason)
        await ctx.send(f"⏱️ Timed out **{member}** for `{duration}`.")

    @commands.hybrid_command(name="untimeout", description="Remove a member's timeout.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(moderate_members=True)
    async def untimeout(self, ctx, member: discord.Member, *, reason="No reason provided"):
        if not await self.check_target(ctx, member):
            return

        await member.timeout(None, reason=reason)

        await self.audit(ctx.guild, "Untimeout", ctx.author, member, reason)
        await ctx.send(f"Timeout removed for **{member}**.")

    @commands.hybrid_command(name="warn", description="Warn a server member.")
    @commands.has_guild_permissions(administrator=True)
    async def warn(self, ctx, member: discord.Member, *, reason="No reason provided"):
        if not await self.check_target(ctx, member, require_bot=False):
            return

        db = get_db()

        try:
            db.execute(
                """
                INSERT INTO warnings
                (guild_id, user_id, moderator_id, reason, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    ctx.guild.id,
                    member.id,
                    ctx.author.id,
                    reason,
                    discord.utils.utcnow().isoformat()
                )
            )
            db.commit()
        finally:
            db.close()

        await self.audit(ctx.guild, "Warning", ctx.author, member, reason)
        await ctx.send(f"⚠️ **{member}** has been warned. Reason: {reason}")

    @commands.hybrid_command(name="warnings", description="View a member's warnings.")
    @commands.has_guild_permissions(administrator=True)
    async def warnings(self, ctx, member: discord.Member):
        db = get_db()

        try:
            records = db.execute(
                """
                SELECT id, moderator_id, reason, created_at
                FROM warnings
                WHERE guild_id = ? AND user_id = ?
                ORDER BY id DESC
                LIMIT 15
                """,
                (ctx.guild.id, member.id)
            ).fetchall()
        finally:
            db.close()

        embed = discord.Embed(
            title=f"Warnings | {member}",
            color=discord.Color.orange()
        )

        if not records:
            embed.description = "This member has no recorded warnings."
        else:
            for warning_id, moderator_id, reason, created_at in records:
                embed.add_field(
                    name=f"Warning #{warning_id}",
                    value=(
                        f"Moderator: <@{moderator_id}>\n"
                        f"Reason: {reason}\n"
                        f"Date: {created_at[:10]}"
                    ),
                    inline=False
                )

        await ctx.send(embed=embed)

    @commands.hybrid_command(name="purge", description="Delete recent messages.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(manage_messages=True)
    async def purge(self, ctx, amount: int):
        if not 1 <= amount <= 100:
            return await ctx.send("Choose an amount between 1 and 100.")

        deleted = await ctx.channel.purge(limit=amount + 1)

        await ctx.send(
            f"🧹 Deleted **{max(0, len(deleted) - 1)}** messages.",
            delete_after=5
        )

    @commands.hybrid_command(name="lock", description="Lock the current channel.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(manage_channels=True)
    async def lock(self, ctx):
        overwrite = ctx.channel.overwrites_for(ctx.guild.default_role)
        overwrite.send_messages = False

        await ctx.channel.set_permissions(
            ctx.guild.default_role,
            overwrite=overwrite
        )

        await ctx.send("🔒 This channel has been locked.")

    @commands.hybrid_command(name="unlock", description="Unlock the current channel.")
    @commands.has_guild_permissions(administrator=True)
    @commands.bot_has_permissions(manage_channels=True)
    async def unlock(self, ctx):
        overwrite = ctx.channel.overwrites_for(ctx.guild.default_role)
        overwrite.send_messages = None

        await ctx.channel.set_permissions(
            ctx.guild.default_role,
            overwrite=overwrite
        )

        await ctx.send("🔓 This channel has been unlocked.")


async def setup(bot):
    await bot.add_cog(Moderation(bot))
