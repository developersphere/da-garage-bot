from config import OWNER_ROLE_IDS, OWNER_USER_ID


def is_owner(member):
    if member.id == OWNER_USER_ID:
        return True

    return any(role.id in OWNER_ROLE_IDS for role in member.roles)


async def owner_only(ctx):
    if ctx.author.id == OWNER_USER_ID:
        return True

    if any(role.id in OWNER_ROLE_IDS for role in getattr(ctx.author, "roles", [])):
        return True

    if ctx.interaction:
        await ctx.send(
            "You don't have permission to use this command.",
            ephemeral=True
        )
    else:
        await ctx.send("You don't have permission to use this command.")

    return False
