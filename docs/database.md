# Data Layer, Schemas & Storage

> **No Runtime Database or ORM:** This repository has **no** SQL/NoSQL database, ORM, query builder, or runtime migration framework. All structured Quran/Tafseer data is served as static JSON files under `public/data/`, audio is streamed from EveryAyah and Cloudflare R2, and user state/offline audio is stored locally on the client device.

---

## 1. Critical Domain Invariant: 6,348-Verse Numbering

Standard Madani Mushaf verse counts sum to **6,236** (`sum(SURAHS) == 6236` in `scripts/surah_metadata.py`).  
**Minnatus Samee uses a 6,348-verse numbering scheme:**

- Surahs **2–8** and **10–114** (112 chapters) prepend Bismillah (`SSS000.mp3`) as **Verse 1** (`trackNumber: 1`, `ayah: 1`, `verseKey: "{s}:1"`), shifting every subsequent verse number by `+1` (e.g., Al-Baqarah has `287` verses: `2:1` = `002000.mp3` Bismillah, `2:2` = `002001.mp3`, …, `2:287` = `002286.mp3`).
- Surah **1** (`Al-Fatihah`, 7 verses) and Surah **9** (`At-Tawbah`, 129 verses) are **not** shifted.
- This 6,348-verse index is strictly coupled across:
  1. `SURAH_VERSE_COUNTS` in `lib/r2Presign.mjs`
  2. `public/data/albums.json` & `public/data/albums/*.json`
  3. `public/data/tafsir/{001..114}.json`
  4. Cloudflare R2 object keys for both `urdu` and `footnote` editions

---

## 2. Static JSON Schemas & Entity Relationships

```mermaid
erDiagram
    CATALOG ||--|{ ALBUM_SUMMARY : "contains 114"
    ALBUM_SUMMARY ||--|| ALBUM_MANIFEST : "fetches /data/albums/{slug}.json"
    ALBUM_MANIFEST ||--|{ VERSE_TRACK : "contains 6,348 total"
    ALBUM_MANIFEST ||--|| CHAPTER_TAFSIR : "joins by surah -> /data/tafsir/{SSS}.json"
    CHAPTER_TAFSIR ||--|{ VERSE_TAFSIR : "maps ayah -> {t, f?, fd?, fa?}"
    VERSE_TRACK ||--|| VERSE_TAFSIR : "1:1 on (surah, ayah)"
```

### 2.1 Master Catalog (`public/data/albums.json` & `data/albums.json`)
- **Size:** 114 albums, `totalVerses: 6348`, `totalAudioFiles: 6350` (includes `shared.audhubillah` and `shared.bismillah`).
- **Schema (`Catalog` in `src/types/quran.ts`):** `title`, `reciter`, `albumCount`, `totalVerses`, `totalAudioFiles`, `totalDurationSeconds`, `totalDurationFormatted`, `totalSizeBytes`, `shared` *(present in JSON, omitted from TS `Catalog` interface)*, and `albums: AlbumSummary[]`.
- `public/data/albums.json` is minified and adds `manifestUrl: "/data/albums/{slug}.json"` to each album; `data/albums.json` is the pretty-printed source without `manifestUrl`.

### 2.2 Per-Chapter Manifests (`public/data/albums/{001-al-fatihah..114-an-nas}.json`)
- **Count / Disk Size:** 114 files, ~9.4 MB total (loaded lazily by `fetchAlbumManifest(slug)` in `src/data/catalogService.ts` with fallback to `/audio/albums/{slug}/album.json`).
- **Track Schema (`VerseTrack`):**
  ```json
  {
    "trackNumber": 1,
    "surah": 1,
    "ayah": 1,
    "verseKey": "1:1",
    "title": "Al-Fatihah — Verse 1",
    "arabicText": "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ",
    "segments": [[1, 0, 580], [2, 580, 1409], [3, 1409, 2502], [4, 2502, 5840]],
    "filename": "001001.mp3",
    "path": "audio/albums/001-al-fatihah/001001.mp3",
    "remoteUrl": "https://everyayah.com/data/Alafasy_128kbps/001001.mp3",
    "sizeBytes": 100998,
    "durationSeconds": 6.087,
    "durationFormatted": "0:06"
  }
  ```

### 2.3 Per-Chapter Tafseer (`public/data/tafsir/{001..114}.json`)
- **Count / Disk Size:** 114 files, ~3.0 MB total (loaded lazily by `loadChapterTafsir(surah)` in `src/utils/tafsirData.ts`).
- **Current Coverage:** `6,348` Urdu translations (`t`), `1,684` Tafseer-e-Sagheer footnotes (`f`), and `168` Whisper+RMS-aligned footnotes (`fd`, `fa`) across Surahs `1`, `2`, and `3`.
- **Schema:**
  ```json
  {
    "surah": 1,
    "verses": {
      "1": {
        "t": "Urdu translation text...",
        "f": "Optional multi-paragraph footnote text...",
        "fd": 137.59,
        "fa": [[0, 1.31], [4, 2.45]]
      }
    }
  }
  ```
  - `fd`: Reference served audio duration in seconds (2 decimal places), validated by `isFootnoteTimingCompatible()` before applying anchors.
  - `fa`: Strictly monotonic `[0-based spokenWordIdx, startSec]` anchor pairs aligned to `src/utils/urduKaraoke.ts`.

