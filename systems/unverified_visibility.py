import asyncio
import logging

import discord
from discord.ext import commands

log = logging.getLogger("da_garage.unverified_visibility")

UNVERIFIED_ROLE_ID = 1578722356812054538
EXCLUDED_CHANNEL_ID = 1561014008088236162


class UnverifiedVisibility(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.sync_task = None

    async def cog_load(self):
        self.sync_task = asyncio.create_task(self.sync_on_startup())

    async def cog_unload(self):
        if self.sync_task and not self.sync_task.done():
            self.sync_task.cancel()

    async def sync_on_startup(self):
        await self.bot.wait_until_ready()

        for guild in self.bot.guilds:
            await self.sync_guild(guild)

    async def sync_guild(self, guild):
        role = guild.get_role(UNVERIFIED_ROLE_ID)

        if role is None:
            return

        updated = 0
        failed = 0

        for channel in guild.channels:
            if channel.id == EXCLUDED_CHANNEL_ID:
                continue

            try:
                overwrite = channel.overwrites_for(role)

                if overwrite.view_channel is False:
                    continue

                overwrite.view_channel = False

                await channel.set_permissions(
                    role,
                    overwrite=overwrite,
                    reason="Unverified role channel visibility synchronization",
                )

                updated += 1

            except discord.Forbidden:
                failed += 1
                log.warning(
                    "Missing permissions for channel %s (%s)",
                    channel.name,
                    channel.id,
                )

            except discord.HTTPException as error:
                failed += 1
                log.error(
                    "Failed to synchronize channel %s: %s",
                    channel.id,
                    error,
                )

        log.info(
            "Unverified visibility synchronized in %s: %s updated, %s failed.",
            guild.name,
            updated,
            failed,
        )

    @commands.Cog.listener()
    async def on_guild_channel_create(self, channel):
        if channel.id == EXCLUDED_CHANNEL_ID:
            return

        role = channel.guild.get_role(UNVERIFIED_ROLE_ID)

        if role is None:
            return

        try:
            overwrite = channel.overwrites_for(role)
            overwrite.view_channel = False

            await channel.set_permissions(
                role,
                overwrite=overwrite,
                reason="New channel: unverified visibility synchronization",
            )

            log.info(
                "Applied Unverified visibility restriction to %s.",
                channel.name,
            )

        except discord.Forbidden:
            log.warning(
                "Cannot modify new channel %s: missing Manage Channels.",
                channel.id,
            )

        except discord.HTTPException:
            log.exception(
                "Failed to synchronize new channel %s.",
                channel.id,
            )


async def setup(bot):
    await bot.add_cog(UnverifiedVisibility(bot))
