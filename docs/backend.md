# Backend & Audio Delivery API

## 1. Architecture Overview

The backend is intentionally minimal: a single zero-dependency Node.js ESM module (`lib/r2Presign.mjs`, using only `node:crypto`, `node:fs`, and `node:path`) that implements AWS Signature Version 4 presigning and request routing for `/api/r2-audio`.

The same `handleR2AudioHttp(req, res, rootDir)` handler is mounted across **three** runtimes:

| Runtime | Entry File | Responsibilities |
| --- | --- | --- |
| **Vercel Serverless** | `api/r2-audio.js` | Production `/api/r2-audio` function (`https://quran-translation-114.vercel.app/api/r2-audio`). Static files & SPA rewrites handled by Vercel via `vercel.json`. |
| **Vite Dev / Preview** | `vite.config.ts` (`localAudioPlugin`) | Mounts `/api/r2-audio` middleware plus local `/audio/*` static streaming with RFC 7233 byte-range (`206`/`416`) support for `.mp3` files. |
| **Standalone Node Server** | `server.mjs` (`npm start`) | Serves `dist/`, local `./audio/*` (byte-range MP3), and `/api/r2-audio` on `HOST:PORT` (default `0.0.0.0:3000`). |

> **No background workers or queues exist on the backend.** All batch audio restoration and Whisper alignment run offline via Python scripts in `scripts/` (see [audio_ml_pipelines.md](audio_ml_pipelines.md)).

---

## 2. `/api/r2-audio` API Contract

### Request
- **Methods:** `GET`, `HEAD`, `OPTIONS` (any other method returns `405 Method Not Allowed` JSON with `Allow: GET, HEAD`).
- **Query Parameters:**
  - `edition` *(optional, default `urdu`)*: Allowlisted in `R2_EDITIONS` (`urdu` | `footnote`).
  - `surah` *(required)*: Integer `1–114` matching `/^\d{1,3}$/`.
  - `ayah` *(required)*: Integer `1..SURAH_VERSE_COUNTS[surah - 1]` matching `/^\d{1,3}$/` (6,348-verse numbering where Bismillah = Verse 1 for Surahs 2–8 and 10–114).
  - `format` *(optional)*: Pass `json` for metadata/availability lookup instead of `302` redirect.

### Edition & Object Key Resolution (`lib/r2Presign.mjs`)
1. **`edition=urdu`:**
   - Maps directly to `audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/{SSS}/{VVV}.mp3`.
   - No R2 `HEAD` probe is issued (all 6,348 verses exist); always returns `source: "legacy_urdu"`, `audioFormat: "mp3"`, `needsWavClean: false`.
2. **`edition=footnote`:**
   - Prefix resolved from `R2_FOOTNOTE_PREFIX`, else `quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/{R2_FOOTNOTE_VOICE}` (`charon` default, or `sadaltager`).
   - Runs **parallel presigned `HEAD` checks** (`1500ms` timeout via `AbortSignal.timeout`) for `{prefix}/{SSS}/{SSS}_{VVV}.mp3` and `{prefix}/{SSS}/{SSS}_{VVV}.wav`.
   - Precedence: `.mp3` (`source: "footnote_mp3"`, `needsWavClean: false`) → `.wav` (`source: "footnote_wav"`, `needsWavClean: !config.footnoteCleaned`) → `missing`.

### Response Modes

#### Default Redirect Mode (no `format=json`)
- **Found (`302 Found`):**
  - `Location`: AWS SigV4 presigned R2 URL (`X-Amz-Expires=3600`).
  - Headers: `X-Content-Type-Options: nosniff`, `X-Audio-Source` (`legacy_urdu` | `footnote_mp3` | `footnote_wav`), `X-Audio-Format` (`mp3` | `wav`).
  - Footnote-only headers: `X-Footnote-Available: true`, `X-Trim-Start` (`0.08` or `0` if `R2_FOOTNOTE_CLEANED=1`), `X-Trim-End` (`0.24` or `0`).
  - `Cache-Control`: `private, max-age=1800` for `GET`; `no-store` for `HEAD` (prevents caches from serving a HEAD-signed `Location` to a subsequent `GET`).
