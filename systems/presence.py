import os

import discord
from aiohttp import web
from discord.ext import commands

from config import GUILD_ID, TWITCH_URL


STATUS_PORT = int(os.getenv("PORT", "25648"))


class PresenceStatus(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.runner = None

    @commands.Cog.listener()
    async def on_guild_join(self, guild):
        await self.update_presence()

    @commands.Cog.listener()
    async def on_guild_remove(self, guild):
        await self.update_presence()

    async def update_presence(self):
        guild = self.bot.get_guild(GUILD_ID)

        if guild is None:
            print("[PRESENCE] Target guild is unavailable.")
            return

        member_count = guild.member_count or 0

        total_members = sum(
            guild.member_count or 0
            for guild in self.bot.guilds
        )

        activity = discord.Streaming(
            name=f"{total_members:,} total members across all servers.",
            url=TWITCH_URL
        )

        await self.bot.change_presence(
            status=discord.Status.online,
            activity=activity
        )

        print(f"[PRESENCE] Updated activity: {total_members:,} total members across all servers.")

    @commands.Cog.listener()
    async def on_ready(self):
        await self.update_presence()

    @commands.Cog.listener()
    async def on_member_join(self, member):
        if member.guild.id == GUILD_ID:
            await self.update_presence()

    @commands.Cog.listener()
    async def on_member_remove(self, member):
        if member.guild.id == GUILD_ID:
            await self.update_presence()

    async def health(self, request):
        return web.json_response({
            "status": "ok",
            "service": "Da Garage Bot",
            "discord_connected": self.bot.is_ready()
        })

    async def status(self, request):
        guild = self.bot.get_guild(GUILD_ID)

        return web.json_response({
            "bot": str(self.bot.user) if self.bot.user else None,
            "bot_id": self.bot.user.id if self.bot.user else None,
            "discord_connected": self.bot.is_ready(),
            "latency_ms": round(self.bot.latency * 1000)
                if self.bot.is_ready() else None,
            "guild": {
                "id": guild.id,
                "name": guild.name,
                "member_count": guild.member_count
            } if guild else None,
            "twitch_url": TWITCH_URL
        })

    async def start_api(self):
        app = web.Application()
        app.router.add_get("/health", self.health)
        app.router.add_get("/status", self.status)

        self.runner = web.AppRunner(app)
        await self.runner.setup()

        site = web.TCPSite(
            self.runner,
            host="0.0.0.0",
            port=STATUS_PORT
        )

        try:
            await site.start()
            print(f"[STATUS API] Listening on port {STATUS_PORT}.")
        except OSError as error:
            print(f"[STATUS API] Could not start: {error}")
            await self.runner.cleanup()
            self.runner = None

    async def cog_load(self):
        await self.start_api()

    async def cog_unload(self):
        if self.runner:
            await self.runner.cleanup()
            self.runner = None


async def setup(bot):
    await bot.add_cog(PresenceStatus(bot))
