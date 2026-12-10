import sqlite3

import discord
from discord import app_commands
from discord.ext import commands

DATABASE = "data/da-garage.sqlite"


class SetLogs(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @app_commands.command(
        name="setlogs",
        description="Configure the server's logging channels."
    )
    @app_commands.guild_only()
    @app_commands.default_permissions(administrator=True)
    @app_commands.checks.has_permissions(administrator=True)
    async def setlogs(
        self,
        interaction: discord.Interaction,
        moderation: discord.TextChannel,
        members: discord.TextChannel,
        server: discord.TextChannel,
    ):
        settings = (
            (interaction.guild_id, "moderation", moderation.id),
            (interaction.guild_id, "members", members.id),
            (interaction.guild_id, "server", server.id),
        )

        try:
            with sqlite3.connect(DATABASE) as db:
                db.executemany(
                    """
                    INSERT INTO log_settings (guild_id, log_type, channel_id)
                    VALUES (?, ?, ?)
                    ON CONFLICT(guild_id, log_type)
                    DO UPDATE SET channel_id = excluded.channel_id
                    """,
                    settings,
                )
        except sqlite3.Error:
            await interaction.response.send_message(
                "Could not save logging settings. Check database initialization.",
                ephemeral=True,
            )
            return

        embed = discord.Embed(
            title="Logging Channels Updated",
            description=(
                f"**Moderation:** {moderation.mention}\n"
                f"**Member activity:** {members.mention}\n"
                f"**Server activity:** {server.mention}"
            ),
            color=discord.Color.green(),
        )

        await interaction.response.send_message(
            embed=embed,
            ephemeral=True,
        )


async def setup(bot):
    await bot.add_cog(SetLogs(bot))
