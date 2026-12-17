import traceback

import discord
from discord.ext import commands
from discord import app_commands


class ErrorHandler(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    def create_error_view(self, message):
        view = discord.ui.LayoutView(timeout=None)

        container = discord.ui.Container(
            discord.ui.TextDisplay(
                content=f"## Command Error\n{message}"
            )
        )

        view.add_item(container)
        return view

    async def report_prefix(self, ctx, message):
        try:
            await ctx.send(view=self.create_error_view(message))
        except discord.HTTPException as error:
            print(f"[ERROR HANDLER] Could not send prefix response: {error}")

    async def report_interaction(self, interaction, message):
        try:
            view = self.create_error_view(message)

            if interaction.response.is_done():
                await interaction.followup.send(view=view, ephemeral=True)
            else:
                await interaction.response.send_message(
                    view=view,
                    ephemeral=True
                )
        except discord.HTTPException as error:
            print(f"[ERROR HANDLER] Could not send interaction response: {error}")

    def unwrap_error(self, error):
        while hasattr(error, "original"):
            original = error.original
            if original is error:
                break
            error = original
        return error

    def get_message(self, error):
        original = self.unwrap_error(error)

        if isinstance(original, (
            commands.MissingPermissions,
            app_commands.MissingPermissions
        )):
            return "You don't have permission to use this command."

        if isinstance(original, (
            commands.BotMissingPermissions,
            app_commands.BotMissingPermissions
        )):
            return "I don't have the required permissions."

        if isinstance(original, commands.MissingRequiredArgument):
            return f"Missing argument: `{original.param.name}`."

        if isinstance(original, commands.BadArgument):
            return "One or more arguments are invalid."

        if isinstance(original, commands.NoPrivateMessage):
            return "This command can only be used in a server."

        if isinstance(original, (
            commands.CommandOnCooldown,
            app_commands.CommandOnCooldown
        )):
            retry_after = getattr(original, "retry_after", None)
            if retry_after is not None:
                return f"Please try again in {retry_after:.1f} seconds."
            return "This command is currently on cooldown."

        if isinstance(original, discord.Forbidden):
            return "Discord denied that action. Check my permissions and role hierarchy."

        if isinstance(original, discord.NotFound):
            return "The requested Discord member, channel, or message no longer exists."

        if isinstance(original, discord.HTTPException):
            return "Discord could not complete that action. Please try again later."

        return None

    def log_unexpected_error(self, error, command_type, command):
        print(f"\n[{command_type} ERROR] {command}")
        traceback.print_exception(type(error), error, error.__traceback__)

    @commands.Cog.listener()
    async def on_command_error(self, ctx, error):
        if isinstance(error, commands.CommandNotFound):
            return

        message = self.get_message(error)

        if message is None:
            self.log_unexpected_error(
                self.unwrap_error(error),
                "PREFIX COMMAND",
                ctx.command
            )
            message = "An unexpected error occurred while running this command."

        await self.report_prefix(ctx, message)

    @commands.Cog.listener()
    async def on_app_command_error(self, interaction, error):
        message = self.get_message(error)

        if message is None:
            self.log_unexpected_error(
                self.unwrap_error(error),
                "SLASH COMMAND",
                interaction.command
            )
            message = "An unexpected error occurred while running this command."

        await self.report_interaction(interaction, message)


async def setup(bot):
    await bot.add_cog(ErrorHandler(bot))
