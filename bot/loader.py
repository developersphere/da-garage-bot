EXTENSIONS = [
    "bot.errors",
    "commands.general",
    "commands.welcome",
"commands.goodbye",
        "commands.updates",
    "commands.moderation",
    "commands.setlogs",
    "systems.logging",
    "systems.reaction_roles",
    "systems.presence",
    "systems.autorole",
    "commands.owner",
    "commands.utility",
    "systems.chat_revive",
    "commands.say",
    "commands.reaction_role_management",
    "systems.afk",
]


async def load_extensions(bot):
    for extension in EXTENSIONS:
        await bot.load_extension(extension)
        print(f"[EXTENSION] Loaded {extension}")
