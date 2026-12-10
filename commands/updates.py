import json
import discord
from pathlib import Path
from discord import app_commands
from discord.ext import commands


UPDATES_FILE = (
    Path(__file__).resolve().parent.parent
    / "data"
    / "updates.json"
)


def load_updates():
    if not UPDATES_FILE.exists():
        return []

    try:
        data = json.loads(UPDATES_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, json.JSONDecodeError):
        return []


class Updates(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @app_commands.command(
        name="updates",
        description="View Da Garage announcements and development updates."
    )
    async def updates(self, interaction: discord.Interaction):
        entries = load_updates()

        view = discord.ui.LayoutView(timeout=None)

        header = discord.ui.Container(
            discord.ui.TextDisplay(
                "# Da Garage — Announcements & Updates\n"
                "Latest announcements, notices and development updates."
            )
        )
        view.add_item(header)

        if not entries:
            view.add_item(
                discord.ui.Container(
                    discord.ui.TextDisplay("No announcements have been published yet.")
                )
            )
        else:
            numbered_entries = list(enumerate(entries, start=1))[-18:]

            for update_id, entry in reversed(numbered_entries):
                view.add_item(
                    discord.ui.Container(
                        discord.ui.TextDisplay(
                            f"**#{update_id} — {entry['title']}**\n"
                            f"-# {entry['date']}\n\n"
                            f"{entry['description']}"
                        ),
                        discord.ui.Separator(visible=True),
                    )
                )

        view.add_item(
            discord.ui.Container(
                discord.ui.TextDisplay("-# Da Garage — Official Updates")
            )
        )

        await interaction.response.send_message(view=view, ephemeral=True)


async def setup(bot):
    await bot.add_cog(Updates(bot))
