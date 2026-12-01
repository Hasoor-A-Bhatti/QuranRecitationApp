#!/usr/bin/env python3
"""Organize EveryAyah Alafasy 128kbps MP3s into 114 verse-by-verse chapter albums."""

from __future__ import annotations

import json
import os
import re
import shutil
import struct
import sys
import zipfile
from pathlib import Path

from surah_metadata import SURAHS, slugify_surah

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "audio"
ALBUMS_DIR = AUDIO_DIR / "albums"
SHARED_DIR = AUDIO_DIR / "shared"
DATA_DIR = ROOT / "data"

ZIP_PATH = Path("/tmp/000_versebyverse.zip")
UPDATES_DIR = Path("/tmp/everyayah_updates")
EXPECTED_PATH = Path("/tmp/everyayah_expected.json")
ARABIC_TEXT_PATH = DATA_DIR / "quran-uthmani.json"
SEGMENTS_PATH = DATA_DIR / "alafasy-segments.json"

PAUSE_SIGN_RE = re.compile(r"^[\u06D6-\u06ED\u06DE\u06E9]+$")
DIACRITICS_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]")

# Proportions derived from Sheikh Alafasy's real Surah 1:1 Bismillah recording (6090ms)
BISMILLAH_PROPORTIONS = [
    (1, 0.0, 580 / 6090),
    (2, 580 / 6090, 1409 / 6090),
    (3, 1409 / 6090, 2502 / 6090),
    (4, 2502 / 6090, 5840 / 6090),
]

BASE_URL = "https://everyayah.com/data/Alafasy_128kbps/"
RECITER_INFO = {
    "id": "alafasy-128kbps",
    "name": "Mishary Rashid Alafasy",
    "arabicName": "مشاري راشد العفاسي",
    "bitrateKbps": 128,
    "source": BASE_URL,
}

# MPEG audio tables for accurate pure-Python MP3 duration calculation
BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
SAMPLERATES = {
    3: [44100, 48000, 32000, 0],  # MPEG 1
    2: [22050, 24000, 16000, 0],  # MPEG 2
    0: [11025, 12000, 8000, 0],   # MPEG 2.5
}


