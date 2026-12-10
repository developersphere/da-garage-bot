import os
from dotenv import load_dotenv

load_dotenv()

DISCORD_TOKEN = os.getenv("DISCORD_TOKEN")
PREFIX = "!"

GUILD_ID = 1462298009827279022

AUTO_ROLE_ID = 1576964023646162994
AUDIT_LOG_CHANNEL_ID = 1576641517492240525

OWNER_USER_ID = 1528670298755567676

OWNER_ROLE_IDS = {
    int(role_id)
    for role_id in os.getenv("OWNER_ROLE_IDS", "").split(",")
    if role_id.strip().isdigit()
}

TWITCH_URL = "https://www.twitch.tv/dagarage_bot"

QUICK_NOTICE = (
    "⚠️ Prefix commands may be affected by future Discord "
    "platform changes. Please use slash commands where available.\n"
    "-# Reminder: <t:1815091200:R>"
)
