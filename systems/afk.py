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
        kwargs.setdefault("delete_after", 10)
        return await ctx.send(*args, **kwargs)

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
            db.execute("""
                CREATE TABLE IF NOT EXISTS afk_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    guild_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    reason TEXT NOT NULL,
                    since TEXT NOT NULL,
                    ended_at TEXT NOT NULL
                )
            """)

            db.execute(
                """
                INSERT INTO afk_history
                    (guild_id, user_id, reason, since, ended_at)
                SELECT guild_id, user_id, reason, since, ?
                FROM afk
                WHERE guild_id = ? AND user_id = ?
                """,
                (discord.utils.utcnow().isoformat(), guild_id, user_id)
            )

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

    @afk.command(
        name="history",
        description="View previously AFK sessions."
    )
    async def afk_history(self, ctx):
        if ctx.guild is None:
            return await self.send_afk_response(
                ctx,
                "This command can only be used in a server."
            )

        db = get_db()
        try:
            db.execute("""
                CREATE TABLE IF NOT EXISTS afk_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    guild_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    reason TEXT NOT NULL,
                    since TEXT NOT NULL,
                    ended_at TEXT NOT NULL
                )
            """)

            rows = db.execute(
                """
                SELECT user_id, reason, since, ended_at
                FROM afk_history
                WHERE guild_id = ?
                ORDER BY id DESC
                """,
                (ctx.guild.id,)
            ).fetchall()
        finally:
            db.close()

        class AFKHistoryView(discord.ui.LayoutView):
            def __init__(self):
                super().__init__(timeout=300)
                self.page = 0
                self.per_page = 10
                self.render_page()

            def render_page(self):
                self.clear_items()

                total = len(rows)
                total_pages = max(1, (total + self.per_page - 1) // self.per_page)

                header = discord.ui.Container(accent_color=ORANGE)
                header.add_item(
                    discord.ui.TextDisplay(
                        f"# AFK History\n"
                        f"Completed sessions: **{total}**\n"
                        f"Page **{self.page + 1}** of **{total_pages}**"
                    )
                )
                self.add_item(header)

                page_rows = rows[
                    self.page * self.per_page:
                    (self.page + 1) * self.per_page
                ]

                if not page_rows:
                    empty = discord.ui.Container(accent_color=GREEN)
                    empty.add_item(
                        discord.ui.TextDisplay(
                            "No completed AFK sessions have been recorded yet."
                        )
                    )
                    self.add_item(empty)
                else:
                    # Split entries into two panels to keep each
                    # TextDisplay comfortably below Discord's limit.
                    for offset in range(0, len(page_rows), 5):
                        entries = page_rows[offset:offset + 5]
                        lines = []

                        for user_id, reason, since_value, ended_at in entries:
                            started_timestamp = int(
                                parse_since(since_value).timestamp()
                            )
                            ended_timestamp = int(
                                parse_since(ended_at).timestamp()
                            )

                            duration_seconds = max(
                                0, ended_timestamp - started_timestamp
                            )

                            days, remainder = divmod(duration_seconds, 86400)
                            hours, remainder = divmod(remainder, 3600)
                            minutes, seconds = divmod(remainder, 60)

                            duration_parts = []
                            if days:
                                duration_parts.append(f"{days}d")
                            if hours:
                                duration_parts.append(f"{hours}h")
                            if minutes:
                                duration_parts.append(f"{minutes}m")
                            duration_parts.append(f"{seconds}s")

                            duration = " ".join(duration_parts)

                            lines.append(
                                f"**<@{user_id}>**\n"
                                f"-# {reason or 'AFK'}\n"
                                f"**AFK started:** <t:{started_timestamp}:F>\n"
                                f"**AFK ended:** <t:{ended_timestamp}:F>\n"
                                f"**Duration:** {duration}"
                            )

                        panel = discord.ui.Container(accent_color=ORANGE)
                        panel.add_item(
                            discord.ui.TextDisplay("\n\n".join(lines))
                        )
                        self.add_item(panel)

                if total_pages > 1:
                    row = discord.ui.ActionRow()

                    previous = discord.ui.Button(
                        label="Previous",
                        style=discord.ButtonStyle.secondary,
                        disabled=self.page == 0
                    )
                    next_button = discord.ui.Button(
                        label="Next",
                        style=discord.ButtonStyle.secondary,
                        disabled=self.page >= total_pages - 1
                    )

                    previous.callback = self.previous_page
                    next_button.callback = self.next_page

                    row.add_item(previous)
                    row.add_item(next_button)
                    self.add_item(row)

            async def change_page(self, interaction, direction):
                if interaction.user.id != ctx.author.id:
                    return await interaction.response.send_message(
                        "Only the person who opened this history can navigate it.",
                        ephemeral=True
                    )

                total_pages = max(
                    1,
                    (len(rows) + self.per_page - 1) // self.per_page
                )

                self.page = max(
                    0,
                    min(self.page + direction, total_pages - 1)
                )

                self.render_page()
                await interaction.response.edit_message(view=self)

            async def previous_page(self, interaction):
                await self.change_page(interaction, -1)

            async def next_page(self, interaction):
                await self.change_page(interaction, 1)

        view = AFKHistoryView()

        # Slash invocation: ephemeral.
        # Prefix invocation: Discord requires a normal channel message.
        await ctx.send(
            view=view,
            ephemeral=ctx.interaction is not None
        )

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
