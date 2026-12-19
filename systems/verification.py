import logging

import discord
from discord.ext import commands

log = logging.getLogger("da_garage.verification")

VERIFICATION_MESSAGE_ID = 1578668451898073170
VERIFICATION_EMOJI_ID = 1487386086627082330

UNVERIFIED_ROLE_ID = 1578722356812054538
VERIFIED_ROLE_ID = 1576208181779112106


class Verification(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @commands.Cog.listener()
    async def on_member_join(self, member):
        role = member.guild.get_role(UNVERIFIED_ROLE_ID)

        if role is None:
            log.error(
                "Unverified role not found in %s.",
                member.guild.name,
            )
            return

        try:
            await member.add_roles(
                role,
                reason="Automatic role assignment for new members",
            )
            log.info("Assigned Unverified to %s.", member)

        except discord.Forbidden:
            log.error("Cannot assign Unverified: missing permissions.")

        except discord.HTTPException:
            log.exception("Failed to assign Unverified to %s.", member)

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload):
        if payload.message_id != VERIFICATION_MESSAGE_ID:
            return

        if payload.emoji.id != VERIFICATION_EMOJI_ID:
            return

        if payload.guild_id is None:
            return

        if self.bot.user and payload.user_id == self.bot.user.id:
            return

        guild = self.bot.get_guild(payload.guild_id)
        if guild is None:
            return

        member = payload.member or guild.get_member(payload.user_id)

        if member is None:
            try:
                member = await guild.fetch_member(payload.user_id)
            except discord.HTTPException:
                log.exception("Could not retrieve verifying member.")
                return

        if member.bot:
            return

        unverified = guild.get_role(UNVERIFIED_ROLE_ID)
        verified = guild.get_role(VERIFIED_ROLE_ID)

        if unverified is None or verified is None:
            log.error("Verification roles are missing in %s.", guild.name)
            return

        try:
            if verified not in member.roles:
                await member.add_roles(
                    verified,
                    reason="Verified through the verification reaction",
                )

            if unverified in member.roles:
                await member.remove_roles(
                    unverified,
                    reason="Member completed reaction verification",
                )

            log.info("Successfully verified %s.", member)

        except discord.Forbidden:
            log.error(
                "Cannot update verification roles for %s. "
                "Check Manage Roles and role hierarchy.",
                member,
            )

        except discord.HTTPException:
            log.exception("Verification failed for %s.", member)


async def setup(bot):
    await bot.add_cog(Verification(bot))
