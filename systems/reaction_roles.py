import os
import sqlite3

import discord
from discord.ext import commands

DATABASE = "data/da-garage.sqlite"
GUILD_ID = 1462298009827279022


def get_db():
    os.makedirs("data", exist_ok=True)
    db = sqlite3.connect(DATABASE)
    db.execute("""
        CREATE TABLE IF NOT EXISTS reaction_roles (
            guild_id INTEGER NOT NULL,
            channel_id INTEGER NOT NULL,
            message_id INTEGER NOT NULL,
            emoji TEXT NOT NULL,
            role_id INTEGER NOT NULL,
            PRIMARY KEY (message_id, emoji)
        )
    """)
    db.commit()
    return db


class ReactionRoles(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        get_db().close()

    @commands.command(name="rr-add")
    @commands.has_permissions(manage_roles=True)
    async def add_mapping(self, ctx, message_id: int, emoji: str, role: discord.Role):
        if ctx.guild.id != GUILD_ID:
            return await ctx.reply("This command is not enabled in this server.")

        if role >= ctx.guild.me.top_role or role.is_default() or role.managed:
            return await ctx.reply("I cannot assign that role. Check my role hierarchy.")

        channel = ctx.channel
        try:
            message = await channel.fetch_message(message_id)
            await message.add_reaction(emoji)
        except (discord.HTTPException, discord.InvalidArgument):
            return await ctx.reply("I couldn't find that message or add that reaction.")

        db = get_db()
        try:
            db.execute(
                """INSERT OR REPLACE INTO reaction_roles
                (guild_id, channel_id, message_id, emoji, role_id)
                VALUES (?, ?, ?, ?, ?)""",
                (ctx.guild.id, channel.id, message.id, emoji, role.id)
            )
            db.commit()
        finally:
            db.close()

        await ctx.reply(f"Reaction role saved: {emoji} → {role.mention}")

    @commands.command(name="rr-remove")
    @commands.has_permissions(manage_roles=True)
    async def remove_mapping(self, ctx, message_id: int, emoji: str):
        db = get_db()
        try:
            cursor = db.execute(
                "DELETE FROM reaction_roles WHERE message_id = ? AND emoji = ? AND guild_id = ?",
                (message_id, emoji, ctx.guild.id)
            )
            db.commit()
        finally:
            db.close()

        if cursor.rowcount:
            await ctx.reply("Reaction-role mapping removed.")
        else:
            await ctx.reply("No matching mapping was found.")

    async def update_role(self, payload, adding):
        if payload.guild_id != GUILD_ID:
            return

        guild = self.bot.get_guild(payload.guild_id)
        if guild is None:
            return

        member = payload.member

        if member is None:
            member = guild.get_member(payload.user_id)

        if member is None:
            try:
                member = await guild.fetch_member(payload.user_id)
            except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                return

        if member.bot:
            return

        emoji = str(payload.emoji)
        db = get_db()
        try:
            row = db.execute(
                """SELECT role_id FROM reaction_roles
                WHERE guild_id = ? AND message_id = ? AND emoji = ?""",
                (payload.guild_id, payload.message_id, emoji)
            ).fetchone()
        finally:
            db.close()

        if not row:
            return

        role = guild.get_role(row[0])

        if not member or not role or role >= guild.me.top_role:
            return

        try:
            if adding:
                await member.add_roles(role, reason="Reaction role")
            else:
                await member.remove_roles(role, reason="Reaction role removed")
        except discord.HTTPException as error:
            print(f"[REACTION ROLES] {error}")

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload):
        await self.update_role(payload, True)

    @commands.Cog.listener()
    async def on_raw_reaction_remove(self, payload):
        await self.update_role(payload, False)


async def setup(bot):
    await bot.add_cog(ReactionRoles(bot))
