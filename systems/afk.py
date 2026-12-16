import os
import sqlite3
from datetime import datetime, timezone

import discord
from discord.ext import commands

DATABASE = "data/da-garage.sqlite"

GREEN = discord.Color.from_rgb(67, 181, 129)
ORANGE = discord.Color.from_rgb(245, 166, 35)
RED = discord.Color.from_rgb(237, 66, 69)


def get_db():
    os.makedirs("data", exist_ok=True)
    db = sqlite3.connect(DATABASE)
    db.execute("""
        CREATE TABLE IF NOT EXISTS afk (
            guild_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            reason TEXT NOT NULL,
            since TEXT NOT NULL,
            PRIMARY KEY (guild_id, user_id)
        )
    """)
    db.commit()
    return db


def parse_since(value):
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def duration_text(since):
    seconds = max(
        0,
        int((discord.utils.utcnow() - since).total_seconds())
    )
    hours, remainder = divmod(seconds, 3600)
    minutes = remainder // 60

    if hours:
        return f"{hours} hour{'s' if hours != 1 else ''} and {minutes} minute{'s' if minutes != 1 else ''} ago"
    return f"{minutes} minute{'s' if minutes != 1 else ''} ago"


def afk_embed(title, description, color=ORANGE):
    embed = discord.Embed(
        title=title,
        description=description,
        color=color,
        timestamp=discord.utils.utcnow()
    )
    return embed


def history_duration_text(since):
    seconds = max(0, int((discord.utils.utcnow() - since).total_seconds()))

    units = [
        ("year", 365 * 24 * 60 * 60),
        ("day", 24 * 60 * 60),
        ("hour", 60 * 60),
        ("min", 60),
    ]

    parts = []

    for name, length in units:
        amount, seconds = divmod(seconds, length)
        if amount:
            parts.append(f"{amount} {name if amount == 1 else name + 's'}")

    return ", ".join(parts[:2]) if parts else "0 mins"


