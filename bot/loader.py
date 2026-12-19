EXTENSIONS = [
    "systems.name_style",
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
    "commands.reaction_role_management",
    "systems.afk",
    "systems.verification",
    "systems.unverified_visibility",
    "systems.ai_chat",
]


async def load_extensions(bot):
    for extension in EXTENSIONS:
        await bot.load_extension(extension)
        print(f"[EXTENSION] Loaded {extension}")
