#!/usr/bin/env python3
"""Sync lightweight JSON album manifests into public/data/ for Vite and static deployments."""

import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
AUDIO_ALBUMS_DIR = ROOT / "audio" / "albums"
PUBLIC_DATA_DIR = ROOT / "public" / "data"
PUBLIC_ALBUMS_DIR = PUBLIC_DATA_DIR / "albums"


def main() -> None:
    PUBLIC_ALBUMS_DIR.mkdir(parents=True, exist_ok=True)

    catalog = json.loads((DATA_DIR / "albums.json").read_text(encoding="utf-8"))
    copied = 0

    for album in catalog["albums"]:
        slug = album["slug"]
        src = AUDIO_ALBUMS_DIR / slug / "album.json"
        dst = PUBLIC_ALBUMS_DIR / f"{slug}.json"
        shutil.copy2(src, dst)
        album["manifestUrl"] = f"/data/albums/{slug}.json"
        copied += 1

    (PUBLIC_DATA_DIR / "albums.json").write_text(
        json.dumps(catalog, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Synced master catalog + {copied} chapter manifests to {PUBLIC_DATA_DIR}")


if __name__ == "__main__":
    main()