def mp3_duration_seconds(path: Path) -> float:
    """Parse MPEG frames (handling ID3v2 and Xing/Info/VBRI headers) to compute exact MP3 duration."""
    data = path.read_bytes()
    size = len(data)
    pos = 0

    # Skip ID3v2 header(s) if present
    while pos + 10 <= size and data[pos : pos + 3] == b"ID3":
        tag_size = (
            ((data[pos + 6] & 0x7F) << 21)
            | ((data[pos + 7] & 0x7F) << 14)
            | ((data[pos + 8] & 0x7F) << 7)
            | (data[pos + 9] & 0x7F)
        )
        flags = data[pos + 5]
        footer = 10 if (flags & 0x10) else 0
        pos += 10 + tag_size + footer

    # Strip ID3v1 tag at end if present
    end = size - 128 if size >= 128 and data[size - 128 : size - 125] == b"TAG" else size

    total_seconds = 0.0
    frames = 0
    while pos + 4 <= end:
        # Locate frame sync (11 bits set)
        if data[pos] != 0xFF or (data[pos + 1] & 0xE0) != 0xE0:
            next_ff = data.find(b"\xff", pos + 1, end)
            if next_ff == -1:
                break
            pos = next_ff
            continue

        b1, b2, b3 = data[pos + 1], data[pos + 2], data[pos + 3]
        version_id = (b1 >> 3) & 0x03
        layer_id = (b1 >> 1) & 0x03
        bitrate_idx = (b2 >> 4) & 0x0F
        sample_idx = (b2 >> 2) & 0x03
        padding = (b2 >> 1) & 0x01
        channel_mode = (b3 >> 6) & 0x03

        if version_id == 1 or layer_id != 1 or bitrate_idx in (0, 15) or sample_idx == 3:
            pos += 1
            continue

        sample_rate = SAMPLERATES[version_id][sample_idx]
        if version_id == 3:
            bitrate = BITRATES_V1_L3[bitrate_idx] * 1000
            samples_per_frame = 1152
            xing_offset = 4 + (17 if channel_mode == 3 else 32)
        else:
            bitrate = BITRATES_V2_L3[bitrate_idx] * 1000
            samples_per_frame = 576
            xing_offset = 4 + (9 if channel_mode == 3 else 17)

        frame_len = int((samples_per_frame // 8) * bitrate // sample_rate) + padding
        if frame_len < 4 or pos + frame_len > end:
            break

        # Check Xing/Info header in the very first valid frame
        if frames == 0 and pos + xing_offset + 12 <= end:
            tag = data[pos + xing_offset : pos + xing_offset + 4]
            if tag in (b"Xing", b"Info"):
                xflags = struct.unpack(">I", data[pos + xing_offset + 4 : pos + xing_offset + 8])[0]
                if xflags & 0x01:
                    frame_count = struct.unpack(">I", data[pos + xing_offset + 8 : pos + xing_offset + 12])[0]
                    return round((frame_count * samples_per_frame) / sample_rate, 3)

        total_seconds += samples_per_frame / sample_rate
        frames += 1
        pos += frame_len

    return round(total_seconds, 3)


def format_duration(seconds: float) -> str:
    total = int(round(seconds))
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def build_track_segments(
    arabic_text: str,
    duration_sec: float,
    src_idx: int,
    raw_segs: list | None,
) -> list[list[int]]:
    """Return clean [wordIdx1Based, startMs, endMs] segments covering all spoken words."""
    dur_ms = int(round(duration_sec * 1000))
    if src_idx == 0:
        return [
            [w, int(round(s * dur_ms)), int(round(e * dur_ms))]
            for w, s, e in BISMILLAH_PROPORTIONS
        ]

    spoken = [t for t in arabic_text.split() if not PAUSE_SIGN_RE.match(t)]
    spoken_count = len(spoken)
    if not raw_segs or spoken_count == 0:
        return []

    # Sanitize & clamp timestamps to [0, dur_ms]
    cleaned: list[list[int]] = []
    for seg in raw_segs:
        if len(seg) < 3:
            continue
        w = max(1, min(spoken_count, int(seg[0])))
        s_ms = max(0, min(dur_ms, int(seg[1])))
        e_ms = max(s_ms, min(dur_ms, int(seg[2])))
        cleaned.append([w, s_ms, e_ms])

    if not cleaned:
        return []

    max_w = max(s[0] for s in cleaned)
    # Fix rare QDC dataset edge case where the final segment word index was truncated
    # (e.g. verse 5:1 having [22, ...] followed by [2, ...] instead of [23, ...])
    if max_w == spoken_count - 1 and cleaned[-1][0] < max_w:
        # Only rewrite if it's a single stray word right after max_w at the very end
        if len(cleaned) >= 2 and cleaned[-2][0] == max_w:
            cleaned[-1][0] = spoken_count
            max_w = spoken_count

    # If QDC segments stopped early before the end of the verse, interpolate remaining words smoothly
    if max_w < spoken_count:
        last_end = cleaned[-1][2]
        remaining_words = spoken[max_w:]
        tail_end = max(last_end + 100, int(round(dur_ms * 0.97)))
        if tail_end > last_end and remaining_words:
            weights = [max(1.4, len(DIACRITICS_RE.sub("", w))) for w in remaining_words]
            total_w = sum(weights)
            cursor = float(last_end)
            span = float(tail_end - last_end)
            for offset, wt in enumerate(weights, start=1):
                w_start = int(round(cursor))
                cursor += (wt / total_w) * span
                w_end = int(round(cursor))
                cleaned.append([max_w + offset, w_start, max(w_start, w_end)])

    return cleaned


def main() -> int:
    expected = json.loads(EXPECTED_PATH.read_text())["sizes"] if EXPECTED_PATH.exists() else {}
    arabic_data = json.loads(ARABIC_TEXT_PATH.read_text(encoding="utf-8")) if ARABIC_TEXT_PATH.exists() else None
    bismillah_text = arabic_data["bismillah"] if arabic_data else ""
    arabic_surahs = arabic_data["surahs"] if arabic_data else {}
    segments_data = (
        json.loads(SEGMENTS_PATH.read_text(encoding="utf-8"))["chapters"]
        if SEGMENTS_PATH.exists()
        else {}
    )

    # Validate surah metadata matches canonical 114 chapters
    assert len(SURAHS) == 114, f"Expected 114 surahs, got {len(SURAHS)}"
    assert sum(s[5] for s in SURAHS) == 6236, "Base verse count mismatch"

    surah_slug_by_num = {num: slugify_surah(num, name) for num, name, *_ in SURAHS}

    ALBUMS_DIR.mkdir(parents=True, exist_ok=True)
    SHARED_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    for num, slug in surah_slug_by_num.items():
        (ALBUMS_DIR / slug).mkdir(parents=True, exist_ok=True)

    # Step 1: Extract all MP3s from the zip archive directly into their chapter album folders
    extracted = 0
    if ZIP_PATH.exists():
        print(f"Extracting {ZIP_PATH} into 114 chapter album folders...")
        with zipfile.ZipFile(ZIP_PATH) as zf:
            for info in zf.infolist():
                base = os.path.basename(info.filename)
                if not base.endswith(".mp3"):
                    continue
                m = re.match(r"^(\d{3})(\d{3})\.mp3$", base)
                if m:
                    s_num = int(m.group(1))
                    dest = ALBUMS_DIR / surah_slug_by_num[s_num] / base
                else:
                    dest = SHARED_DIR / base
                with zf.open(info) as src, open(dest, "wb") as dst:
                    shutil.copyfileobj(src, dst)
                extracted += 1
        print(f"Extracted {extracted} MP3 files from zip.")

    # Step 2: Apply missing/updated MP3 files (112 Bismillahs + 3 updated verses)
    applied = 0
    if UPDATES_DIR.exists():
        for src_path in sorted(UPDATES_DIR.glob("*.mp3")):
            base = src_path.name
            m = re.match(r"^(\d{3})(\d{3})\.mp3$", base)
            if m:
                s_num = int(m.group(1))
                dest = ALBUMS_DIR / surah_slug_by_num[s_num] / base
            else:
                dest = SHARED_DIR / base
            shutil.copy2(src_path, dest)
            applied += 1
        print(f"Applied {applied} missing/updated MP3 files.")

    # Step 3: Verify every single file and build album manifests + master catalog
    print("Verifying all 6,350 MP3 files and generating 114 album manifests...")
    albums_summary = []
    verified_files = 0
    total_quran_duration = 0.0
    total_quran_bytes = 0
    errors = []

    for num, name, arabic_name, english_title, rev_type, base_verse_count in SURAHS:
        slug = surah_slug_by_num[num]
        album_dir = ALBUMS_DIR / slug

        # Chapters 2-8 and 10-114 include SSS000.mp3 (Bismillah) counted as Verse 1,
        # shifting subsequent verses by +1 (e.g. 100 base verses -> x:1 through x:101).
        has_bismillah_prefix = num not in (1, 9)
        source_indices = ([0] if has_bismillah_prefix else []) + list(range(1, base_verse_count + 1))

        tracks = []
        album_duration = 0.0
        album_bytes = 0

        surah_arabic_verses = arabic_surahs.get(str(num), [])
        surah_segments = segments_data.get(str(num), {})

        for verse_num, src_idx in enumerate(source_indices, start=1):
            fn = f"{num:03d}{src_idx:03d}.mp3"
            track_path = album_dir / fn
            if not track_path.exists():
                errors.append(f"Missing {track_path}")
                continue
            sz = track_path.stat().st_size
            exp_sz = expected.get(fn)
            if exp_sz and sz != exp_sz:
                errors.append(f"Size mismatch {fn}: {sz} != {exp_sz}")
            dur = mp3_duration_seconds(track_path)
            if src_idx == 0:
                arabic_text = bismillah_text
                raw_segs = None
            elif src_idx - 1 < len(surah_arabic_verses):
                arabic_text = surah_arabic_verses[src_idx - 1]
                raw_segs = (surah_segments.get(f"{num}:{src_idx}") or {}).get("segments")
            else:
                arabic_text = ""
                raw_segs = None
            track_segments = build_track_segments(arabic_text, dur, src_idx, raw_segs)
            tracks.append({
                "trackNumber": verse_num,
                "surah": num,
                "ayah": verse_num,
                "verseKey": f"{num}:{verse_num}",
                "title": f"{name} — Verse {verse_num}",
                "arabicText": arabic_text,
                "segments": track_segments,
                "filename": fn,
                "path": f"audio/albums/{slug}/{fn}",
                "remoteUrl": BASE_URL + fn,
                "sizeBytes": sz,
                "durationSeconds": dur,
                "durationFormatted": format_duration(dur),
            })
            verified_files += 1
            album_duration += dur
            album_bytes += sz

        verse_count = len(tracks)
        album_duration = round(album_duration, 3)
        total_quran_duration += album_duration
        total_quran_bytes += album_bytes

        album_manifest = {
            "id": f"{num:03d}",
            "number": num,
            "slug": slug,
            "name": name,
            "arabicName": arabic_name,
            "englishTitle": english_title,
            "revelationType": rev_type,
            "reciter": RECITER_INFO,
            "verseCount": verse_count,
            "totalDurationSeconds": album_duration,
            "totalDurationFormatted": format_duration(album_duration),
            "totalSizeBytes": album_bytes,
            "tracks": tracks,
        }

        (album_dir / "album.json").write_text(
            json.dumps(album_manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        albums_summary.append({
            "id": f"{num:03d}",
            "number": num,
            "slug": slug,
            "name": name,
            "arabicName": arabic_name,
            "englishTitle": english_title,
            "revelationType": rev_type,
            "verseCount": verse_count,
            "totalDurationSeconds": album_duration,
            "totalDurationFormatted": format_duration(album_duration),
            "totalSizeBytes": album_bytes,
            "manifestPath": f"audio/albums/{slug}/album.json",
        })

    # Verify shared MP3s
    shared_entries = {}
    for shared_fn in ("audhubillah.mp3", "bismillah.mp3"):
        p = SHARED_DIR / shared_fn
        if not p.exists():
            errors.append(f"Missing {p}")
            continue
        sz = p.stat().st_size
        exp_sz = expected.get(shared_fn)
        if exp_sz and sz != exp_sz:
            errors.append(f"Size mismatch {shared_fn}: {sz} != {exp_sz}")
        dur = mp3_duration_seconds(p)
        shared_entries[shared_fn.replace(".mp3", "")] = {
            "filename": shared_fn,
            "path": f"audio/shared/{shared_fn}",
            "remoteUrl": BASE_URL + shared_fn,
            "sizeBytes": sz,
            "durationSeconds": dur,
            "durationFormatted": format_duration(dur),
        }
        verified_files += 1
        total_quran_bytes += sz

    if errors:
        print(f"VERIFICATION FAILED with {len(errors)} errors:")
        for e in errors[:20]:
            print("  -", e)
        return 1

    catalog = {
        "title": "The Noble Quran — Verse by Verse",
        "reciter": RECITER_INFO,
        "albumCount": len(albums_summary),
        "totalVerses": sum(a["verseCount"] for a in albums_summary),
        "totalAudioFiles": verified_files,
        "totalDurationSeconds": round(total_quran_duration, 3),
        "totalDurationFormatted": format_duration(total_quran_duration),
        "totalSizeBytes": total_quran_bytes,
        "shared": shared_entries,
        "albums": albums_summary,
    }
    (DATA_DIR / "albums.json").write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    print(
        f"SUCCESS: Verified all {verified_files} MP3 files across 114 chapter albums "
        f"({catalog['totalVerses']} verses, {catalog['totalDurationFormatted']}, "
        f"{total_quran_bytes / (1024**3):.2f} GiB)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
