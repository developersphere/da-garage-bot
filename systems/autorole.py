import discord
from discord.ext import commands

from config import AUTO_ROLE_ID


class AutoRole(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @commands.Cog.listener()
    async def on_member_join(self, member):
        if member.guild.id != 1462298009827279022:
            return

        role = member.guild.get_role(AUTO_ROLE_ID)
        if not role:
            print(f"[AUTOROLE] Role {AUTO_ROLE_ID} was not found.")
            return

        try:
            await member.add_roles(role, reason="Automatic member role")
            print(f"[AUTOROLE] Assigned {role.name} to {member}.")
        except discord.HTTPException as error:
            print(f"[AUTOROLE] Failed for {member}: {error}")


async def setup(bot):
    await bot.add_cog(AutoRole(bot))
