# AGENTS.md — Minnatus Samee (`minnatus-samee`)

> **Brand:** Minnatus Samee — Noble Quran Audio Player (`com.minnatussamee.app`)  
> **Repo / Package:** `minnatus-samee` / `quran-recitation-player` (Node ESM, single package)  
> **Live API & Web Host:** `https://quran-translation-114.vercel.app`

Minnatus Samee is a verse-by-verse Noble Quran audio player covering all 114 chapters (**6,348 verses** recited by Mishary Rashid Alafasy at 128 kbps) with sequential **Arabic → Urdu translation → Tafseer-e-Sagheer footnote** playback, live word-synced karaoke, offline iOS downloads, and Apple CarPlay support. It ships as a React 19 + Vite + Tailwind CSS v4 web/PWA app, a Capacitor 8 native iOS app (SwiftPM, no CocoaPods), and a zero-dependency Node/Vercel Cloudflare R2 presigning API.

---

## Repository Map

| Path | Role | Deep Reference |
| --- | --- | --- |
| `src/` | React 19 + TypeScript SPA, playback/download/theme contexts, live karaoke, UI components | [docs/frontend.md](docs/frontend.md) |
| `lib/r2Presign.mjs` | Shared zero-dependency AWS SigV4 R2 presigning & `/api/r2-audio` HTTP handler | [docs/backend.md](docs/backend.md) |
| `api/r2-audio.js` | Vercel serverless entrypoint wrapping `lib/r2Presign.mjs` | [docs/backend.md](docs/backend.md) |
| `vite.config.ts` | Vite dev/preview config + local `/api/r2-audio` & byte-range `/audio/*` middleware | [docs/backend.md](docs/backend.md) |
| `server.mjs` | Standalone Node HTTP server (`dist/`, `/audio/*`, `/api/r2-audio`) | [docs/backend.md](docs/backend.md) |
| `ios/` | Capacitor 8 native iOS project (SwiftPM, `NativeAudioPlayer`, `OfflineStore`, CarPlay) | [docs/mobile_apps.md](docs/mobile_apps.md) |
| `public/data/` | Runtime static JSON: `albums.json`, 114 `albums/*.json`, 114 `tafsir/*.json` | [docs/database.md](docs/database.md) |
| `public/privacy/`, `public/support/` | Standalone static HTML pages for App Store privacy policy & support | [docs/auth.md](docs/auth.md) |
| `data/` | Source JSON (`quran-uthmani.json`, `alafasy-segments.json`, `albums.json`) & legacy allowlist | [docs/database.md](docs/database.md) |
| `scripts/` | Offline Python 3 data, Whisper+RMS alignment, audio restoration & R2 inspection scripts | [docs/audio_ml_pipelines.md](docs/audio_ml_pipelines.md) |
| `resources/` | Source icon/splash imagery (`icon.png`, `splash.png`) | [docs/legacy_quirks.md](docs/legacy_quirks.md) |

Additional docs: [docs/architecture.md](docs/architecture.md) · [docs/infrastructure.md](docs/infrastructure.md) · [docs/operations.md](docs/operations.md) · [docs/APP_STORE.md](docs/APP_STORE.md) · [docs/legacy_quirks.md](docs/legacy_quirks.md)

---

## Exact Commands

Requires **Node `22+`**, `npm` (`package-lock.json`), and Xcode (for iOS). No CocoaPods (`ios/App/Podfile` does not exist).

```bash
# Install JS dependencies
npm install

# Local development server (Vite on 0.0.0.0:5173 with /api/r2-audio & /audio/* middleware)
npm run dev

# Typecheck only (tsconfig.json has strict: true, noEmit: true)
npx tsc -b

# Typecheck + production web bundle (outputs to dist/)
npm run build

# Preview built bundle (Vite preview on 0.0.0.0:4173 with middleware)
npm run preview

# Run standalone Node HTTP server (requires dist/; default HOST=0.0.0.0, PORT=3000)
npm start

# Sync album JSON manifests from gitignored ./audio/albums/*/album.json into public/data/
npm run sync-data

# iOS Capacitor workflows (build -> sync dist/ & public/data/ into ios/App/App/public)
npm run ios:sync
npm run ios:open
npm run ios:run
```

- **Lint / Format:** None configured (no ESLint, Prettier, or git hooks).
- **Automated Tests:** None configured (no Vitest, Jest, Playwright, or XCTest suite).

---

## Core Architectural Rules & Invariants

