import asyncio

import discord
from discord.ext import commands
from discord.http import Route


class NameStyleSync(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.sync_lock = asyncio.Lock()

        self.style = {
            "display_name_font_id": 10,
            "display_name_effect_id": 7,
            "display_name_colors": [
                16777215,
                16776960,
                16777215,
                16776960,
                16777215,
            ],
        }

    async def apply_style(self, guild):
        if self.bot.user is None:
            return

        bot_id = self.bot.user.id
        guild_id = guild.id

        route = Route(
            "PATCH",
            "/guilds/{guild_id}/members/@me",
            guild_id=guild_id,
        )

        try:
            await self.bot.http.request(
                route,
                json=self.style,
            )

            print(
                f"[NAME STYLE] Applied | "
                f"Guild: {guild_id} | Bot: {bot_id} | "
                f"Vampyre + Prism"
            )

        except discord.Forbidden:
            print(
                f"[NAME STYLE] Forbidden | Guild: {guild_id}"
            )

        except discord.NotFound:
            print(
                f"[NAME STYLE] Member not found | Guild: {guild_id}"
            )

        except discord.HTTPException as error:
            print(
                f"[NAME STYLE] HTTP Error | "
                f"Guild: {guild_id} | {error}"
            )

        except Exception as error:
            print(
                f"[NAME STYLE] Unexpected error | "
                f"Guild: {guild_id} | {error}"
            )

    async def synchronize_all(self):
        async with self.sync_lock:
            guilds = list(self.bot.guilds)

            print(
                f"[NAME STYLE] Starting synchronization | "
                f"Bot: {self.bot.user.id} | "
                f"Servers: {len(guilds)}"
            )

            for guild in guilds:
                await self.apply_style(guild)

            print("[NAME STYLE] Synchronization completed.")

    @commands.Cog.listener()
    async def on_ready(self):
        await self.synchronize_all()

    @commands.Cog.listener()
    async def on_guild_join(self, guild):
        print(
            f"[NAME STYLE] New server detected: {guild.id}"
        )

        async with self.sync_lock:
            await self.apply_style(guild)


async def setup(bot):
    await bot.add_cog(NameStyleSync(bot))
    print("[EXTENSION] Loaded systems.name_style")
