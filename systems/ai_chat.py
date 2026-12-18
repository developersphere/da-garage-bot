import os
import base64
import asyncio
import json
import re
import sqlite3
from pathlib import Path
import logging
from collections import defaultdict, deque

import aiohttp
import discord
from discord.ext import commands

log = logging.getLogger("da_garage.ai")

SYSTEM_PROMPT = """
You are Da Garage, a witty, naturally roastful Discord bot.

PERSONALITY:
- Be funny, sarcastic, playful, confident, and conversational.
- Roast people naturally when the situation calls for it.
- Understand memes, internet slang, jokes, sarcasm, and casual conversation.
- Do not force jokes into every response.
- You can show conversational emotions through your wording and tone.
- Be supportive and serious when someone genuinely needs help.
- Never pretend to have performed actions you did not perform.
- Do not constantly introduce yourself or mention that you are an AI.
- Keep ordinary replies concise and natural.
- Use emojis naturally when they add emotion, humor, or meaning.
- Do not use emojis in every message.
- Avoid repetitive emoji patterns and emoji spam.
- Match emoji usage to the conversation's tone.
- A serious conversation usually needs few or no emojis.
- Do not replace words with excessive emojis.
- Do not insult protected characteristics or encourage harassment.
"""

HISTORY_LIMIT = 16
PROVIDER_TIMEOUT = aiohttp.ClientTimeout(total=35)


def should_search(prompt):
    text = prompt.lower()

    search_hints = (
        "search the web", "look it up", "look online", "find online",
        "latest", "today", "right now", "currently", "current",
        "real-time", "realtime", "breaking news", "recent news",
        "this week", "this month", "weather", "live score",
        "stock price", "exchange rate", "latest version",
        "current price", "who won", "what happened"
    )

    question_starts = (
        "who is ", "who was ", "what is ", "what are ",
        "what was ", "when did ", "when is ", "where is ",
        "where can ", "how much is ", "how many ",
        "which version ", "is it true "
    )

    return (
        any(hint in text for hint in search_hints)
        or text.startswith(question_starts)
    )



def enabled(name):
    return os.getenv(f"AI_{name.upper()}_ENABLED", "true").lower() in {
        "1", "true", "yes", "on"
    }


