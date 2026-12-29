#!/usr/bin/env python3
"""
Extract Urdu translations and Tafseer-e-Sagheer footnotes from quran_db_updated.sqlite
into 114 lightweight per-surah JSON files under public/data/tafsir/{001..114}.json,
and strictly verify 1-to-1 alignment against public/data/albums/*.json.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

DEFAULT_DB_PATH = "/Users/hasoorbhatti/Downloads/quran_db_updated.sqlite"
REPO_ROOT = Path(__file__).resolve().parent.parent
ALBUMS_DIR = REPO_ROOT / "public" / "data" / "albums"
OUT_DIR = REPO_ROOT / "public" / "data" / "tafsir"

MULTI_SPACE_RE = re.compile(r"[ \t\u00A0]+")


def normalize_translation(text: Optional[str]) -> str:
    if not text:
        return ""
    cleaned = text.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = " ".join(part.strip() for part in cleaned.split("\n") if part.strip())
    return MULTI_SPACE_RE.sub(" ", cleaned).strip()


def normalize_footnote(text: Optional[str]) -> str:
    if not text:
        return ""
    cleaned = text.replace("\r\n", "\n").replace("\r", "\n")
    paragraphs: List[str] = []
    for raw_line in cleaned.split("\n"):
        line = MULTI_SPACE_RE.sub(" ", raw_line.strip()).strip()
        if line:
            paragraphs.append(line)
    return "\n\n".join(paragraphs)


def load_album_keys() -> Dict[int, List[int]]:
    album_files = sorted(glob.glob(str(ALBUMS_DIR / "*.json")))
    if len(album_files) != 114:
        raise RuntimeError(f"Expected 114 album manifests in {ALBUMS_DIR}, found {len(album_files)}")

    by_surah: Dict[int, List[int]] = {}
    for fp in album_files:
        with open(fp, "r", encoding="utf-8") as f:
            data = json.load(f)
        surah = int(data["number"])
        ayahs = [int(track["ayah"]) for track in data["tracks"]]
        by_surah[surah] = ayahs
    return by_surah


def extract(db_path: str, out_dir: Path) -> None:
    if not os.path.isfile(db_path):
        raise FileNotFoundError(f"SQLite database not found: {db_path}")

    album_keys = load_album_keys()
    album_pairs = {(surah, ayah) for surah, ayahs in album_keys.items() for ayah in ayahs}

    conn = sqlite3.connect(db_path)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT chapter_id, verse_id, translation_text, footnotes_text
            FROM tafsir_sagheer
            ORDER BY chapter_id ASC, verse_id ASC
            """
        )
        rows = cur.fetchall()
    finally:
        conn.close()

    by_surah: Dict[int, Dict[str, Dict[str, Any]]] = {s: {} for s in range(1, 115)}
    db_pairs: set[Tuple[int, int]] = set()
    translation_count = 0
    footnote_count = 0

    for chapter_id, verse_id, raw_trans, raw_fn in rows:
        surah = int(chapter_id)
        ayah = int(verse_id)
        pair = (surah, ayah)
        if pair in db_pairs:
            raise RuntimeError(f"Duplicate verse key in tafsir_sagheer: {surah}:{ayah}")
        db_pairs.add(pair)

        trans = normalize_translation(raw_trans)
        fn = normalize_footnote(raw_fn)
        if not trans:
            raise RuntimeError(f"Empty translation_text at {surah}:{ayah}")

        translation_count += 1
        entry: Dict[str, Any] = {"t": trans}
        if fn:
            entry["f"] = fn
            footnote_count += 1

        by_surah[surah][str(ayah)] = entry

    missing_in_db = sorted(album_pairs - db_pairs)
    extra_in_db = sorted(db_pairs - album_pairs)
    if missing_in_db or extra_in_db:
        raise RuntimeError(
            f"Alignment mismatch! missing_in_db={len(missing_in_db)} ({missing_in_db[:5]}), "
            f"extra_in_db={len(extra_in_db)} ({extra_in_db[:5]})"
        )

    # Verify per-surah sequential match against album manifests
    for surah in range(1, 115):
        expected_ayahs = album_keys[surah]
        actual_ayahs = sorted(int(k) for k in by_surah[surah].keys())
        if expected_ayahs != actual_ayahs:
            raise RuntimeError(
                f"Surah {surah} ayah sequence mismatch: "
                f"expected {len(expected_ayahs)} ({expected_ayahs[:3]}..{expected_ayahs[-1]}), "
                f"got {len(actual_ayahs)}"
            )

    out_dir.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    preserved_timing = 0
    for surah in range(1, 115):
        out_path = out_dir / f"{surah:03d}.json"
        if out_path.exists():
            try:
                existing = json.loads(out_path.read_text(encoding="utf-8"))
                existing_verses = existing.get("verses", {}) if isinstance(existing, dict) else {}
                for ayah_key, entry in by_surah[surah].items():
                    prev = existing_verses.get(ayah_key)
                    if (
                        isinstance(prev, dict)
                        and entry.get("f")
                        and prev.get("f") == entry.get("f")
                        and "fd" in prev
                        and "fa" in prev
                    ):
                        entry["fd"] = prev["fd"]
                        entry["fa"] = prev["fa"]
                        preserved_timing += 1
            except Exception:
                pass
        payload = {
            "surah": surah,
            "verses": by_surah[surah],
        }
        serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        out_path.write_text(serialized, encoding="utf-8")
        total_bytes += out_path.stat().st_size

    print(
        f"Extracted 114 files to {out_dir}\n"
        f"  Total verses aligned : {len(db_pairs)} / {len(album_pairs)} (100.0%)\n"
        f"  Translations         : {translation_count}\n"
        f"  Footnotes            : {footnote_count}\n"
        f"  Preserved fa/fd      : {preserved_timing}\n"
        f"  Total disk size      : {total_bytes:,} bytes ({total_bytes / (1024 * 1024):.2f} MB)"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract Tafseer-e-Sagheer JSON files per surah.")
    parser.add_argument("--db", default=DEFAULT_DB_PATH, help="Path to quran_db_updated.sqlite")
    parser.add_argument("--out", default=str(OUT_DIR), help="Output directory for per-surah JSON")
    args = parser.parse_args()
    extract(args.db, Path(args.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
