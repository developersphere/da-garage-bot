import argparse
import json
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATABASE = ROOT / "data" / "updates.json"


def main():
    parser = argparse.ArgumentParser(
        description="Add an announcement to Da Garage."
    )
    parser.add_argument("title", help="Announcement title")
    parser.add_argument("description", help="Announcement description")
    parser.add_argument(
        "--date",
        dest="update_date",
        help="Optional date (YYYY-MM-DD)"
    )
    args = parser.parse_args()

    if args.update_date:
        try:
            parsed_date = datetime.strptime(args.update_date, "%Y-%m-%d")
            display_date = parsed_date.strftime("%d %B %Y")
        except ValueError:
            parser.error("Date must use YYYY-MM-DD.")
    else:
        display_date = date.today().strftime("%d %B %Y")

    DATABASE.parent.mkdir(parents=True, exist_ok=True)

    if DATABASE.exists():
        try:
            updates = json.loads(DATABASE.read_text(encoding="utf-8"))
            if not isinstance(updates, list):
                raise ValueError("Expected a JSON list.")
        except (json.JSONDecodeError, ValueError) as error:
            raise SystemExit(f"[ERROR] Could not read updates: {error}")
    else:
        updates = []

    updates.append({
        "date": display_date,
        "title": args.title,
        "description": args.description,
    })

    DATABASE.write_text(
        json.dumps(updates, indent=4, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    print("[OK] Announcement added.")
    print(f"Date: {display_date}")
    print(f"Title: {args.title}")
    print(f"Total announcements: {len(updates)}")


if __name__ == "__main__":
    main()