- **Missing Footnote (`204 No Content`):**
  - Headers: `X-Content-Type-Options: nosniff`, `X-Audio-Source: missing`, `X-Footnote-Available: false`, `Cache-Control: private, max-age=90`.

#### JSON Mode (`?format=json`)
- **Found (`200 OK`, `Cache-Control: private, max-age=1800`):**
  ```json
  {
    "available": true,
    "edition": "footnote",
    "url": "https://<r2-endpoint>/<bucket>/<key>?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
    "expiresIn": 3600,
    "source": "footnote_mp3",
    "audioFormat": "mp3",
    "needsWavClean": false,
    "key": "quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/charon/001/001_001.mp3",
    "trimStartSec": 0.08,
    "trimEndSec": 0.24
  }
  ```
- **Missing Footnote (`200 OK`, `Cache-Control: private, max-age=90`):**
  Intentionally returns `200` with `{ "available": false, "edition": "footnote", "source": "missing", "audioFormat": null, "needsWavClean": false, "key": "...", "trimStartSec": 0, "trimEndSec": 0 }` so client footnote probes produce zero browser console 404 errors.

### Error Handling
| Status | Condition |
| --- | --- |
| `400` | Invalid URL, unsupported `edition`, out-of-range `surah` or `ayah` |
| `405` | HTTP method other than `GET`, `HEAD`, `OPTIONS` |
| `503` | Missing R2 credentials (`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) or malformed `R2_ENDPOINT` URL |

---

## 3. Presigning, Caching & CORS (`lib/r2Presign.mjs`)

- **Configuration Loading (`loadR2Config`):** Reads `process.env` first; if any required `R2_*` var is absent, parses `<rootDir>/.env.local` once and caches it per `rootDir`.
- **AWS SigV4 (`createR2PresignedGetUrl`):** Pure `node:crypto` HMAC-SHA256 (`AWS4-HMAC-SHA256`, `UNSIGNED-PAYLOAD`, RFC 3986 encoding, 3,600s expiry).
- **In-Memory Caches (per Node/serverless instance):**
  - `presignedUrlCache`: max `256` entries, `55m` TTL (`PRESIGNED_URL_CACHE_MS`).
  - `objectExistenceCache`: max `1,024` entries — positive hits cached `15m`, `404`/`403` negative hits cached `90s` (allows newly uploaded R2 footnotes to go live automatically without redeploys), transient network/5xx errors backed off `15s`.
  - `inFlightExistenceChecks`: deduplicates concurrent `HEAD` checks for the same object key.
  - `clearR2Caches()` is exported for unit testing.
- **CORS (`applyCorsHeaders`):** Allows only Capacitor/localhost origins (`capacitor://localhost`, `ionic://localhost`, `http://localhost`, `https://localhost`) with `Vary: Origin`, `GET, HEAD, OPTIONS`, and headers `Content-Type, Range`.

---

## 4. Local Audio & Standalone Static Serving

Both `vite.config.ts` and `server.mjs` expose `/audio/*` backed by the gitignored `./audio/` directory:
- Guards against malformed URI encoding (`400`), null bytes (`400`), and directory traversal outside `./audio/` (`403` in Vite, `404` in `server.mjs`).
- Supports RFC 7233 `Range: bytes=...` (`206 Partial Content`, `416 Range Not Satisfiable`) for `.mp3` files with `Cache-Control: public, max-age=31536000, immutable`.
- `server.mjs` serves `dist/` with immutable caching for `assets/*` and `max-age=300` otherwise, returns `404` for missing `/api/*`, `/data/*`, `/assets/*`, `/favicon.ico`, and falls back to `dist/index.html` for SPA routes. **Quirk:** Unlike Vercel, `server.mjs` does not auto-resolve directory paths (`/privacy`, `/support`) to `index.html` (see [legacy_quirks.md](legacy_quirks.md)).
