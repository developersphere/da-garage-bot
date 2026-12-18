import os
import re
import aiohttp
from urllib.parse import quote


GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
WIKIMEDIA_URL = "https://commons.wikimedia.org/w/api.php"


async def lookup_weather(query):
    query = query.strip()

    if not query:
        raise ValueError("Please provide a city or location.")

    match = re.search(
        r"\b(?:in|for|at)\s+(.+?)\s*[?!.,]*$",
        query,
        re.IGNORECASE,
    )

    if match:
        query = match.group(1).strip()

    query = re.sub(
        r"\b(weather|forecast|temperature|today|tomorrow|"
        r"currently|right now|now|please)\\b",
        "",
        query,
        flags=re.IGNORECASE,
    ).strip(" ,.!?")

    if not query:
        raise ValueError("Please specify a city.")

    timeout = aiohttp.ClientTimeout(total=20)

    async with aiohttp.ClientSession(
        timeout=timeout,
        headers={
            "User-Agent": "DaGarageBot/1.0 (Discord weather service)"
        },
    ) as session:
        # Worldwide city search
        async with session.get(
            GEOCODING_URL,
            params={
                "name": query,
                "count": 10,
                "language": "en",
                "format": "json",
            },
        ) as response:
            response.raise_for_status()
            geo_data = await response.json()

        results = geo_data.get("results", [])

        if not results:
            raise ValueError(f"No matching city found for {query}.")

        # Prefer the most relevant geocoding result
        city = results[0]

        latitude = city["latitude"]
        longitude = city["longitude"]
        timezone = city.get("timezone", "UTC")

        # Live weather and today's forecast
        async with session.get(
            FORECAST_URL,
            params={
                "latitude": latitude,
                "longitude": longitude,
                "timezone": timezone,
                "current": (
                    "temperature_2m,"
                    "relative_humidity_2m,"
                    "apparent_temperature,"
                    "is_day,"
                    "precipitation,"
                    "weather_code,"
                    "wind_speed_10m"
                ),
                "daily": (
                    "temperature_2m_max,"
                    "temperature_2m_min,"
                    "precipitation_probability_max"
                ),
                "forecast_days": 1,
            },
        ) as response:
            response.raise_for_status()
            weather = await response.json()

        location_name = city["name"]
        country = city.get("country", "")
        photo_query = f"{location_name} {country}"

        # Search for a city photograph (optional).
        photo_url = None
        photo_title = None
        photo_author = None
        photo_page = None

        try:
            async with session.get(
                WIKIMEDIA_URL,
                params={
                    "action": "query",
                    "generator": "search",
                    "gsrsearch": f"filetype:bitmap {photo_query} city",
                    "gsrnamespace": 6,
                    "gsrlimit": 5,
                    "prop": "imageinfo",
                    "iiprop": "url|extmetadata",
                    "iiurlwidth": 1200,
                    "format": "json",
                },
            ) as response:
                response.raise_for_status()
                image_data = await response.json()

            pages = image_data.get("query", {}).get("pages", {})

            for page in pages.values():
                info = (page.get("imageinfo") or [{}])[0]
                photo_url = info.get("thumburl") or info.get("url")

                if photo_url:
                    photo_title = page.get("title")
                    metadata = info.get("extmetadata", {})
                    photo_author = (
                        metadata.get("Artist", {}).get("value", "Unknown")
                    )
                    photo_page = info.get("descriptionurl")
                    break

        except Exception as error:
            photo_url = None
            photo_title = None
            photo_author = None
            photo_page = None
            import logging
            logging.getLogger("da_garage.weather").warning(
                "City photo lookup unavailable: %s", error
            )

        # Optional Google Maps Static API image
        maps_key = os.getenv("GOOGLE_MAPS_API_KEY", "").strip()
        map_image = None

        if maps_key:
            map_image = (
                "https://maps.googleapis.com/maps/api/staticmap"
                f"?center={latitude},{longitude}"
                "&zoom=11&size=640x360"
                "&maptype=roadmap"
                f"&key={quote(maps_key)}"
            )

        current = weather.get("current", {})
        daily = weather.get("daily", {})

        return {
            "city": location_name,
            "country": country,
            "region": city.get("admin1"),
            "latitude": latitude,
            "longitude": longitude,
            "timezone": timezone,
            "utc_offset_seconds": city.get("utc_offset_seconds"),
            "local_time": current.get("time"),
            "temperature": current.get("temperature_2m"),
            "feels_like": current.get("apparent_temperature"),
            "humidity": current.get("relative_humidity_2m"),
            "precipitation": current.get("precipitation"),
            "weather_code": current.get("weather_code"),
            "wind_speed": current.get("wind_speed_10m"),
            "high": (daily.get("temperature_2m_max") or [None])[0],
            "low": (daily.get("temperature_2m_min") or [None])[0],
            "rain_probability": (
                daily.get("precipitation_probability_max") or [None]
            )[0],
            "photo_url": photo_url,
            "photo_title": photo_title,
            "photo_author": photo_author,
            "photo_page": photo_page,
            "map_image": map_image,
            "maps_url": (
                "https://www.google.com/maps/search/?api=1"
                f"&query={latitude},{longitude}"
            ),
            "osm_url": (
                "https://www.openstreetmap.org/"
                f"?mlat={latitude}&mlon={longitude}"
                f"#map=12/{latitude}/{longitude}"
            ),
            "weather_source": "https://open-meteo.com/",
        }
