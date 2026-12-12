import os
import re
import sqlite3
from pathlib import Path
from datetime import timezone

import discord
from discord import app_commands
from discord.ext import commands


DB_PATH = str(Path(__file__).resolve().parent.parent / "data" / "da-garage.sqlite")
DEFAULT_MESSAGE = "Hello {user.name.mention}, welcome to {server.name}!"


def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    return sqlite3.connect(DB_PATH)


def initialize_database():
    with get_db() as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS welcome_settings (
                guild_id TEXT PRIMARY KEY,
                message TEXT NOT NULL,
                disabled INTEGER NOT NULL DEFAULT 0
            )
        """)


def get_settings(guild_id):
    with get_db() as db:
        return db.execute(
            "SELECT message, disabled FROM welcome_settings WHERE guild_id = ?",
            (str(guild_id),)
        ).fetchone()


def save_settings(guild_id, message, disabled):
    with get_db() as db:
        db.execute("""
            INSERT INTO welcome_settings (guild_id, message, disabled)
            VALUES (?, ?, ?)
            ON CONFLICT(guild_id) DO UPDATE SET
                message = excluded.message,
                disabled = excluded.disabled
        """, (str(guild_id), message, int(disabled)))


def timestamp(value):
    if value is None:
        return "Unknown"
    return discord.utils.format_dt(value, style="F")


def format_welcome(member, channel, message):
    guild = member.guild
    owner = guild.owner

    placeholders = {
        "{user.name}": member.name,
        "{user.name.mention}": member.mention,
        "{user.mention}": member.mention,
        "{user.display_name}": member.display_name,
        "{user.id}": str(member.id),
        "{user.tag}": str(member),
        "{user.avatar}": member.display_avatar.url,
        "{user.created_at}": timestamp(member.created_at),
        "{user.joined_at}": timestamp(member.joined_at),

        "{server.name}": guild.name,
        "{server.id}": str(guild.id),
        "{server.member_count}": str(guild.member_count or 0),
        "{server.owner.name}": owner.name if owner else "Unknown",
        "{server.owner.mention}": owner.mention if owner else "Unknown",
        "{server.icon}": guild.icon.url if guild.icon else "",

        "{channel.name}": channel.name,
        "{channel.mention}": channel.mention,
        "{channel.id}": str(channel.id),
    }

    for placeholder, value in placeholders.items():
        message = message.replace(placeholder, value)

    return message


class Welcome(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        initialize_database()

    @app_commands.command(
        name="setwelcome",
        description="Configure the server welcome message."
    )
    @app_commands.describe(
        text=(
            "Welcome message. Leave empty for default. "
            "Placeholders: "
            "{user.name}, {user.name.mention}, {user.mention}, "
            "{user.display_name}, {user.id}, {user.tag}, "
            "{user.avatar}, {user.created_at}, {user.joined_at}, "
            "{server.name}, {server.id}, {server.member_count}, "
            "{server.owner.name}, {server.owner.mention}, "
            "{server.icon}, {channel.name}, {channel.mention}, "
            "{channel.id}"
        ),
        disable="Enable or disable welcome messages."
    )
    @app_commands.default_permissions(administrator=True)
    async def setwelcome(
        self,
        interaction: discord.Interaction,
        text: str = None,
        disable: bool = None
    ):
        if not interaction.guild:
            return await interaction.response.send_message(
                "This command can only be used in a server.",
                ephemeral=True
            )

        if not interaction.user.guild_permissions.administrator:
            return await interaction.response.send_message(
                "You need Administrator permissions to use this command.",
                ephemeral=True
            )

        existing = get_settings(interaction.guild.id)

        if text is not None and text.strip():
            message = text.strip()
        elif existing:
            message = existing[0]
        else:
            message = DEFAULT_MESSAGE

        disabled = bool(disable) if disable is not None else False

        save_settings(interaction.guild.id, message, disabled)

        if disabled:
            status = "disabled"
        else:
            status = "enabled"

        embed = discord.Embed(
            title="Welcome Settings Updated",
            description=(
                f"**Status:** {status}\n"
                f"**Message:**\n{message}"
            ),
            color=discord.Color.green()
        )

        embed.set_footer(text="Da Garage • Welcome System")

        await interaction.response.send_message(
            embed=embed,
            ephemeral=True
        )

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member):
        if member.bot:
            return

        settings = get_settings(member.guild.id)

        if settings:
            message, disabled = settings
            if disabled:
                return
        else:
            message = DEFAULT_MESSAGE

        channel = member.guild.system_channel

        if channel is None or not channel.permissions_for(
            member.guild.me
        ).send_messages:
            channel = next(
                (
                    ch for ch in member.guild.text_channels
                    if ch.permissions_for(member.guild.me).send_messages
                    and ch.permissions_for(member.guild.me).view_channel
                ),
                None
            )

        if channel is None:
            return

        content = format_welcome(member, channel, message)

        try:
            await channel.send(
                content,
                allowed_mentions=discord.AllowedMentions(
                    users=True,
                    roles=False,
                    everyone=False
                )
            )
        except discord.HTTPException:
            pass


async def setup(bot):
    await bot.add_cog(Welcome(bot))