class AFK(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        get_db().close()

    async def send_afk_response(self, ctx, *args, **kwargs):
        kwargs.setdefault("delete_after", 5)
        return await self.send_afk_response(ctx, *args, **kwargs)

    def get_status(self, guild_id, user_id):
        db = get_db()
        try:
            return db.execute(
                "SELECT reason, since FROM afk WHERE guild_id = ? AND user_id = ?",
                (guild_id, user_id)
            ).fetchone()
        finally:
            db.close()

    def set_status(self, guild_id, user_id, reason):
        db = get_db()
        try:
            db.execute(
                """INSERT INTO afk (guild_id, user_id, reason, since)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(guild_id, user_id)
                DO UPDATE SET reason = excluded.reason""",
                (
                    guild_id,
                    user_id,
                    reason[:500],
                    discord.utils.utcnow().isoformat()
                )
            )
            db.commit()
        finally:
            db.close()

    def clear_status(self, guild_id, user_id):
        db = get_db()
        try:
            cursor = db.execute(
                "DELETE FROM afk WHERE guild_id = ? AND user_id = ?",
                (guild_id, user_id)
            )
            db.commit()
            return cursor.rowcount > 0
        finally:
            db.close()

    @commands.hybrid_group(
        name="afk",
        invoke_without_command=True,
        description="Set your AFK status."
    )
    async def afk(self, ctx, *, reason="AFK"):
        if ctx.guild is None:
            return await self.send_afk_response(ctx, "This command can only be used in a server.")

        existing = self.get_status(ctx.guild.id, ctx.author.id)
        self.set_status(ctx.guild.id, ctx.author.id, reason)

        embed = afk_embed(
            "AFK Status Set",
            f"💤 {ctx.author.mention} is now AFK.\n\n"
            f"**Reason:** {reason[:500]}\n"
            f"**AFK since:** <t:{int(datetime.now(timezone.utc).timestamp())}:F>",
            ORANGE
        )

        if existing:
            embed.description = (
                f"💤 {ctx.author.mention}, your AFK reason has been updated.\n\n"
                f"**Reason:** {reason[:500]}\n"
                f"Your original AFK start time has been preserved."
            )

        await self.send_afk_response(ctx, embed=embed)

    @afk.command(name="history", description="View members currently AFK.")
    async def afk_history(self, ctx):
        if ctx.guild is None:
            return await self.send_afk_response(ctx, "This command can only be used in a server.")

        db = get_db()
        try:
            rows = db.execute(
                """SELECT user_id, reason, since
                FROM afk
                WHERE guild_id = ?
                ORDER BY since ASC""",
                (ctx.guild.id,)
            ).fetchall()
        finally:
            db.close()

        view = discord.ui.LayoutView(timeout=None)

        header = discord.ui.Container(accent_color=ORANGE)
        header.add_item(
            discord.ui.TextDisplay(
                f"# AFK History\nCurrently AFK: **{len(rows)}**"
            )
        )
        view.add_item(header)

        for user_id, reason, since_value in rows[:19]:
            since = parse_since(since_value)
            timestamp = int(since.timestamp())

            panel = discord.ui.Container(accent_color=ORANGE)
            panel.add_item(
                discord.ui.TextDisplay(
                    f"**<@{user_id}>**\n"
                    f"-# {reason}\n"
                    f"**User has been away since:** <t:{timestamp}:R>"
                )
            )
            view.add_item(panel)

        if not rows:
            empty = discord.ui.Container(accent_color=GREEN)
            empty.add_item(
                discord.ui.TextDisplay("No members are currently AFK.")
            )
            view.add_item(empty)

        await self.send_afk_response(ctx, view=view, ephemeral=True)

    @afk.command(name="edit", description="Change your AFK reason.")
    async def afk_edit(self, ctx, *, reason: str):
        if ctx.guild is None:
            return await self.send_afk_response(ctx, "This command can only be used in a server.")

        status = self.get_status(ctx.guild.id, ctx.author.id)
        if not status:
            return await self.send_afk_response(ctx, 
                embed=afk_embed("Not AFK", "You are not currently AFK.", RED)
            )

        self.set_status(ctx.guild.id, ctx.author.id, reason)

        embed = afk_embed(
            "AFK Reason Updated",
            f"{ctx.author.mention}, your AFK reason has been updated.\n\n"
            f"**New reason:** {reason[:500]}\n"
            f"**AFK since:** <t:{int(parse_since(status[1]).timestamp())}:F>",
            GREEN
        )
        await self.send_afk_response(ctx, embed=embed)

    async def remove_afk(self, ctx):
        if ctx.guild is None:
            return await self.send_afk_response(ctx, "This command can only be used in a server.")

        status = self.get_status(ctx.guild.id, ctx.author.id)
        if not status:
            return await self.send_afk_response(ctx, 
                embed=afk_embed("Not AFK", "You are not currently AFK.", RED)
            )

        since = parse_since(status[1])
        self.clear_status(ctx.guild.id, ctx.author.id)

        embed = afk_embed(
            "Welcome Back!",
            f"Welcome back, {ctx.author.mention}. Your AFK status has been removed.\n\n"
            f"**You have been AFK since:** <t:{int(since.timestamp())}:F>\n"
            f"**Duration:** {duration_text(since)}",
            GREEN
        )
        await self.send_afk_response(ctx, embed=embed)

    @afk.command(name="off", description="Remove your AFK status.")
    async def afk_off(self, ctx):
        await self.remove_afk(ctx)

    @afk.command(name="remove", description="Remove your AFK status.")
    async def afk_remove(self, ctx):
        await self.remove_afk(ctx)

    @commands.Cog.listener()
    async def on_message(self, message):
        if message.author.bot or message.guild is None:
            return

        ctx = await self.bot.get_context(message)
        if ctx.valid:
            return

        status = self.get_status(message.guild.id, message.author.id)
        if status:
            since = parse_since(status[1])
            self.clear_status(message.guild.id, message.author.id)

            embed = afk_embed(
                "Welcome Back!",
                f"Welcome back, {message.author.mention}. Your AFK status has been removed.\n\n"
                f"**You have been AFK since:** <t:{int(since.timestamp())}:F>\n"
                f"**Duration:** {duration_text(since)}",
                GREEN
            )
            await message.channel.send(embed=embed, delete_after=5)

        notified = set()

        for member in message.mentions:
            if member.id in notified or member.id == message.author.id:
                continue

            notified.add(member.id)
            status = self.get_status(message.guild.id, member.id)

            if status:
                reason, since_value = status
                since = parse_since(since_value)

                embed = afk_embed(
                    f"{member.display_name} is AFK",
                    f"💤 {member.mention} is currently AFK.\n\n"
                    f"**Reason:** {reason}\n"
                    f"**AFK since:** <t:{int(since.timestamp())}:F>\n"
                    f"**Duration:** {duration_text(since)}",
                    ORANGE
                )
                await message.channel.send(embed=embed)


async def setup(bot):
    await bot.add_cog(AFK(bot))
