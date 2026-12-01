#!/usr/bin/env python3
"""Download missing or updated MP3 files listed in /tmp/everyayah_diff.json."""

import concurrent.futures
import json
import os
import sys
import urllib.request
from pathlib import Path

BASE_URL = "https://everyayah.com/data/Alafasy_128kbps/"
DIFF_PATH = Path("/tmp/everyayah_diff.json")
EXPECTED_PATH = Path("/tmp/everyayah_expected.json")
OUT_DIR = Path("/tmp/everyayah_updates")


def download_one(filename: str, expected_size: int) -> tuple[str, int]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    dest = OUT_DIR / filename
    if dest.exists() and dest.stat().st_size == expected_size:
        return filename, expected_size

    url = BASE_URL + filename
    req = urllib.request.Request(url, headers={"User-Agent": "QuranRecitationAlbumBuilder/1.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            if expected_size and len(data) != expected_size:
                raise ValueError(f"Size mismatch for {filename}: got {len(data)}, expected {expected_size}")
            dest.write_bytes(data)
            return filename, len(data)
        except Exception:
            if attempt == 2:
                raise
    raise RuntimeError(f"Failed to download {filename}")


def main() -> int:
    diff = json.loads(DIFF_PATH.read_text())
    expected = json.loads(EXPECTED_PATH.read_text())["sizes"]
    files = list(dict.fromkeys(diff["missing"] + diff["mismatched"]))
    print(f"Downloading {len(files)} missing/updated MP3 files from {BASE_URL}...")

    total_bytes = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futs = [pool.submit(download_one, fn, expected.get(fn, 0)) for fn in files]
        for fut in concurrent.futures.as_completed(futs):
            fn, sz = fut.result()
            total_bytes += sz

    print(f"Successfully downloaded {len(files)} files ({total_bytes / 1e6:.2f} MB) to {OUT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
