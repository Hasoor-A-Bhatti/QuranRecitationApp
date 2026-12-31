# Offline Data, Audio & ML Pipelines (`scripts/`)

All 10 scripts in `scripts/` are **offline Python 3 utilities** used to build catalog manifests, extract Tafseer text, align footnote karaoke timestamps with Whisper + RMS VAD, enhance Urdu audio, and inspect Cloudflare R2. None of these scripts run in production web/iOS runtimes.

> **Dependency Note:** No `requirements.txt` or `pyproject.toml` is tracked in git. `[NEEDS VERIFICATION]` Exact pinned Python package versions for ML scripts (`numpy`, `scipy`, `mlx_whisper`, `torch`, `resemble_enhance`, `parselmouth`, `soundfile`, `Pillow`).

---

## 1. Script Inventory & Dependency Matrix

| Script | Purpose | External / Non-Stdlib Dependencies | Inputs → Outputs |
| --- | --- | --- | --- |
| `scripts/surah_metadata.py` | Authoritative 114-Surah metadata table (sum = 6,236 base verses) & `slugify_surah()` | Stdlib only | Imported by `build_albums.py` |
| `scripts/fetch_alafasy_segments.py` | Fetches millisecond word timings for Mishary Alafasy (QDC reciter 7) | Stdlib (`urllib`, `concurrent.futures`) | `api.qurancdn.com` → `data/alafasy-segments.json` |
| `scripts/fetch_missing.py` | Downloads missing/updated EveryAyah MP3s | Stdlib | `/tmp/everyayah_diff.json` + `/tmp/everyayah_expected.json` → `/tmp/everyayah_updates/` |
| `scripts/build_albums.py` | Extracts EveryAyah zip + updates into 114 chapter folders, computes exact MPEG frame durations, builds Bismillah=Verse 1 (6,348 verses) manifests + word segments | Stdlib (`zipfile`, `struct`) | `/tmp/000_versebyverse.zip`, `/tmp/everyayah_updates/`, `data/quran-uthmani.json`, `data/alafasy-segments.json` → `./audio/albums/*/album.json`, `data/albums.json` |
| `scripts/sync_public_data.py` | Copies per-chapter manifests & writes minified master catalog with `manifestUrl` | Stdlib | `data/albums.json` + `./audio/albums/*/album.json` → `public/data/albums.json`, `public/data/albums/*.json` |
| `scripts/extract_tafsir_sagheer.py` | Extracts Urdu translations & footnotes from SQLite, verifies 100% 1:1 alignment with 6,348 verses, preserves existing `fd`/`fa` when `f` is unchanged | Stdlib (`sqlite3`) | `quran_db_updated.sqlite` (`tafsir_sagheer` table) → `public/data/tafsir/{001..114}.json` |
| `scripts/align_footnote_timestamps.py` | **MLS-077** Precision audio-anchored footnote karaoke alignment (10ms RMS VAD + `mlx-whisper` + banded DP + silence snapping + RDP pruning) | `numpy`, `scipy`, `mlx_whisper`, macOS `afconvert`, `.env.local` (R2) | Live R2 footnotes + `public/data/tafsir/*.json` → updates `fd`/`fa` in `public/data/tafsir/{001,002,003}.json` |
| `scripts/enhance_urdu_audio.py` | Offline AI audio restoration & voice smoothing for legacy Urdu clips (`e2552ca1...`), read-only from R2, writes locally (never uploads) | `numpy`, `scipy`, `soundfile`, `torch`, `resemble_enhance`, `parselmouth`, `mlx_whisper`, `ffmpeg` (via `ENHANCE_TOOLS`) | R2 legacy Urdu MP3s → `--work` dir (`final/SSS/VVV.mp3`, `results.jsonl`) |
| `scripts/inspect_r2.py` | Read-only AWS SigV4 R2 bucket explorer (`--tree`, `--all`, `--books`, `--sample`, `--check-commentary`) | Stdlib | `.env.local` + R2 → stdout / `/tmp/r2_samples/` |
| `scripts/generate_ios_assets.py` | **OUTDATED:** Legacy emerald-green Qira'ah icon & `#eef2f7` splash generator — **do not run** (see [legacy_quirks.md](legacy_quirks.md)) | `Pillow` (`PIL`) | Overwrites `resources/`, `public/`, and `ios/App/App/Assets.xcassets/` |

