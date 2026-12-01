#!/usr/bin/env python3
"""Fetch millisecond word-level recitation segments for Mishary Rashid Alafasy (QDC reciter 7)."""

import concurrent.futures
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "data" / "alafasy-segments.json"
API_URL = "https://api.qurancdn.com/api/qdc/audio/reciters/7/audio_files?chapter={chapter}&segments=true"


def fetch_chapter(chapter: int) -> tuple[int, dict]:
    url = API_URL.format(chapter=chapter)
    req = urllib.request.Request(url, headers={"User-Agent": "QiraahQuranPlayer/1.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            audio_files = payload.get("audio_files") or []
            if not audio_files:
                raise ValueError(f"Empty audio_files for chapter {chapter}")
            timings = audio_files[0].get("verse_timings") or []
            verses_out = {}
            for vt in timings:
                vkey = vt["verse_key"]
                t0 = vt["timestamp_from"]
                segs = []
                for s in vt.get("segments") or []:
                    if len(s) >= 3:
                        word_idx = int(s[0])
                        start_ms = max(0, int(round(s[1] - t0)))
                        end_ms = max(start_ms, int(round(s[2] - t0)))
                        segs.append([word_idx, start_ms, end_ms])
                verses_out[vkey] = {
                    "durationMs": int(vt.get("duration") or 0),
                    "segments": segs,
                }
            return chapter, verses_out
        except Exception:
            if attempt == 2:
                raise
    raise RuntimeError(f"Failed to fetch chapter {chapter}")


def main() -> int:
    print("Fetching Alafasy word-level timing segments for chapters 1..114...")
    all_chapters = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        futs = [pool.submit(fetch_chapter, ch) for ch in range(1, 115)]
        for fut in concurrent.futures.as_completed(futs):
            ch, verses = fut.result()
            all_chapters[ch] = verses

    ordered = {}
    total_verses = 0
    total_segments = 0
    repeated_verses = 0

    for ch in range(1, 115):
        vmap = all_chapters[ch]
        ordered[str(ch)] = vmap
        for vdata in vmap.values():
            total_verses += 1
            segs = vdata["segments"]
            total_segments += len(segs)
            if len(segs) > len({s[0] for s in segs}):
                repeated_verses += 1

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(
        json.dumps(
            {
                "reciter": "Mishary Rashid Alafasy (QDC reciter 7)",
                "chapters": ordered,
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(
        f"Saved {OUT_PATH}: {len(ordered)} chapters, {total_verses} verses, "
        f"{total_segments:,} word segments ({repeated_verses} verses with phrase repetitions)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