1. **6,348-Verse Bismillah = Verse 1 Invariant:** Surahs `2–8` and `10–114` prepend Bismillah (`SSS000.mp3`) as Verse 1 (`ayah: 1`, `verseKey: "{s}:1"`), shifting subsequent verses by `+1` (Surahs `1` and `9` are unshifted; total is `6,348` instead of `6,236`). Never break alignment across `SURAH_VERSE_COUNTS` in `lib/r2Presign.mjs`, `public/data/albums/*.json`, `public/data/tafsir/*.json`, and Cloudflare R2 object keys.
2. **Single R2 Handler Across 3 Runtimes:** All `/api/r2-audio` logic lives in `lib/r2Presign.mjs` and is shared by `api/r2-audio.js` (Vercel), `vite.config.ts` (dev/preview), and `server.mjs` (standalone). Keep `lib/r2Presign.mjs` strictly zero-dependency (Node built-ins only).
3. **Dual Playback Engine Parity:** Web playback runs in `src/context/PlayerContext.tsx` (triple `HTMLAudioElement` + WebAudio DSP); iOS playback runs natively in `ios/App/App/NativeAudioPlayer.swift` (`AVQueuePlayer` + `MTAudioProcessingTap` CoreAudio DSP) via `ios/App/App/PlaybackBridge.swift`. Changes to playback stages (`arabic` → `urdu` → `footnote`), speeds, repeat/shuffle, footnote trimming, or Gemini WAV cleaning (`src/utils/cleanWav.ts` ↔ `CleanFootnoteWavCache` in `NativeAudioPlayer.swift`) must stay in sync.
4. **Karaoke Tokenizer Bit-for-Bit Parity:** `src/utils/urduKaraoke.ts` and `parse_footnote_words()` in `scripts/align_footnote_timestamps.py` must produce identical 0-based word indices. Altering tokenization invalidates the precomputed `fa` anchors in `public/data/tafsir/{001,002,003}.json`.
5. **High-Frequency Time Isolation:** Keep 30fps `currentTime`/`duration` updates isolated in `PlaybackTimeContext` (`usePlaybackTime()`). Only leaf components (`Scrubber`, `MiniProgress`, `LiveActiveArabicVerse`, `LiveCompactVersePreview`, `ActiveLyricsVerseCard`) should subscribe — never expose `currentTime` on `PlayerContext`.

---

## Do Not Touch & Legacy Boundaries

- **`ios/App/CapApp-SPM/Package.swift`:** Auto-managed by `npx cap sync ios` (`DO NOT MODIFY THIS FILE`).
- **Legacy `qiraah` persistence keys:** `localStorage` keys (`qiraah-theme`, `qiraah:prefs:v1`, `qiraah:favoriteChapters:v1`, `qiraah:likedVerses:v1`, `qiraah:recentChapters:v1`, `qiraah:lastPlayed:v1`, `qiraah:lyricsFontSize:v1`) must **not** be renamed without a migration path.
- **`scripts/generate_ios_assets.py`:** **DO NOT RUN** for current releases — it generates the legacy emerald-green Qira'ah icon and `#eef2f7` light splash and will overwrite the committed black-and-gold Minnatus Samee branding.
- **`src/components/liquid-glass/` & `@ui-sdk/{core,react}`:** Unused legacy WebGL2 UI kit (0 imports from app code, replaced by CSS glass & `SegmentedTabs` for iOS WKWebView 60/120fps performance), but still type-checked by `tsc -b`. Do not import into UI and do not delete without explicit approval.
- **`data/urduTafseerSagheerVerified.mjs`:** Unreferenced legacy hardcoded allowlist superseded by live R2 `HEAD` checks.

---

## Common Gotchas & Verification Expectations

- **iOS WKWebView Black Tile Eviction:** Keep `HomeView` (`home`, `browse`) and `LibraryView` mounted with CSS `block`/`hidden` in `src/App.tsx`, and do **not** add `content-visibility: auto` to `.verse-row-cv` in `src/index.css`.
- **WebAudio CORS Silence Guard:** Never route `/api/r2-audio` (302 redirect to R2) or non-CORS remote streams through `AudioContext.createMediaElementSource()` — always preserve the `isWebAudioDspSafeUrl` guard in `src/context/PlayerContext.tsx`.
- **Gemini 3.8 Flash TTS WAV Defect (`MLS-053`):** Uncleaned R2 `.wav` footnotes contain a double-wrapped 44-byte inner RIFF header pop and a trailing ~7,716-byte C2PA/SynthID static burst. Cleaned in-app by `src/utils/cleanWav.ts` (web) and `CleanFootnoteWavCache` (iOS), with a server-provided fallback trim window (`0.08s` start / `0.24s` end) controlled by `R2_FOOTNOTE_CLEANED=1`.
- **`npm run sync-data` Prerequisite:** Fails in a fresh clone because `./audio/` is gitignored and must be populated via `scripts/build_albums.py` first.
- **Verification Expectations:** After TypeScript/React changes, run `npx tsc -b` and `npm run build` (requires `npm install` first). After web or Swift changes affecting iOS, run `npm run ios:sync` and verify in Xcode across Light/Dark themes and all 3 audio modes (`Arabic`, `Urdu`, `Urdu + Notes`).

---

## Deploying a New iOS Version

1. **Verify & commit:** Run `npx tsc -b && npm run build`, then commit and push to `main` (pushes do **not** auto-trigger Xcode Cloud).
2. **Bump version only for a new release:** For a new App Store version (e.g., `1.0` → `1.1`), update `MARKETING_VERSION` in `ios/App/App.xcodeproj/project.pbxproj`. Do **not** manually bump `CURRENT_PROJECT_VERSION` — Xcode Cloud auto-increments build numbers.
3. **Trigger TestFlight build:** Run `gh workflow run ios-testflight.yml -R zaindaniyal/minnatus-samee -f ref=main` (triggers Xcode Cloud `TestFlight Release`, workflow ID `7A8D9B0B-1826-4377-8F08-2CEDBA3C8299`, runs `ios/App/ci_scripts/ci_post_clone.sh`, archives, and uploads to TestFlight).
4. **Promote to App Store:** After testing the build in TestFlight, select it in App Store Connect (`App ID 6853298680`) and submit for App Review. Full guide: [docs/APP_STORE.md](docs/APP_STORE.md).
