# Operations, Runbooks & Troubleshooting

## 1. Local Development Runbook

### Prerequisites
- **Node.js:** `22+` (verified in local shell: `v22.18.0`, `npm 11.5.2`)
- **Python:** `3.12+` (only needed for optional `scripts/` data/audio pipelines)
- **Xcode:** macOS + Xcode with iOS SDK `15.0+` (only needed for iOS builds; no CocoaPods required)

### Web Local Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. *(Optional, required for Urdu translation & Footnote playback locally)* Create a gitignored `.env.local` in the repo root:
   ```env
   R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   R2_REGION=auto
   R2_BUCKET=playerma-audios
   R2_ACCESS_KEY_ID=<key>
   R2_SECRET_ACCESS_KEY=<secret>
   ```
3. Start Vite dev server (`http://localhost:5173`, with `/api/r2-audio` and `/audio/*` middleware):
   ```bash
   npm run dev
   ```
   > If `./audio/` is not present locally, Arabic playback automatically falls back to `https://everyayah.com/data/Alafasy_128kbps/`.

### Production Build & Local Serving
```bash
# Typecheck + production bundle -> dist/
npm run build

# Option A: Vite preview (0.0.0.0:4173, includes /api/r2-audio & /audio/*)
npm run preview

# Option B: Standalone Node HTTP server (0.0.0.0:3000)
npm start
```

---

## 2. CI/CD, Linting & Testing Status

- **CI/CD Pipelines:** None in repository (`.github/` does not exist).
- **Linters / Formatters:** None configured.
- **Automated Tests:** None configured (`package.json` has no `test` or `lint` scripts; no Vitest/Jest/Playwright/XCTest files exist).
- **Baseline Automated Verification:**
  ```bash
  npx tsc -b      # Strict TypeScript typecheck (noEmit: true)
  npm run build   # tsc -b && vite build
  ```
  > *Audit Note:* In a fresh checkout where `node_modules/` is absent, `npm install` must be run before `npx tsc -b` or `npm run build` can execute.
- **Manual Smoke Verification Checklist:**
  1. Load Home, Chapters (`#/browse`), Search (`2:255` direct jump), Library, and a Chapter view (`001-al-fatihah`, `002-al-baqarah`).
  2. Toggle Light and Dark mode; confirm zero white/black flash and readable glass surfaces.
  3. Test all 3 audio modes (`Arabic`, `Urdu`, `Urdu + Notes`) on a verse with a footnote (e.g., `1:1`, `2:47`) and a verse without a footnote (e.g., `1:3`, confirming silent skip).
  4. Verify live karaoke highlighting in Read view (`SyncedLyrics`) across Arabic, Urdu, and Footnote stages.

---

## 3. Deployment Runbooks

### 3.1 Web & API Deployment (Vercel)
- `[NEEDS VERIFICATION]` Confirm whether production deploys are automatic on push to `main` via Vercel Git Integration or triggered manually via Vercel CLI.
- Post-deploy health checks against `https://quran-translation-114.vercel.app`:
  - `GET /` → loads SPA cleanly.
  - `GET /privacy` and `GET /support` → return standalone HTML pages (not SPA fallback).
  - `GET /api/r2-audio?edition=urdu&surah=1&ayah=1&format=json` → `200` with `"available": true`.
  - `GET /api/r2-audio?edition=footnote&surah=1&ayah=1&format=json` → `200` with `"available": true`.
  - `GET /api/r2-audio?edition=footnote&surah=1&ayah=3&format=json` → `200` with `"available": false`.

### 3.2 iOS Device & App Store Release (from `README.md`)
1. Build web bundle and sync into iOS (`dist/` + `public/data/` → `ios/App/App/public/`):
   ```bash
   npm run ios:sync
   ```
2. Open Xcode (`npm run ios:open`) or run directly (`npx cap run ios`; if blocked by license: `sudo xcodebuild -license accept`).
3. Verify target `App` → `Signing & Capabilities`:
   - Team ID: `8CRSK3BBP6`
   - Bundle ID: `com.minnatussamee.app`
   - Set `Version` (`MARKETING_VERSION`) and `Build` (`CURRENT_PROJECT_VERSION`).
   - If building with Apple's CarPlay audio entitlement, set Xcode build setting `QIRAAH_CARPLAY_ENTITLEMENTS=App/CarPlay.entitlements`; otherwise leave unset.
4. Select destination `Any iOS Device (arm64)` → `Product -> Archive` → Organizer → `Distribute App` → `App Store Connect` → `Upload` (`ITSAppUsesNonExemptEncryption` is already `false`).
5. Attach build in App Store Connect (TestFlight or production) and submit for review.

---

## 4. Logging, Monitoring & Troubleshooting

- **Monitoring / Alerting:** No external APM, crash reporting, or analytics SDKs are installed (by privacy design).
- **Log Locations:**
  - Web: Browser DevTools Console (`AppErrorBoundary` logs unexpected render errors via `console.error`).
  - Backend: Vercel Function Logs (`api/r2-audio.js`) or stdout (`server.mjs`).
  - iOS: Xcode Console (`[AudioSmoothTap]` prepare/unprepare/finalize frame & de-click counters, `AudioSessionManager` errors).

### Common Troubleshooting

| Symptom | Likely Cause | Resolution |
| --- | --- | --- |
| `503` from `/api/r2-audio` | Missing `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, or `R2_SECRET_ACCESS_KEY` | Populate `.env.local` locally or Vercel Environment Variables in production. |
| Footnote skipped silently on a verse | Verse has no footnote audio in R2 (expected for Surahs 4–114 or non-footnoted verses) | Inspect `/api/r2-audio?edition=footnote&surah=S&ayah=A&format=json` to confirm `available: false` or verify R2 prefix/voice. |
| Web WAV footnote falls back to trimmed playback | R2 bucket lacks CORS headers for browser `fetch()` | Expected graceful fallback via `blockedCorsOrigins`; configure R2 CORS or convert R2 `.wav` footnotes to `.mp3`. |
| `npm run sync-data` fails with `FileNotFoundError` | `./audio/albums/<slug>/album.json` is gitignored and absent in a fresh clone | Run `scripts/build_albums.py` (with source zip) before `npm run sync-data`, or edit `public/data/` directly. |
| Xcode signing fails on CarPlay entitlement | `QIRAAH_CARPLAY_ENTITLEMENTS` points to `App/CarPlay.entitlements` without an Apple-approved CarPlay provisioning profile | Leave `QIRAAH_CARPLAY_ENTITLEMENTS` empty for standard builds, or use a team/profile with `com.apple.developer.carplay-audio`. |
| `/privacy` or `/support` serves the SPA on `npm start` | `server.mjs` does not auto-append `index.html` for directory paths | Request `/privacy/index.html` or `/support/index.html` locally, or test on Vercel. |
