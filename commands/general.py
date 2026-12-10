import discord
from discord.ext import commands



class General(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @commands.hybrid_command(
        name="ping",
        description="Check Da Garage's latency."
    )
    async def ping(self, ctx):
        latency = round(self.bot.latency * 1000)
        await ctx.send(f"🏓 Pong! `{latency}ms`")

    @commands.hybrid_command(
        name="help",
        description="Display Da Garage commands."
    )
    async def help(self, ctx):
        embed = discord.Embed(
            title="Da Garage | Commands",
            description="Here are the available command categories.",
            color=discord.Color.dark_grey()
        )

        embed.add_field(
            name="General",
            value="`!ping` · `/ping`\n`!help` · `/help`",
            inline=False
        )

        embed.add_field(
            name="Moderation",
            value="Moderation commands coming soon.",
            inline=False
        )

        embed.add_field(
            name="Subcommands",
            value="AFK commands coming soon.",
            inline=False
        )

        await ctx.send(embed=embed)


async def setup(bot):
    await bot.add_cog(General(bot))
