import discord
from discord import app_commands
from discord.ext import commands

from .welcome import get_db, format_welcome

DEFAULT_MESSAGE = (
    "Goodbye {user.name}, we'll miss you from {server.name}!"
)


def initialize_database():
    with get_db() as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS goodbye_settings (
                guild_id TEXT PRIMARY KEY,
                message TEXT NOT NULL,
                disabled INTEGER NOT NULL DEFAULT 0
            )
        """)


def get_settings(guild_id):
    with get_db() as db:
        return db.execute(
            "SELECT message, disabled FROM goodbye_settings WHERE guild_id = ?",
            (str(guild_id),)
        ).fetchone()


def save_settings(guild_id, message, disabled):
    with get_db() as db:
        db.execute("""
            INSERT INTO goodbye_settings (guild_id, message, disabled)
            VALUES (?, ?, ?)
            ON CONFLICT(guild_id) DO UPDATE SET
                message = excluded.message,
                disabled = excluded.disabled
        """, (str(guild_id), message, int(disabled)))


class Goodbye(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        initialize_database()

    @app_commands.command(
        name="setgoodbye",
        description="Configure server goodbye messages."
    )
    @app_commands.describe(
        text="Message; placeholders: {user.name.mention}, {user.name}, {server.name}",
        disable="Enable or disable goodbye messages."
    )
    @app_commands.default_permissions(administrator=True)
    async def setgoodbye(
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

        message = text.strip() if text and text.strip() else DEFAULT_MESSAGE
        disabled = bool(disable) if disable is not None else False

        save_settings(
            interaction.guild.id,
            message,
            disabled
        )

        embed = discord.Embed(
            title="Goodbye Settings Updated",
            description=(
                f"**Status:** {'Disabled' if disabled else 'Enabled'}\n"
                f"**Message:**\n{message}"
            ),
            color=discord.Color.orange()
        )

        embed.set_footer(text="Da Garage • Goodbye System")

        await interaction.response.send_message(
            embed=embed,
            ephemeral=True
        )

    @commands.Cog.listener()
    async def on_member_remove(self, member: discord.Member):
        settings = get_settings(member.guild.id)

        if settings:
            message, disabled = settings
            if disabled:
                return
        else:
            message = DEFAULT_MESSAGE

        channel = member.guild.system_channel
        me = member.guild.me

        if me is None:
            return

        if channel is None or not (
            channel.permissions_for(me).view_channel
            and channel.permissions_for(me).send_messages
        ):
            channel = next(
                (
                    ch for ch in member.guild.text_channels
                    if ch.permissions_for(me).view_channel
                    and ch.permissions_for(me).send_messages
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
    await bot.add_cog(Goodbye(bot))