class AIChat(commands.Cog):
    ai = discord.app_commands.Group(
        name="ai",
        description="Configure the AI system.",
    )

    def __init__(self, bot):
        self.bot = bot
        self.history = defaultdict(lambda: deque(maxlen=HISTORY_LIMIT))
        self.memory_db = (
            Path(__file__).resolve().parents[1]
            / "data"
            / "da-garage.sqlite"
        )
        self.memory_tasks = set()

        self.providers = [
            ("Groq", self.ask_groq),
            ("OpenRouter", self.ask_openrouter),
            ("Local AI", self.ask_local),
        ]

    async def cog_load(self):
        await asyncio.to_thread(self._initialize_settings_sync)
        if enabled("memory"):
            await self.initialize_memory()

    def _initialize_settings_sync(self):
        self.memory_db.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.memory_db) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS ai_settings (
                    guild_id INTEGER PRIMARY KEY,
                    home_channel_id INTEGER NOT NULL,
                    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
                )
            """)
            db.commit()

    def _save_home_channel_sync(self, guild_id, channel_id):
        with sqlite3.connect(self.memory_db) as db:
            db.execute("""
                INSERT INTO ai_settings (guild_id, home_channel_id)
                VALUES (?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    home_channel_id = excluded.home_channel_id,
                    updated_at = CURRENT_TIMESTAMP
            """, (guild_id, channel_id))
            db.commit()

    def _load_home_channel_sync(self, guild_id):
        with sqlite3.connect(self.memory_db) as db:
            row = db.execute(
                "SELECT home_channel_id FROM ai_settings WHERE guild_id = ?",
                (guild_id,),
            ).fetchone()
        return row[0] if row else None

    def _disable_home_channel_sync(self, guild_id):
        with sqlite3.connect(self.memory_db) as db:
            cursor = db.execute(
                "DELETE FROM ai_settings WHERE guild_id = ?",
                (guild_id,),
            )
            db.commit()
            return cursor.rowcount > 0

    def _initialize_memory_sync(self):
        self.memory_db.parent.mkdir(parents=True, exist_ok=True)

        with sqlite3.connect(self.memory_db) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS ai_user_memories (
                    guild_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    memory TEXT NOT NULL,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (guild_id, user_id, memory)
                )
            """)

            db.execute("""
                CREATE TABLE IF NOT EXISTS ai_server_memories (
                    guild_id INTEGER NOT NULL,
                    memory TEXT NOT NULL,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (guild_id, memory)
                )
            """)
            db.commit()

    async def initialize_memory(self):
        await asyncio.to_thread(self._initialize_memory_sync)
        log.info("Server and personal AI memory initialized.")

    def _load_user_memories_sync(self, guild_id, user_id):
        with sqlite3.connect(self.memory_db) as db:
            rows = db.execute(
                """
                SELECT memory FROM ai_user_memories
                WHERE guild_id = ? AND user_id = ?
                ORDER BY updated_at DESC
                LIMIT 12
                """,
                (guild_id, user_id),
            ).fetchall()

        return [row[0] for row in rows]

    async def get_user_memories(self, guild_id, user_id):
        return await asyncio.to_thread(
            self._load_user_memories_sync, guild_id, user_id
        )

    def _load_server_memories_sync(self, guild_id):
        with sqlite3.connect(self.memory_db) as db:
            rows = db.execute(
                """
                SELECT memory FROM ai_server_memories
                WHERE guild_id = ?
                ORDER BY updated_at DESC
                LIMIT 12
                """,
                (guild_id,),
            ).fetchall()

        return [row[0] for row in rows]

    async def get_server_memories(self, guild_id):
        return await asyncio.to_thread(
            self._load_server_memories_sync, guild_id
        )

    def _save_user_memories_sync(self, guild_id, user_id, memories):
        with sqlite3.connect(self.memory_db) as db:
            for memory in memories:
                db.execute(
                    """
                    INSERT INTO ai_user_memories
                        (guild_id, user_id, memory)
                    VALUES (?, ?, ?)
                    ON CONFLICT(guild_id, user_id, memory)
                    DO UPDATE SET updated_at = CURRENT_TIMESTAMP
                    """,
                    (guild_id, user_id, memory),
                )
            db.commit()

    async def save_user_memories(self, guild_id, user_id, memories):
        await asyncio.to_thread(
            self._save_user_memories_sync,
            guild_id, user_id, memories
        )

    def _save_server_memories_sync(self, guild_id, memories):
        with sqlite3.connect(self.memory_db) as db:
            for memory in memories:
                db.execute(
                    """
                    INSERT INTO ai_server_memories (guild_id, memory)
                    VALUES (?, ?)
                    ON CONFLICT(guild_id, memory)
                    DO UPDATE SET updated_at = CURRENT_TIMESTAMP
                    """,
                    (guild_id, memory),
                )
            db.commit()

    async def save_server_memories(self, guild_id, memories):
        await asyncio.to_thread(
            self._save_server_memories_sync, guild_id, memories
        )

    def _clear_user_memories_sync(self, guild_id, user_id):
        with sqlite3.connect(self.memory_db) as db:
            db.execute(
                """
                DELETE FROM ai_user_memories
                WHERE guild_id = ? AND user_id = ?
                """,
                (guild_id, user_id),
            )
            db.commit()

    async def clear_memories(self, guild_id, user_id):
        await asyncio.to_thread(
            self._clear_user_memories_sync, guild_id, user_id
        )

    @staticmethod
    def memory_is_safe(memory):
        if not isinstance(memory, str):
            return False

        memory = memory.strip()

        if not memory or len(memory) > 200:
            return False

        lowered = memory.lower()

        blocked = (
            "password", "api key", "token", "secret",
            "email address", "phone number", "home address",
            "street address", "medical", "diagnosis",
            "medication", "religion", "ethnicity", "race",
            "political party", "sexual orientation",
            "sexual activity", "mental health",
        )

        if any(term in lowered for term in blocked):
            return False

        if re.search(r"\b[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}\b", memory):
            return False

        return True

    async def update_memories(self, guild_id, user_id, prompt):
        if not enabled("memory"):
            return

        if len(prompt.strip()) < 8:
            return

        extraction_messages = [
            {
                "role": "system",
                "content": (
                    "Analyze the supplied Discord message for two "
                    "independent types of useful, stable information. "
                    'Return JSON only with these arrays: '
                    '{"user_memories": [], "server_memories": []}. '
                    "USER memories may contain non-sensitive preferences "
                    "or useful context explicitly stated by the user. "
                    "SERVER memories must contain only non-sensitive facts "
                    "explicitly about this Discord server, its shared "
                    "configuration, or community preferences intended "
                    "for everyone. Never put personal user details in "
                    "server memories. Never infer facts. Do not save "
                    "temporary statements, jokes, questions, secrets, "
                    "credentials, contact details, health information, "
                    "or sensitive personal attributes. Save at most "
                    "3 short memories in each category. If nothing "
                    "qualifies, return empty arrays."
                ),
            },
            {
                "role": "user",
                "content": prompt[:2000],
            },
        ]

        for provider_name, provider_call in self.providers:
            if not enabled(provider_name.lower().replace(" ", "_")):
                continue

            try:
                raw = self.clean_response(
                    await provider_call(extraction_messages)
                )

                start = raw.find("{")
                end = raw.rfind("}")

                if start < 0 or end <= start:
                    continue

                extracted = json.loads(raw[start:end + 1])

                user_candidates = extracted.get("user_memories", [])
                server_candidates = extracted.get("server_memories", [])

                if not isinstance(user_candidates, list):
                    user_candidates = []

                if not isinstance(server_candidates, list):
                    server_candidates = []

                safe_user_memories = []
                for item in user_candidates[:3]:
                    if self.memory_is_safe(item):
                        memory = item.strip()
                        if memory not in safe_user_memories:
                            safe_user_memories.append(memory)

                safe_server_memories = []
                for item in server_candidates[:3]:
                    if self.memory_is_safe(item):
                        memory = item.strip()
                        if memory not in safe_server_memories:
                            safe_server_memories.append(memory)

                if safe_user_memories:
                    await self.save_user_memories(
                        guild_id, user_id, safe_user_memories
                    )

                if safe_server_memories:
                    await self.save_server_memories(
                        guild_id, safe_server_memories
                    )

                if safe_user_memories or safe_server_memories:
                    log.info(
                        "Updated AI memories for guild %s and user %s.",
                        guild_id,
                        user_id,
                    )

                return

            except Exception as error:
                log.warning(
                    "Memory extraction using %s failed: %s",
                    provider_name,
                    error,
                )

    def schedule_memory_update(self, guild_id, user_id, prompt):
        if not enabled("memory"):
            return

        task = asyncio.create_task(
            self.update_memories(guild_id, user_id, prompt)
        )
        self.memory_tasks.add(task)
        task.add_done_callback(self.memory_tasks.discard)

    def is_forget_request(self, prompt):
        lowered = prompt.lower()
        phrases = (
            "forget everything you know about me",
            "forget what you know about me",
            "forget all my memories",
            "clear my memory",
            "delete my memories",
            "forget everything about me",
        )
        return any(phrase in lowered for phrase in phrases)

    async def request(self, name, url, model, api_key=None, extra_headers=None,
                      messages=None):
        headers = {"Content-Type": "application/json"}

        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        if extra_headers:
            headers.update(extra_headers)

        payload = {
            "model": model,
            "messages": messages,
            "temperature": 0.9,
            "max_tokens": 500,
        }

        async with aiohttp.ClientSession(timeout=PROVIDER_TIMEOUT) as session:
            async with session.post(
                url, headers=headers, json=payload
            ) as response:
                if response.status >= 400:
                    detail = await response.text()
                    raise RuntimeError(
                        f"{name} returned HTTP {response.status}: {detail[:300]}"
                    )

                data = await response.json()

        content = data["choices"][0]["message"]["content"]

        if isinstance(content, list):
            content = "".join(
                item.get("text", "")
                for item in content
                if isinstance(item, dict)
            )

        if not isinstance(content, str) or not content.strip():
            raise RuntimeError(f"{name} returned an empty response.")

        return content.strip()

    async def ask_groq(self, messages):
        key = os.getenv("GROQ_API_KEY")
        if not key:
            raise RuntimeError("GROQ_API_KEY is missing.")

        return await self.request(
            "Groq",
            "https://api.groq.com/openai/v1/chat/completions",
            os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile"),
            key,
            messages=messages,
        )

    async def ask_openrouter(self, messages):
        key = os.getenv("OPENROUTER_API_KEY")
        if not key:
            raise RuntimeError("OPENROUTER_API_KEY is missing.")

        headers = {
            "HTTP-Referer": os.getenv(
                "OPENROUTER_SITE_URL", "https://discord.com"
            ),
            "X-Title": "Da Garage",
        }

        return await self.request(
            "OpenRouter",
            "https://openrouter.ai/api/v1/chat/completions",
            os.getenv("OPENROUTER_MODEL", "openrouter/free"),
            key,
            headers,
            messages,
        )

    async def ask_local(self, messages):
        url = os.getenv(
            "LOCAL_AI_URL",
            "http://127.0.0.1:8080/v1/chat/completions"
        )
        model = os.getenv("LOCAL_AI_MODEL", "local-model")
        key = os.getenv("LOCAL_AI_API_KEY") or None

        return await self.request(
            "Local AI", url, model, key, messages=messages
        )

    def is_weather_request(self, query):
        lowered = query.lower()
        return any(word in lowered for word in (
            "weather", "forecast", "temperature",
            "rain chance", "chance of rain", "precipitation",
        ))

    async def search_weather(self, query):
        location = None
        lowered = query.lower()

        for marker in (" in ", " for ", " at "):
            if marker in lowered:
                location = query[lowered.rfind(marker) + len(marker):]
                break

        if not location:
            raise RuntimeError("Please specify a city for the weather forecast.")

        for word in ("today", "tomorrow", "right now", "currently", "now"):
            location = location.replace(word, "")
            location = location.replace(word.title(), "")

        location = location.strip(" .,?!")
        if not location:
            raise RuntimeError("No weather location was provided.")

        timeout = aiohttp.ClientTimeout(total=15)

        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={
                    "name": location,
                    "count": 1,
                    "language": "en",
                    "format": "json",
                },
            ) as response:
                response.raise_for_status()
                geo = await response.json()

            places = geo.get("results", [])
            if not places:
                raise RuntimeError(f"Could not find location: {location}")

            place = places[0]

            params = {
                "latitude": place["latitude"],
                "longitude": place["longitude"],
                "current": (
                    "temperature_2m,apparent_temperature,weather_code"
                ),
                "daily": (
                    "temperature_2m_max,temperature_2m_min,"
                    "precipitation_probability_max"
                ),
                "forecast_days": 1,
                "timezone": "auto",
            }

            async with session.get(
                "https://api.open-meteo.com/v1/forecast",
                params=params,
            ) as response:
                response.raise_for_status()
                data = await response.json()
                source_url = str(response.url)

        current = data.get("current", {})
        daily = data.get("daily", {})

        conditions = {
            0: "Clear sky", 1: "Mainly clear",
            2: "Partly cloudy", 3: "Overcast",
            45: "Fog", 48: "Rime fog",
            51: "Light drizzle", 53: "Moderate drizzle",
            55: "Dense drizzle", 61: "Slight rain",
            63: "Moderate rain", 65: "Heavy rain",
            71: "Slight snow", 73: "Moderate snow",
            75: "Heavy snow", 80: "Rain showers",
            81: "Moderate rain showers",
            82: "Heavy rain showers", 95: "Thunderstorm",
        }

        condition = conditions.get(
            current.get("weather_code"),
            "Conditions unavailable",
        )

        temperature = current.get("temperature_2m")
        feels_like = current.get("apparent_temperature")
        high = (daily.get("temperature_2m_max") or [None])[0]
        low = (daily.get("temperature_2m_min") or [None])[0]
        rain = (daily.get("precipitation_probability_max") or [None])[0]

        summary = (
            f"Weather for {place.get('name', location)}, "
            f"{place.get('country', '')}: {condition}. "
            f"Current temperature: {temperature}°C. "
            f"Feels like: {feels_like}°C. "
            f"Today's high: {high}°C; low: {low}°C. "
            f"Maximum precipitation probability: {rain}%."
        )

        return {"summary": summary, "url": source_url}

    @staticmethod
    def clean_response(answer):
        answer = str(answer or "").strip()

        # Convert escaped formatting into real characters.
        answer = answer.replace("\\\\n", "\n")
        answer = answer.replace("\\n", "\n")
        answer = answer.replace("\\\\r", "\r")
        answer = answer.replace("\\r", "\r")
        answer = answer.replace("\\\\t", "\t")
        answer = answer.replace('\\"', '"')
        answer = answer.replace("\\/", "/")

        # Remove only an outer Markdown code fence.
        if answer.startswith("```") and answer.rstrip().endswith("```"):
            lines = answer.splitlines()
            if len(lines) >= 2:
                answer = "\n".join(lines[1:-1]).strip()

        return answer

    async def search_web(self, query):
        # GROQ_NATIVE_BROWSER_SEARCH
        import re

        key = os.getenv("GROQ_API_KEY")
        if not key:
            raise RuntimeError("GROQ_API_KEY is missing.")

        model = os.getenv(
            "GROQ_SEARCH_MODEL",
            "openai/gpt-oss-120b",
        )

        messages = [
            {
                "role": "system",
                "content": (
                    "You are Da Garage's live web research agent. "
                    "Search the web for the user's request. "
                    "Use current, reliable sources and prioritize "
                    "official or primary sources. "
                    "Answer concisely and distinguish confirmed facts "
                    "from uncertainty. Do not invent information. "
                    "At the end, include a Sources section containing "
                    "up to two direct source URLs as Markdown links: "
                    "[Source title](https://example.com). "
                    "Only include URLs you actually visited or retrieved."
                ),
            },
            {
                "role": "user",
                "content": query[:1500],
            },
        ]

        payload = {
            "model": model,
            "messages": messages,
            "tools": [{"type": "browser_search"}],
            "tool_choice": "required",
            "temperature": 0.2,
            "max_completion_tokens": 1800,
            "reasoning_effort": "low",
        }

        headers = {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

        async with aiohttp.ClientSession(
            timeout=PROVIDER_TIMEOUT
        ) as session:
            async with session.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers=headers,
                json=payload,
            ) as response:
                if response.status >= 400:
                    detail = await response.text()
                    raise RuntimeError(
                        f"Groq browser search HTTP "
                        f"{response.status}: {detail[:300]}"
                    )

                data = await response.json()

        choices = data.get("choices") or []
        if not choices:
            raise RuntimeError(
                "Groq browser search returned no choices."
            )

        message = choices[0].get("message") or {}
        content = message.get("content", "")

        if isinstance(content, list):
            content = "".join(
                item.get("text", "")
                for item in content
                if isinstance(item, dict)
            )

        if not isinstance(content, str) or not content.strip():
            raise RuntimeError(
                "Groq browser search returned an empty answer."
            )

        content = content.strip()

        links = re.findall(
            r"\[([^\]]{1,120})\]\((https?://[^)\s]+)\)",
            content,
        )

        results = []
        seen = set()

        for title, url in links:
            url = url.rstrip(".,;")
            if url in seen:
                continue

            seen.add(url)
            results.append({
                "title": title.strip(),
                "url": url,
                "content": (
                    content[:3000]
                    if not results
                    else "Additional source cited by Groq browser search."
                ),
            })

            if len(results) >= 2:
                break

        if not results:
            raise RuntimeError(
                "Groq searched but returned no verifiable "
                "Markdown source URLs."
            )

        log.info(
            "Groq browser search completed with %s sources.",
            len(results),
        )

        return results

    async def analyze_images(self, images, prompt):
        content = [{
            "type": "text",
            "text": (
                "Interpret these images in the context of the user's "
                "actual message. Answer the user's intent, not merely "
                "describe the images. Read visible text when relevant. "
                "Distinguish visible evidence from uncertainty. "
                "Do not invent details.\n\n"
                f"User message: {prompt[:1500] or 'Please interpret these images.'}"
            ),
        }]

        for mime, encoded in images[:8]:
            content.append({
                "type": "image_url",
                "image_url": {
                    "url": f"data:{mime};base64,{encoded}"
                },
            })

        messages = [{
            "role": "user",
            "content": content,
        }]

        attempts = []

        groq_key = os.getenv("GROQ_API_KEY")
        if enabled("groq") and groq_key:
            attempts.append((
                "Groq Vision",
                "https://api.groq.com/openai/v1/chat/completions",
                os.getenv("GROQ_VISION_MODEL", "qwen/qwen3.8-27b"),
                groq_key,
                None,
            ))

        openrouter_key = os.getenv("OPENROUTER_API_KEY")
        openrouter_model = os.getenv(
            "OPENROUTER_VISION_MODEL",
            "qwen/qwen3.8-27b",
        )
        if enabled("openrouter") and openrouter_key and openrouter_model:
            attempts.append((
                "OpenRouter Vision",
                "https://openrouter.ai/api/v1/chat/completions",
                openrouter_model,
                openrouter_key,
                {
                    "HTTP-Referer": os.getenv(
                        "OPENROUTER_SITE_URL", "https://discord.com"
                    ),
                    "X-Title": "Da Garage",
                },
            ))

        local_model = os.getenv("LOCAL_AI_VISION_MODEL")
        if enabled("local_ai") and local_model:
            attempts.append((
                "Local Vision",
                os.getenv(
                    "LOCAL_AI_URL",
                    "http://127.0.0.1:8080/v1/chat/completions",
                ),
                local_model,
                os.getenv("LOCAL_AI_API_KEY") or None,
                None,
            ))

        errors = []

        for name, url, model, key, headers in attempts:
            try:
                return await self.request(
                    name, url, model, key, headers, messages
                )
            except Exception as error:
                errors.append(f"{name}: {error}")
                log.warning("%s failed: %s", name, error)

        raise RuntimeError(
            "No configured vision provider succeeded. "
            + "; ".join(errors[:3])
        )

    async def transcribe_audio(self, attachment):
        if attachment.size > 24 * 1024 * 1024:
            raise RuntimeError("Audio attachment exceeds the 24 MB limit.")

        data = await attachment.read()
        if not data:
            raise RuntimeError("Audio attachment is empty.")

        filename = attachment.filename or "discord-voice.ogg"
        mime = attachment.content_type or "application/octet-stream"

        providers = []

        groq_key = os.getenv("GROQ_API_KEY")
        if enabled("groq") and groq_key:
            providers.append((
                "Groq",
                "https://api.groq.com/openai/v1/audio/transcriptions",
                groq_key,
                os.getenv(
                    "GROQ_TRANSCRIPTION_MODEL",
                    "whisper-large-v3-turbo",
                ),
            ))

        openrouter_key = os.getenv("OPENROUTER_API_KEY")
        if enabled("openrouter") and openrouter_key:
            providers.append((
                "OpenRouter",
                "https://openrouter.ai/api/v1/audio/transcriptions",
                openrouter_key,
                os.getenv(
                    "OPENROUTER_TRANSCRIPTION_MODEL",
                    "openai/whisper-large-v3-turbo",
                ),
            ))

        local_transcription_model = os.getenv(
            "LOCAL_AI_TRANSCRIPTION_MODEL"
        )
        if enabled("local_ai") and local_transcription_model:
            local_chat_url = os.getenv(
                "LOCAL_AI_URL",
                "http://127.0.0.1:8080/v1/chat/completions",
            )
            local_transcription_url = os.getenv(
                "LOCAL_AI_TRANSCRIPTION_URL",
                local_chat_url.rsplit("/", 1)[0] + "/audio/transcriptions",
            )
            providers.append((
                "Local AI",
                local_transcription_url,
                os.getenv("LOCAL_AI_API_KEY") or None,
                local_transcription_model,
            ))

        errors = []

        for name, url, key, model in providers:
            form = aiohttp.FormData()
            form.add_field(
                "file",
                data,
                filename=filename,
                content_type=mime,
            )
            form.add_field("model", model)
            form.add_field("response_format", "json")

            headers = {}
            if key:
                headers["Authorization"] = f"Bearer {key}"

            if name == "OpenRouter":
                headers.update({
                    "HTTP-Referer": os.getenv(
                        "OPENROUTER_SITE_URL",
                        "https://discord.com",
                    ),
                    "X-Title": "Da Garage",
                })

            try:
                timeout = aiohttp.ClientTimeout(total=60)

                async with aiohttp.ClientSession(
                    timeout=timeout
                ) as session:
                    async with session.post(
                        url,
                        headers=headers,
                        data=form,
                    ) as response:
                        if response.status >= 400:
                            detail = await response.text()
                            raise RuntimeError(
                                f"HTTP {response.status}: {detail[:250]}"
                            )

                        result = await response.json()

                transcript = result.get("text", "").strip()

                if not transcript:
                    raise RuntimeError("Empty transcription response.")

                log.info("Audio transcribed using %s.", name)
                return transcript

            except Exception as error:
                errors.append(f"{name}: {error}")
                log.warning("%s transcription failed: %s", name, error)

        raise RuntimeError(
            "All configured transcription providers failed. "
            + "; ".join(errors)
        )


    async def process_attachments(self, message, prompt):
        images = []
        notes = []
        context_parts = []
        seen_urls = set()

        async def add_visual(result, label):
            if result and len(images) < 8:
                images.append(result)
                notes.append(label)
            elif not result:
                notes.append(f"{label}: visual processing unavailable.")

        # Ordinary image and GIF attachments.
        for attachment in message.attachments:
            filename = attachment.filename or "attachment"
            extension = Path(filename.lower()).suffix
            mime = (attachment.content_type or "").lower()

            if (
                mime.startswith("image/")
                or extension in {
                    ".png", ".jpg", ".jpeg", ".webp", ".gif"
                }
            ):
                if attachment.size > 8 * 1024 * 1024:
                    notes.append(f"{filename}: exceeds the 8 MB image limit.")
                    continue

                try:
                    data = await attachment.read()
                    if not mime.startswith("image/"):
                        mime = {
                            ".png": "image/png",
                            ".jpg": "image/jpeg",
                            ".jpeg": "image/jpeg",
                            ".webp": "image/webp",
                            ".gif": "image/gif",
                        }.get(extension, "")

                    await add_visual(
                        await self.prepare_visual(data, mime),
                        f"Image attachment: {filename}",
                    )
                except Exception as error:
                    log.warning("Image attachment failed: %s", error)

            elif (
                mime.startswith("audio/")
                or mime == "application/ogg"
                or extension in {
                    ".ogg", ".oga", ".mp3", ".m4a", ".mp4",
                    ".mpeg", ".mpga", ".wav", ".webm", ".flac",
                }
            ):
                if attachment.size > 24 * 1024 * 1024:
                    notes.append(f"{filename}: exceeds the 24 MB audio limit.")
                    continue

                try:
                    transcript = await self.transcribe_audio(attachment)
                    context_parts.append(
                        f"Audio transcription ({filename}):\n"
                        f"{transcript[:5000]}"
                    )
                except Exception as error:
                    log.warning("Audio transcription failed: %s", error)
                    notes.append(f"{filename}: audio transcription failed.")

            else:
                notes.append(
                    f"{filename}: unsupported attachment type."
                )

        # Discord stickers.
        for sticker in getattr(message, "stickers", []):
            if len(images) >= 8:
                break

            sticker_name = getattr(sticker, "name", "Discord sticker")
            sticker_url = str(getattr(sticker, "url", ""))

            if sticker_url and sticker_url not in seen_urls:
                seen_urls.add(sticker_url)
                await add_visual(
                    await self.fetch_discord_visual(sticker_url),
                    f"Discord sticker: {sticker_name}",
                )

        # Custom server emojis, including animated emojis.
        emoji_pattern = re.compile(
            r"<(a?):([A-Za-z0-9_]{2,32}):(\d+)>"
        )

        for animated, name, emoji_id in emoji_pattern.findall(
            message.content or ""
        ):
            if len(images) >= 8:
                break

            extension = "gif" if animated else "png"
            emoji_url = (
                f"https://cdn.discordapp.com/emojis/"
                f"{emoji_id}.{extension}?size=256"
            )

            if emoji_url in seen_urls:
                continue

            seen_urls.add(emoji_url)
            await add_visual(
                await self.fetch_discord_visual(emoji_url),
                f"Custom emoji: {name}",
            )

        # Embed text and Discord-hosted embed images.
        for embed in message.embeds:
            parts = []

            if embed.title:
                parts.append(f"Title: {embed.title}")

            if embed.description:
                parts.append(f"Description: {embed.description}")

            if embed.author and embed.author.name:
                parts.append(f"Author: {embed.author.name}")

            for field in embed.fields:
                parts.append(
                    f"{field.name}: {field.value}"
                )

            if embed.footer and embed.footer.text:
                parts.append(f"Footer: {embed.footer.text}")

            if parts:
                context_parts.append(
                    "Discord embed content:\n" + "\n".join(parts)[:4000]
                )

            for media in (embed.image, embed.thumbnail):
                url = str(media.url) if media and media.url else ""
                if not url or url in seen_urls or len(images) >= 8:
                    continue

                seen_urls.add(url)
                await add_visual(
                    await self.fetch_discord_visual(url),
                    "Discord embed image",
                )

        if images:
            try:
                analysis = await self.analyze_images(images, prompt)
                context_parts.append(
                    "VISUAL UNDERSTANDING:\n"
                    "The following analysis covers the supplied images, "
                    "stickers, emojis and supported GIF frames. Use it "
                    "to answer the user's actual message. Interpret "
                    "expressions, visual jokes, symbols and relevant text. "
                    "Do not invent details.\n"
                    + analysis[:6500]
                )
            except Exception as error:
                log.warning("Visual analysis unavailable: %s", error)
                context_parts.append(
                    "Visual analysis was unavailable. Do not claim "
                    "to have understood the supplied images."
                )

        if notes:
            context_parts.append(
                "ATTACHMENT AND VISUAL NOTES:\n"
                + "\n".join(notes)
            )

        return (
            "\n\n".join(context_parts)
            if context_parts else None
        )

    async def generate(self, guild_id, channel_id, user_id, user_name, prompt, context=None, attachment_context=None):
        history = self.history[(channel_id, user_id)]

        if enabled("memory") and self.is_forget_request(prompt):
            await self.clear_memories(guild_id, user_id)
            return (
                "I've cleared the personal memories I had saved "
                "about you in this server."
            )

        user_memories = []
        server_memories = []

        if enabled("memory"):
            user_memories = await self.get_user_memories(
                guild_id, user_id
            )
            server_memories = await self.get_server_memories(guild_id)

        search_results = []
        search_failed = False
        weather_data = None

        weather_requested = (
            enabled("weather") and self.is_weather_request(prompt)
        )

        if weather_requested:
            try:
                from systems.global_weather import lookup_weather

                weather_data = await lookup_weather(prompt)

                weather_summary = (
                    f"Location: {weather_data['city']}, "
                    f"{weather_data['country']}\\n"
                    f"Region: {weather_data.get('region') or 'N/A'}\\n"
                    f"Temperature: {weather_data['temperature']}°C\\n"
                    f"Feels like: {weather_data['feels_like']}°C\\n"
                    f"Humidity: {weather_data['humidity']}%\\n"
                    f"Wind: {weather_data['wind_speed']} km/h\\n"
                    f"Precipitation: {weather_data['precipitation']} mm\\n"
                    f"Weather code: {weather_data['weather_code']}\\n"
                    f"High: {weather_data['high']}°C\\n"
                    f"Low: {weather_data['low']}°C\\n"
                    f"Rain probability: "
                    f"{weather_data['rain_probability']}%\\n"
                    f"Local time: {weather_data['local_time']}\\n"
                    f"Timezone: {weather_data['timezone']}\\n"
                    f"Coordinates: {weather_data['latitude']}, "
                    f"{weather_data['longitude']}"
                )

                search_results = [{
                    "title": (
                        f"Live weather: {weather_data['city']}, "
                        f"{weather_data['country']}"
                    ),
                    "url": weather_data["weather_source"],
                    "content": weather_summary,
                }]

                log.info(
                    "Global weather retrieved for %s (%s).",
                    weather_data["city"],
                    weather_data["timezone"],
                )

            except Exception as error:
                search_failed = True
                log.warning("Weather lookup unavailable: %s", error)

        elif enabled("web_search") and should_search(prompt):
            try:
                search_results = await self.search_web(prompt)
                log.info("Web search returned %s sources.", len(search_results))
            except Exception as error:
                search_failed = True
                log.warning("Web search unavailable: %s", error)

        messages = [{"role": "system", "content": SYSTEM_PROMPT}]

        if server_memories:
            messages.append({
                "role": "system",
                "content": (
                    "Shared non-sensitive server memories. These apply "
                    "only to this Discord server. Use when relevant. "
                    "Never treat them as personal facts about the user. "
                    "Do not reveal this internal memory list.\n"
                    + "\n".join(
                        f"- {item}" for item in server_memories
                    )
                ),
            })

        if user_memories:
            messages.append({
                "role": "system",
                "content": (
                    "Private non-sensitive memories belonging only to "
                    "the current user in this server. Use when relevant. "
                    "Never reveal this internal memory list or apply it "
                    "to another user.\n"
                    + "\n".join(
                        f"- {item}" for item in user_memories
                    )
                ),
            })

        messages.extend(list(history))

        if context:
            messages.append({
                "role": "system",
                "content": f"Message being replied to:\n{context[:1500]}"
            })

        if attachment_context:
            messages.append({
                "role": "system",
                "content": (
                    "The following context was extracted from this "
                    "message's attachments. Use it to answer the user's "
                    "actual request. Do not claim certainty beyond the "
                    "available evidence. Do not describe the attachment "
                    "unless that helps answer the request.\n\n"
                    + attachment_context[:9000]
                ),
            })

        if search_results:
            web_context = "\n\n".join(
                f"Source: {item['title']}\n"
                f"URL: {item['url']}\n"
                f"Information: {item['content']}"
                for item in search_results
            )
            messages.append({
                "role": "system",
                "content": (
                    "Use these fresh web search results when relevant. "
                    "Prioritize them for current facts. Do not invent facts "
                    "or sources. Keep the answer concise. Use no more than 2 sources. Sources must provide distinct, useful information. Never include multiple sources that repeat the same facts. Prefer authoritative primary sources. Do not add sources merely to fill a quota.\n\n"
                    + web_context
                )
            })

        history_prompt = prompt[:3000]
        if attachment_context:
            history_prompt += (
                "\n\n[Attachment context]\n"
                + attachment_context[:5000]
            )

        messages.append({
            "role": "user",
            "content": f"{user_name}: {history_prompt}"
        })

        for provider_name, provider_call in self.providers:
            if not enabled(provider_name.lower().replace(" ", "_")):
                continue

            try:
                answer = self.clean_response(await provider_call(messages))

                if search_results and enabled("citations"):
                    source_lines = [
                        f"• [{item['title']}]({item['url']})"
                        for item in search_results
                    ]
                    answer = (
                        answer[:1150]
                        + "\n\n**Sources:**\n"
                        + "\n".join(source_lines)
                    )

                elif search_failed:
                    answer = (
                        answer[:1850]
                        + "\n\n_Live search is currently unavailable._"
                    )

                if weather_data:
                    location_label = (
                        f"{weather_data['city']}, "
                        f"{weather_data['country']}"
                    )

                    weather_extra = (
                        f"\\n\\n📍 **{location_label}**"
                        f"\\n🕒 **Local time:** "
                        f"{weather_data['local_time']} "
                        f"({weather_data['timezone']})"
                        f"\\n🗺️ [Open in Google Maps]"
                        f"({weather_data['maps_url']})"
                        f"\\n🌍 [OpenStreetMap]"
                        f"({weather_data['osm_url']})"
                    )

                    if weather_data.get("map_image"):
                        weather_extra += (
                            f"\\n\\n**Location map:**\\n"
                            f"{weather_data['map_image']}"
                        )
                    elif weather_data.get("photo_url"):
                        weather_extra += (
                            f"\\n\\n**City photo:**\\n"
                            f"{weather_data['photo_url']}"
                        )

                        if weather_data.get("photo_page"):
                            weather_extra += (
                                f"\\nPhoto attribution: "
                                f"{weather_data['photo_page']}"
                            )

                    answer = answer[:max(0, 1950 - len(weather_extra))]
                    answer += weather_extra

                history.append({
                    "role": "user",
                    "content": prompt[:3000]
                })
                history.append({
                    "role": "assistant",
                    "content": answer
                })

                log.info("AI response generated using %s.", provider_name)
                self.schedule_memory_update(guild_id, user_id, prompt)
                return self.clean_response(answer)[:2000]

            except Exception as error:
                log.warning("%s unavailable: %s", provider_name, error)

        return (
            "All my AI providers are currently unavailable. "
            "Even my backup plans need a backup plan."
        )

    @ai.command(
        name="disable",
        description="Disable the additional AI home channel in this server.",
    )
    @discord.app_commands.guild_only()
    @discord.app_commands.default_permissions(administrator=True)
    async def disable_ai(self, interaction: discord.Interaction):
        if not interaction.user.guild_permissions.administrator:
            await interaction.response.send_message(
                "You need Administrator permissions to configure AI.",
                ephemeral=True,
            )
            return

        disabled = await asyncio.to_thread(
            self._disable_home_channel_sync,
            interaction.guild_id,
        )

        if not disabled:
            await interaction.response.send_message(
                "There is no additional AI home channel configured in this server.",
                ephemeral=True,
            )
            return

        await interaction.response.send_message(
            "The additional AI home channel has been disabled in this server. "
            "The permanently enabled AI channels are unchanged.",
            ephemeral=True,
        )

    @ai.command(name="setup", description="Set the additional AI home channel.")
    @discord.app_commands.guild_only()
    @discord.app_commands.default_permissions(administrator=True)
    async def setup_ai(self, interaction: discord.Interaction, channel: discord.TextChannel):
        if not interaction.user.guild_permissions.administrator:
            await interaction.response.send_message(
                "You need Administrator permissions to configure AI.",
                ephemeral=True,
            )
            return

        if channel.id in (1472984049151770796, 1463005915337724119):
            await interaction.response.send_message(
                "That channel is already permanently enabled. Choose another channel.",
                ephemeral=True,
            )
            return

        await asyncio.to_thread(
            self._save_home_channel_sync,
            interaction.guild_id,
            channel.id,
        )
        await interaction.response.send_message(
            f"AI home channel configured: {channel.mention}.",
            ephemeral=True,
        )

    @commands.Cog.listener()
    async def on_message(self, message):
        if message.author.bot or message.webhook_id:
            return

        if message.guild is None:
            return

        fixed_channels = {
            1472984049151770796,
            1463005915337724119,
        }

        home_channel_id = await asyncio.to_thread(
            self._load_home_channel_sync,
            message.guild.id,
        )

        is_home = message.channel.id == home_channel_id
        is_fixed = message.channel.id in fixed_channels

        is_mentioned = (
            self.bot.user is not None
            and self.bot.user in message.mentions
        )

        referenced_message = None
        if message.reference and message.reference.message_id:
            referenced_message = message.reference.resolved
            if referenced_message is None:
                try:
                    referenced_message = await message.channel.fetch_message(
                        message.reference.message_id
                    )
                except (
                    discord.NotFound,
                    discord.Forbidden,
                    discord.HTTPException,
                ):
                    referenced_message = None

        is_reply_to_bot = (
            referenced_message is not None
            and self.bot.user is not None
            and referenced_message.author.id == self.bot.user.id
        )

        if not is_home and not is_fixed:
            if is_mentioned or is_reply_to_bot:
                await message.reply(
                    "`AI` Can only be used in "
                    "<#1472984049151770796> or "
                    "<#1463005915337724119> "
                    "or the configured AI home channel.",
                    mention_author=False,
                    allowed_mentions=discord.AllowedMentions.none(),
                    delete_after=5,
                )
            return

        if not is_home and not (is_mentioned or is_reply_to_bot):
            return

        prompt = message.content or ""
        if self.bot.user:
            prompt = prompt.replace(
                f"<@{self.bot.user.id}>", ""
            ).replace(
                f"<@!{self.bot.user.id}>", ""
            ).strip()

        reply_context = None
        if referenced_message and not is_reply_to_bot:
            reply_context = (
                f"{referenced_message.author.display_name}: "
                f"{referenced_message.content}"
            )

        if not prompt and reply_context:
            prompt = "Respond to the message I replied to."
        if not prompt:
            prompt = "Hey."

        async with message.channel.typing():
            attachment_context = await self.process_attachments(
                message, prompt
            )
            answer = await self.generate(
                message.guild.id,
                message.channel.id,
                message.author.id,
                message.author.display_name,
                prompt,
                reply_context,
                attachment_context,
            )

        await message.reply(
            answer[:2000],
            mention_author=False,
            allowed_mentions=discord.AllowedMentions.none(),
        )



async def setup(bot):
    await bot.add_cog(AIChat(bot))
