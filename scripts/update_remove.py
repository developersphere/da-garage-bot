import argparse
import json
import os
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATABASE = ROOT / "data" / "updates.json"


def main():
    parser = argparse.ArgumentParser(
        description="Remove a Da Garage announcement by its ID."
    )
    parser.add_argument("id", type=int, help="Announcement ID")
    args = parser.parse_args()

    if args.id < 1:
        parser.error("Announcement ID must be 1 or higher.")

    if not DATABASE.exists():
        raise SystemExit("[ERROR] No announcements database found.")

    try:
        updates = json.loads(DATABASE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise SystemExit(f"[ERROR] Could not read announcements: {error}")

    if not isinstance(updates, list):
        raise SystemExit("[ERROR] Invalid announcements database.")

    if args.id > len(updates):
        raise SystemExit(
            f"[ERROR] Update #{args.id} does not exist. "
            f"Available IDs: 1–{len(updates)}"
        )

    entry = updates[args.id - 1]

    print("\n===== ANNOUNCEMENT TO REMOVE =====")
    print(f"ID: #{args.id}")
    print(f"Date: {entry.get('date', 'Unknown date')}")
    print(f"Title: {entry.get('title', 'Untitled')}")
    print(f"Description: {entry.get('description', '')}")
    print("=================================")

    confirmation = input("Remove this announcement? [y/N]: ").strip().lower()
    if confirmation not in ("y", "yes"):
        print("[CANCELLED] Announcement was not removed.")
        return

    del updates[args.id - 1]

    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_path = tempfile.mkstemp(
        dir=DATABASE.parent,
        prefix="updates-",
        suffix=".tmp",
    )

    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(updates, file, indent=4, ensure_ascii=False)
            file.write("\n")
        os.replace(temporary_path, DATABASE)
    except Exception:
        try:
            os.unlink(temporary_path)
        except FileNotFoundError:
            pass
        raise

    print(f"[OK] Announcement #{args.id} removed.")


if __name__ == "__main__":
    main()