---

## 2. Precision Footnote Karaoke Alignment (`scripts/align_footnote_timestamps.py`)

Generates the `fd` (served duration, 2dp) and `fa` (`[[wordIdx0Based, startSec], ...]`) timing metadata currently populated for all **168 live Urdu footnotes** across Surahs `1`, `2`, and `3`:

1. **Exact Tokenizer Mirror:** `parse_footnote_words()` mirrors `src/utils/urduKaraoke.ts` bit-for-bit (same regexes, glued Urdu period split, Arabic vocalization detection, Muqatta'at, honorifics, digits, and pause weights). **Any change to tokenization must be applied to both files simultaneously.**
2. **R2 Download & Decoding:** Lists R2 `quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/charon/`, applying exact `/api/r2-audio` precedence (`mp3 > wav`). Decodes `.mp3` via macOS `afconvert` to 16 kHz mono WAV; decodes `.wav` via the exact inner-RIFF + C2PA parser matching `src/utils/cleanWav.ts` and `CleanFootnoteWavCache`.
3. **10ms RMS Waveform VAD:** Detects silence valleys (`min_sil_ms=160`), locates the spoken `"حاشیہ"` intro end (`detect_intro_end`), and finds true speech end (`detect_speech_end`).
4. **Silence-Chunked `mlx-whisper`:** Slices long footnotes into `<=28.5s` chunks at deepest silence valleys and transcribes with `mlx-community/whisper-large-v3-turbo` (`language="ur"`, `word_timestamps=True`, bisect retry guard if `< 1.1 words/sec`, repetition hallucination filter).
5. **Banded Monotone DP Aligner:** Fuzzy Urdu/Arabic character normalization (`NORM_MAP`) + Levenshtein similarity aligning Whisper words to text tokens (`1:1`, `2:1`, `1:2` merges/splits) with strict monotonicity enforcement.
6. **10ms RMS Silence-Valley Snapping & Adaptive RDP Pruning:** Snaps post-pause word onsets to exact waveform speech onset (eliminating Whisper's pause-swallowing bias), inserts mandatory silence-hold boundary pairs `(i, i+1)`, and prunes intermediate anchors via Ramer–Douglas–Peucker (`--epsilon 0.16`s) using the exact intra-segment interpolation formula from `urduKaraoke.ts`.

### Example Usage
```bash
python3 scripts/align_footnote_timestamps.py --download --write --summary-out /tmp/align_summary.json
# Single-verse dry run:
python3 scripts/align_footnote_timestamps.py --only 001_001,002_047
```

---

## 3. Urdu Audio Restoration Pipeline (`scripts/enhance_urdu_audio.py`)

Offline restoration pipeline for the 6,348 legacy Urdu translation clips (`audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/`). Reads from R2 only, writes to `--work`, and **never uploads**.

1. **Tool Bundle:** Expects `ENHANCE_TOOLS` (default `~/.cache/qiraah-enhance`) containing `ffmpeg`, `enhance-env`, `asr-env`, `model/enhancer_stage2`, and `whisper-turbo`.
2. **Per-Clip DSP Chain:**
   - Splits long clips (`>28s`) at quietest points (`14–28s`) so Resemble Enhance never stitches overlaps.
   - Runs Resemble Enhance (`stage2`, CPU, `nfe=32`, `solver="midpoint"`, `lambd=0.1`, `tau=0.5`) with up to `4` random seeds.
   - Applies `ffmpeg` EQ → STFT narrowband ringing & sibilance suppression (`soften`) → `acompressor` → Parselmouth pitch-synchronous glottal-cycle voice smoothing (`smooth_voice`, `"medium"`) → `-20 LUFS` loudness normalization + true-peak limiter (`limit=0.80`) → 48 kHz mono 128 kbps MP3.
3. **ASR Wording Verification Guard:** Transcribes both original and enhanced audio with `mlx-whisper` (Urdu) in a persistent `asr-env` subprocess, comparing normalized phonetic wording (`SOUNDS`). Retries up to 4 seeds on any wording drift; if all 4 seeds drift, renders a non-AI DSP-only version and marks `"review": true` in `WORK/results.jsonl`.

### Example Usage
```bash
~/.cache/qiraah-enhance/enhance-env/bin/python scripts/enhance_urdu_audio.py --work /tmp/urdu_enhance 112 3:9
```
