import os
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


def enabled(name):
    return os.getenv(f"AI_{name.upper()}_ENABLED", "true").lower() in {
        "1", "true", "yes", "on"
    }


class AIChat(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.history = defaultdict(lambda: deque(maxlen=HISTORY_LIMIT))

        self.providers = [
            ("Groq", self.ask_groq),
            ("OpenRouter", self.ask_openrouter),
            ("Local AI", self.ask_local),
        ]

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

    async def generate(self, channel_id, user_name, prompt, context=None):
        history = self.history[channel_id]

        messages = [{"role": "system", "content": SYSTEM_PROMPT}]
        messages.extend(list(history))

        if context:
            messages.append({
                "role": "system",
                "content": f"Message being replied to:\n{context[:1500]}"
            })

        messages.append({
            "role": "user",
            "content": f"{user_name}: {prompt[:3000]}"
        })

        for provider_name, provider_call in self.providers:
            if not enabled(provider_name.lower().replace(" ", "_")):
                continue

            try:
                answer = await provider_call(messages)
                history.append({
                    "role": "user",
                    "content": prompt[:3000]
                })
                history.append({
                    "role": "assistant",
                    "content": answer
                })

                log.info("AI response generated using %s.", provider_name)
                return answer

            except Exception as error:
                log.warning("%s unavailable: %s", provider_name, error)

        return (
            "All my AI providers are currently unavailable. "
            "Even my backup plans need a backup plan."
        )

    @commands.Cog.listener()
    async def on_message(self, message):
        if message.author.bot or message.webhook_id:
            return

        is_dm = isinstance(message.channel, discord.DMChannel)
        is_mentioned = self.bot.user in message.mentions

        referenced_message = None
        if message.reference and message.reference.message_id:
            referenced_message = message.reference.resolved

            if referenced_message is None:
                try:
                    referenced_message = await message.channel.fetch_message(
                        message.reference.message_id
                    )
                except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                    referenced_message = None

        is_reply_to_bot = (
            referenced_message is not None
            and referenced_message.author.id == self.bot.user.id
        )

        if not (is_dm or is_mentioned or is_reply_to_bot):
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
            answer = await self.generate(
                message.channel.id,
                message.author.display_name,
                prompt,
                reply_context,
            )

        await message.reply(
            answer[:2000],
            mention_author=False,
            allowed_mentions=discord.AllowedMentions.none(),
        )


async def setup(bot):
    await bot.add_cog(AIChat(bot))
