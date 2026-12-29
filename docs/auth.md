# Authentication, Authorization & Security Boundaries

## 1. User Authentication & RBAC: Not Applicable (N/A)

**Minnatus Samee has no user accounts, login flows, OAuth/SSO providers, session cookies, JWTs, or RBAC/permissions.**

- *Historical note:* Git commit `00504e5` briefly introduced Google SSO with RS256 verification and `HttpOnly` sessions, which was immediately reverted in commit `b2a8341`. No auth code remains in the repository.
- All user preferences, bookmarks, and playback history remain strictly on-device in `localStorage` (see [database.md](database.md)).

---

## 2. Privacy & App Store Compliance Posture

- **Privacy Policy (`public/privacy/index.html`):** Published at `https://quran-translation-114.vercel.app/privacy`. Declares zero personal data collection, no accounts, no device identifiers, and no third-party advertising or analytics SDKs.
- **iOS Privacy Manifest (`ios/App/App/PrivacyInfo.xcprivacy`):** Declares a single required-reason API category — `NSPrivacyAccessedAPICategoryFileTimestamp` with reason `C617.1` (accessing timestamps of files inside the app's own container for `Caches/` LRU pruning).
- **Export Compliance (`ios/App/App/Info.plist`):** `ITSAppUsesNonExemptEncryption` is set to `false`.

---

## 3. Server-Side Secrets & Credential Boundary

Cloudflare R2 credentials (`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) are **never** bundled into the Vite frontend or the iOS app.

- **Server loading (`lib/r2Presign.mjs`):** Reads from `process.env` (Vercel / Node) and falls back locally to `.env.local` (ignored by `.gitignore` via `.env` and `.env.*`).
- **Offline scripts:** `scripts/inspect_r2.py`, `scripts/align_footnote_timestamps.py`, and `scripts/enhance_urdu_audio.py` read `.env.local` locally for read-only R2 access.
- **Client delegation:** Clients call `/api/r2-audio` and receive short-lived AWS Signature Version 4 presigned URLs (`X-Amz-Expires=3600`, 1-hour TTL) scoped to a single R2 object key and HTTP method (`GET` or `HEAD`).
- `[NEEDS VERIFICATION]` Confirm in the Cloudflare dashboard that the `R2_ACCESS_KEY_ID` deployed to Vercel is scoped strictly to **Object Read** on the `playerma-audios` bucket.

---

## 4. API & Static File Security Boundaries

| Boundary | Enforcement Mechanism | Source |
| --- | --- | --- |
| **R2 Audio Query Validation** | `edition` checked via `Object.prototype.hasOwnProperty` against frozen `R2_EDITIONS`; `surah` and `ayah` validated against `/^\d{1,3}$/` and exact per-chapter bounds (`SURAH_VERSE_COUNTS`). | `lib/r2Presign.mjs` |
| **HTTP Method Restriction** | `/api/r2-audio` allows only `GET`, `HEAD`, `OPTIONS` (`405` otherwise). Local `/audio/*` allows only `GET`, `HEAD`. | `lib/r2Presign.mjs`, `vite.config.ts`, `server.mjs` |
| **CORS Policy** | `/api/r2-audio` reflects `Access-Control-Allow-Origin` **only** for `capacitor://localhost`, `ionic://localhost`, `http://localhost`, and `https://localhost`, with `Vary: Origin`. | `lib/r2Presign.mjs` |
| **Header Hardening** | `X-Content-Type-Options: nosniff` on `/api/r2-audio`; `Cache-Control: no-store` on `HEAD` redirects so HEAD-signed URLs cannot be reused for `GET`. | `lib/r2Presign.mjs` |
| **Path Traversal & Null-Byte Guards** | `decodeURIComponent` wrapped in `try/catch`, null-byte (`\0`) rejection (`400`), and `path.resolve(...)` prefix checks against `AUDIO_ROOT` / `DIST_DIR`. | `vite.config.ts`, `server.mjs` |
| **Client Slug Validation** | `fetchAlbumManifest(slug)` enforces `/^[a-z0-9-]+$/i` before fetching `/data/albums/{slug}.json`. | `src/data/catalogService.ts` |
| **Offline Download Content Check** | `OfflineStore.swift` and `AudioPrefetchCache` reject responses with `Content-Type` containing `json`, `html`, or `text/` so API error payloads are never cached as MP3s. | `ios/App/App/OfflineStore.swift`, `ios/App/App/NativeAudioPlayer.swift` |

---

## 5. Open Security Verification Items

- `[NEEDS VERIFICATION]` **Rate Limiting / Abuse Protection:** `/api/r2-audio` is a public unauthenticated endpoint with no application-level rate limiter; verify whether Vercel WAF / Cloudflare rate-limiting rules are configured externally to prevent R2 presign/egress abuse.
- `[NEEDS VERIFICATION]` **R2 Bucket CORS Configuration:** Web WAV footnote cleaning (`src/utils/cleanWav.ts`) requires `fetch()` against presigned R2 URLs; verify whether CORS is enabled on the R2 bucket or if web clients intentionally rely on the `blockedCorsOrigins` trimmed-URL fallback.
