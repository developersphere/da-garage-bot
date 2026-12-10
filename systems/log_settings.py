import os
import sqlite3

from config import AUDIT_LOG_CHANNEL_ID

DATABASE = "data/da-garage.sqlite"

DEFAULTS = {
    "moderation": AUDIT_LOG_CHANNEL_ID,
    "members": int(os.getenv("USER_LOG_CHANNEL_ID", "0") or 0),
    "server": int(os.getenv("SERVER_LOG_CHANNEL_ID", "0") or 0),
}


def get_log_channel_id(guild_id, log_type):
    if log_type not in DEFAULTS:
        return 0

    try:
        with sqlite3.connect(DATABASE) as db:
            row = db.execute(
                """
                SELECT channel_id
                FROM log_settings
                WHERE guild_id = ? AND log_type = ?
                """,
                (guild_id, log_type)
            ).fetchone()

        if row:
            return row[0]
    except sqlite3.Error:
        pass

    return DEFAULTS[log_type]
