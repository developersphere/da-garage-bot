import os
import sqlite3

import discord
from discord.ext import commands

DATABASE = "data/da-garage.sqlite"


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


class AFK(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        get_db().close()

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
                DO UPDATE SET reason = excluded.reason, since = excluded.since""",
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

    @commands.hybrid_group(name="afk", invoke_without_command=True,
                           description="Set your AFK status.")
    async def afk(self, ctx, *, reason="AFK"):
        if ctx.guild is None:
            return await ctx.send("This command can only be used in a server.")

        self.set_status(ctx.guild.id, ctx.author.id, reason)
        await ctx.send(f"💤 **{ctx.author.display_name}** is now AFK: {reason[:500]}")

    @afk.command(name="edit", description="Change your AFK reason.")
    async def afk_edit(self, ctx, *, reason: str):
        if ctx.guild is None:
            return await ctx.send("This command can only be used in a server.")
        if not self.get_status(ctx.guild.id, ctx.author.id):
            return await ctx.send("You are not currently AFK.")

        self.set_status(ctx.guild.id, ctx.author.id, reason)
        await ctx.send("Your AFK reason has been updated.")

    @afk.command(name="remove", description="Remove your AFK status.")
    async def afk_remove(self, ctx):
        if ctx.guild is None:
            return await ctx.send("This command can only be used in a server.")
        if not self.clear_status(ctx.guild.id, ctx.author.id):
            return await ctx.send("You are not currently AFK.")

        await ctx.send("Welcome back! Your AFK status has been removed.")

    @commands.Cog.listener()
    async def on_message(self, message):
        if message.author.bot or message.guild is None:
            return

        ctx = await self.bot.get_context(message)
        if ctx.valid:
            return
        if message.guild is None or message.author.bot:
            return

        if self.clear_status(message.guild.id, message.author.id):
            await message.channel.send(
                f"Welcome back, {message.author.mention}. Your AFK status has been removed."
            )

        notified = set()
        for member in message.mentions:
            if member.id in notified or member.id == message.author.id:
                continue
            notified.add(member.id)

            status = self.get_status(message.guild.id, member.id)
            if status:
                reason, since = status
                await message.channel.send(
                    f"💤 **{member.display_name}** is AFK: {reason}"
                )


async def setup(bot):
    await bot.add_cog(AFK(bot))
