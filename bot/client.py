import discord
from discord.ext import commands
from discord.app_commands import CommandTree

from config import PREFIX, QUICK_NOTICE
from bot.loader import load_extensions


class DaGarageTree(CommandTree):
    async def interaction_check(self, interaction):
        await interaction.response.send_message(
            QUICK_NOTICE,
            ephemeral=True
        )
        return True


class DaGarage(commands.Bot):
    def __init__(self):
        intents = discord.Intents.default()
        intents.guilds = True
        intents.members = True
        intents.messages = True
        intents.message_content = True
        intents.reactions = True

        super().__init__(
            command_prefix=PREFIX,
            intents=intents,
            help_command=None,
            tree_cls=DaGarageTree
        )

        self._startup_complete = False
        self._ready_logged = False

    async def invoke(self, ctx):
        if ctx.command is not None:
            await ctx.send(QUICK_NOTICE)

        await super().invoke(ctx)

    async def setup_hook(self):
        if self._startup_complete:
            return

        print("[STARTUP] Loading extensions...")

        await load_extensions(self)

        print("[STARTUP] Synchronizing global slash commands...")

        synced = await self.tree.sync()

        print(f"[COMMANDS] Synced {len(synced)} global slash commands.")

        self._startup_complete = True
        print("[STARTUP] Initialization completed.")

    async def on_ready(self):
        if self._ready_logged:
            return

        self._ready_logged = True

        print("--------------------------------")
        print("          DA GARAGE")
        print("--------------------------------")
        print(f"Logged in as {self.user}")
        print(f"Bot ID: {self.user.id}")
        print(f"Prefix: {PREFIX}")
        print("Discord gateway: Online")
        print("--------------------------------")

    async def on_resumed(self):
        print("[GATEWAY] Discord connection resumed.")

    async def close(self):
        print("[SHUTDOWN] Closing Da Garage...")

        try:
            await super().close()
        finally:
            print("[SHUTDOWN] Da Garage stopped.")
