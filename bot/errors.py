import discord
import traceback
from discord.ext import commands
from discord import app_commands


class ErrorHandler(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def report_prefix(self, ctx, message):
        try:
            await ctx.send(message)
        except discord.HTTPException as error:
            print(f"[ERROR HANDLER] Could not send prefix response: {error}")

    async def report_interaction(self, interaction, message):
        try:
            if interaction.response.is_done():
                await interaction.followup.send(message, ephemeral=True)
            else:
                await interaction.response.send_message(
                    message,
                    ephemeral=True
                )
        except discord.HTTPException as error:
            print(f"[ERROR HANDLER] Could not send interaction response: {error}")

    def get_message(self, error):
        original = getattr(error, "original", error)

        if isinstance(original, commands.MissingPermissions):
            return "You don't have permission to use this command."

        if isinstance(original, commands.BotMissingPermissions):
            return "I don't have the required permissions."

        if isinstance(original, app_commands.MissingPermissions):
            return "You don't have permission to use this command."

        if isinstance(original, app_commands.BotMissingPermissions):
            return "I don't have the required permissions."

        if isinstance(original, commands.MissingRequiredArgument):
            return f"Missing argument: `{original.param.name}`."

        if isinstance(original, commands.BadArgument):
            return "One or more arguments are invalid."

        if isinstance(original, commands.NoPrivateMessage):
            return "This command can only be used in a server."

        if isinstance(original, commands.CommandOnCooldown):
            return f"Try again in {original.retry_after:.1f} seconds."

        if isinstance(original, app_commands.CommandOnCooldown):
            return "This command is currently on cooldown."

        if isinstance(original, discord.Forbidden):
            return "Discord denied that action. Check my permissions and role hierarchy."

        if isinstance(original, discord.NotFound):
            return "The requested Discord member, channel, or message no longer exists."

        if isinstance(original, discord.HTTPException):
            return "Discord could not complete that action. Please try again later."

        return None

    @commands.Cog.listener()
    async def on_command_error(self, ctx, error):
        if isinstance(error, commands.CommandNotFound):
            return

        message = self.get_message(error)

        if message is None:
            print(f"[COMMAND ERROR] {ctx.command}: {error}")
            traceback.print_exception(type(error), error, error.__traceback__)
            message = "An unexpected error occurred while running that command."

        await self.report_prefix(ctx, message)

    @commands.Cog.listener()
    async def on_app_command_error(self, interaction, error):
        message = self.get_message(error)

        if message is None:
            print(f"[SLASH COMMAND ERROR] {error}")
            traceback.print_exception(type(error), error, error.__traceback__)
            message = "An unexpected error occurred while running that command."

        await self.report_interaction(interaction, message)


async def setup(bot):
    await bot.add_cog(ErrorHandler(bot))
