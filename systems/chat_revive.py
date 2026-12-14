import os
import re
import time
from datetime import timedelta
import sqlite3
from pathlib import Path

import aiohttp
import discord
from discord.ext import commands, tasks
from dotenv import load_dotenv

load_dotenv()

CHANNEL_ID = 1463005915337724119
ROLE_ID = 1483393584341454869
INTERVAL = 24 * 60 * 60

DB_PATH = Path("data/da-garage.sqlite")


class ChatRevive(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)

        with sqlite3.connect(DB_PATH) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS chat_revive (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    next_run REAL NOT NULL
                )
            """)
            db.execute("""
                INSERT OR IGNORE INTO chat_revive (id, next_run)
                VALUES (1, ?)
            """, (time.time() + INTERVAL,))

        self.scheduler.start()

    def cog_unload(self):
        self.scheduler.cancel()

    def get_next_run(self):
        with sqlite3.connect(DB_PATH) as db:
            row = db.execute(
                "SELECT next_run FROM chat_revive WHERE id = 1"
            ).fetchone()
        return row[0] if row else None

    def schedule_next(self):
        with sqlite3.connect(DB_PATH) as db:
            db.execute(
                "UPDATE chat_revive SET next_run = ? WHERE id = 1",
                (time.time() + INTERVAL,)
            )

    async def generate_question(self):
        api_key = os.getenv("GROQ_API_KEY", "").strip()
        model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()

        if not api_key:
            raise RuntimeError("GROQ_API_KEY is missing from Da Garage .env")

        payload = {
            "model": model,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You write engaging Discord community chat-revive "
                        "questions. Return exactly one short, natural, "
                        "interesting question. Make it easy for members "
                        "to answer. No introduction, no quotation marks, "
                        "no markdown, and no role or user mentions."
                    )
                },
                {
                    "role": "user",
                    "content": "Create a fresh conversation starter."
                }
            ],
            "temperature": 1.0,
            "max_completion_tokens": 100
        }

        timeout = aiohttp.ClientTimeout(total=30)

        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json"
                },
                json=payload
            ) as response:
                if response.status != 200:
                    error = await response.text()
                    raise RuntimeError(
                        f"Groq HTTP {response.status}: {error[:400]}"
                    )
                data = await response.json()

        question = data["choices"][0]["message"]["content"] or ""
        question = question.strip().strip("\"'` ")
        question = re.sub(r"<@!?&?\d+>", "", question)
        question = question.replace("@everyone", "everyone")
        question = question.replace("@here", "here")
        question = " ".join(question.split())[:250].strip()

        if not question:
            raise RuntimeError("Groq returned an empty question.")

        if question[-1] not in "?!.":
            question += "?"

        return question

    @tasks.loop(seconds=60)
    async def scheduler(self):
        try:
            channel = self.bot.get_channel(CHANNEL_ID)
            if channel is None:
                channel = await self.bot.fetch_channel(CHANNEL_ID)

            cutoff = discord.utils.utcnow() - timedelta(seconds=INTERVAL)

            async for message in channel.history(after=cutoff):
                if any(role.id == ROLE_ID for role in message.role_mentions):
                    print(
                        f"[CHAT REVIVE] Skipped: role was already mentioned "
                        f"in this channel by {message.author}."
                    )
                    return

            question = await self.generate_question()

            await channel.send(
                f"<@&{ROLE_ID}> {question}",
                allowed_mentions=discord.AllowedMentions(
                    roles=True,
                    users=False,
                    everyone=False
                )
            )

            print(
                f"[CHAT REVIVE] Sent successfully. "
                f"Next post in 24 hours: {question}"
            )

        except Exception as error:
            print(f"[CHAT REVIVE ERROR] {type(error).__name__}: {error}")

    @scheduler.before_loop
    async def before_scheduler(self):
        await self.bot.wait_until_ready()


async def setup(bot):
    await bot.add_cog(ChatRevive(bot))
    print("[EXTENSION] Loaded systems.chat_revive")
