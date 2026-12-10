import asyncio
import logging

from config import DISCORD_TOKEN
from bot.client import DaGarage
from database.init import initialize_database


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s"
)


async def main():
    if not DISCORD_TOKEN:
        raise RuntimeError("DISCORD_TOKEN is missing from .env")

    print("[STARTUP] Initializing database...")
    initialize_database()

    bot = DaGarage()

    try:
        print("[STARTUP] Connecting to Discord...")
        async with bot:
            await bot.start(DISCORD_TOKEN)

    except asyncio.CancelledError:
        print("[SHUTDOWN] Startup task cancelled.")
        raise

    except Exception:
        logging.exception("[FATAL] Da Garage encountered a startup/runtime failure.")
        raise


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("[SHUTDOWN] Interrupted by operator.")