### 2.4 Source Data & External SQLite Authoring DB
- `data/quran-uthmani.json`: `{ bismillah, surahs: { "1".."114": string[] } }`.
- `data/alafasy-segments.json`: QDC reciter 7 raw word timings per chapter/verse (`scripts/fetch_alafasy_segments.py`).
- `data/urduTafseerSagheerVerified.mjs`: Unreferenced legacy allowlist (see [legacy_quirks.md](legacy_quirks.md)).
- **External SQLite Source (not in repo):** `quran_db_updated.sqlite` (table `tafsir_sagheer` with columns `chapter_id`, `verse_id`, `translation_text`, `footnotes_text`), referenced by `scripts/extract_tafsir_sagheer.py` with default path `/Users/hasoorbhatti/Downloads/quran_db_updated.sqlite`. `[NEEDS VERIFICATION]` where this SQLite source of truth is canonically stored and maintained.

---

## 3. Object Storage Layout (EveryAyah & Cloudflare R2)

| Asset | Storage | Key / URL Pattern |
| --- | --- | --- |
| Arabic Recitation | EveryAyah CDN (or local `./audio/`) | `https://everyayah.com/data/Alafasy_128kbps/{SSS}{VVV}.mp3` (`000` for Bismillah on Surahs 2–8, 10–114; plus `audhubillah.mp3`, `bismillah.mp3`) |
| Urdu Translation | Cloudflare R2 (`playerma-audios`) | `audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/{SSS}/{VVV}.mp3` (all 6,348 verses) |
| Footnote Commentary | Cloudflare R2 (`playerma-audios`) | `quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/{charon\|sadaltager}/{SSS}/{SSS}_{VVV}.{mp3\|wav}` (default voice `charon`) |

> Note: `scripts/inspect_r2.py` also references other exploratory UUIDs in `audio/books/quran/` (`c50f9ce3...`, `cb364d0d...`, `653be968...`), none of which are used by runtime code.

---

## 4. Client & On-Device Persistence and Caching

### 4.1 Browser / WebView `localStorage` Keys
All keys use legacy `qiraah` prefixes — **do not rename without migration**:

| Key | Owner | Stored Shape |
| --- | --- | --- |
| `qiraah-theme` | `index.html`, `ThemeContext.tsx` | `'light' \| 'dark'` |
| `qiraah:prefs:v1` | `PlayerContext.tsx` | `{ volume, playbackRate, arabicPlaybackRate, urduPlaybackRate, repeatMode, translationMode }` |
| `qiraah:favoriteChapters:v1` | `PlayerContext.tsx` | `string[]` (album slugs) |
| `qiraah:likedVerses:v1` | `PlayerContext.tsx` | `LikedVerse[]` |
| `qiraah:recentChapters:v1` | `PlayerContext.tsx` | `string[]` (up to 12 album slugs) |
| `qiraah:lastPlayed:v1` | `PlayerContext.tsx` | `{ albumSlug: string, ayah: number }` |
| `qiraah:lyricsFontSize:v1` | `SyncedLyrics.tsx` | `'0' \| '1' \| '2' \| '3'` (S/M/L/XL index) |

### 4.2 In-Memory Web Caches
- `catalogPromise` & `albumCache` (`src/data/catalogService.ts`): Session-lifetime promises for catalog and chapter manifests.
- `chapterCache` & `inFlightCache` (`src/utils/tafsirData.ts`): Session-lifetime per-surah tafsir maps.
- `parseCache` (`src/utils/urduKaraoke.ts`): Max `128` parsed karaoke documents.
- `footnoteMetaCache` (`src/context/PlayerContext.tsx`): `15m` positive / `90s` negative TTL.
- `audioBlobCache` (`src/utils/audioPrefetch.ts`): Max `8` `blob:` URLs, `45m` TTL.

### 4.3 iOS Native Filesystem Storage
- **Offline Downloads (`OfflineStore.swift`):** `Application Support/OfflineAudio/{arabic,urdu}/{SSS}/{VVV}.mp3` with `isExcludedFromBackup = true`. Footnote audio is **not** downloaded by `OfflineStore`.
- **Prefetch Cache (`AudioPrefetchCache` in `NativeAudioPlayer.swift`):** `Caches/QiraahPrefetch/{edition}_{SSS}_{VVV}.mp3` (LRU eviction, max `24` files).
- **Cleaned Footnote WAV Cache (`CleanFootnoteWavCache` in `NativeAudioPlayer.swift`):** `Caches/cleaned-footnotes/{SSS}_{VVV}.wav` (LRU eviction, max `5` files).

---

## 5. Data Regeneration Workflow

1. **Arabic segments & album manifests:**
   - `python3 scripts/fetch_alafasy_segments.py` → updates `data/alafasy-segments.json`.
   - `python3 scripts/build_albums.py` → extracts `/tmp/000_versebyverse.zip` + `/tmp/everyayah_updates` into `./audio/albums/`, writes `./audio/albums/*/album.json` and `data/albums.json`.
   - `npm run sync-data` (`python3 scripts/sync_public_data.py`) → copies manifests into `public/data/albums/*.json` and writes `public/data/albums.json`.
2. **Tafseer text & footnote timing anchors:**
   - `python3 scripts/extract_tafsir_sagheer.py --db <path-to-sqlite>` → regenerates `public/data/tafsir/{001..114}.json` (automatically preserves existing `fd`/`fa` when a verse's `f` text is unchanged).
   - `python3 scripts/align_footnote_timestamps.py --download --write` → aligns live R2 footnote audio and updates `fd`/`fa` in `public/data/tafsir/*.json`.
