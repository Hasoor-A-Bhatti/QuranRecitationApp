# System Architecture

## 1. System Context

**Minnatus Samee** (`com.minnatussamee.app`, repository `minnatus-samee`) is a privacy-first, account-free Noble Quran audio player for Web/PWA, iOS (iPhone via Capacitor 8), and Apple CarPlay.

- **Catalog:** All 114 Surahs (**6,348 verses** including Bismillah as Verse 1 for Surahs 2–8 and 10–114), recited by **Mishary Rashid Alafasy** (128 kbps).
- **Audio Modes (`TranslationMode`):**
  1. `off` — Arabic recitation only.
  2. `urdu` — Sequential Arabic → clean legacy Urdu translation (`Tafseer-e-Sagheer`, all 6,348 verses).
  3. `urdu_footnotes` — Sequential Arabic → Urdu translation → Tafseer-e-Sagheer Urdu footnote commentary (Gemini 3.8 Flash TTS; silently skipped when absent).
- **Zero-Account Architecture:** No backend database, no user authentication, no analytics/telemetry SDKs. User library state (favorites, liked verses, recents, speeds, theme) lives strictly in on-device `localStorage`, and offline iOS audio lives in `Application Support/OfflineAudio/`.

---

## 2. High-Level Component Architecture

```mermaid
flowchart TD
    subgraph Client["Web Browser / iOS WKWebView (React 19 + Vite + Tailwind v4)"]
        App["App.tsx (Hash Router + Launch Cover)"]
        PlayerCtx["PlayerContext.tsx + PlaybackTimeContext"]
        DownloadsCtx["DownloadsContext.tsx"]
        ThemeCtx["ThemeContext.tsx"]
        Lyrics["SyncedLyrics.tsx + urduKaraoke.ts"]
        WebAudio["Web Audio Engine (3x HTMLAudioElement + WebAudio DSP + cleanWav.ts)"]
        CatalogSvc["catalogService.ts + tafsirData.ts"]
    end

    subgraph NativeIOS["Native iOS Layer (Capacitor 8 + SwiftPM)"]
        Bridge["PlaybackBridge.swift (QiraahBridgeViewController)"]
        NativePlayer["NativeAudioPlayer.swift (AVQueuePlayer + AudioSmoothTap DSP)"]
        Offline["OfflineStore.swift (Application Support/OfflineAudio)"]
        CarPlay["CarPlaySceneDelegate.swift + CarPlayPlayer.swift"]
    end

    subgraph Backend["HTTP / Serverless Layer (Zero-Dep Node ESM)"]
        VercelAPI["api/r2-audio.js (Vercel Serverless)"]
        ViteMW["vite.config.ts (Dev/Preview Middleware)"]
        NodeSrv["server.mjs (Standalone HTTP Server)"]
        R2Lib["lib/r2Presign.mjs (AWS SigV4 + HEAD Probe + Caches)"]
    end

    subgraph StaticAssets["Static Bundled Data (public/data/)"]
        AlbumsJSON["albums.json + 114 albums/*.json (Arabic + QDC Segments)"]
        TafsirJSON["114 tafsir/*.json (Urdu + Footnotes + fa/fd Anchors)"]
    end

    subgraph External["External Services & CDNs"]
        EveryAyah["EveryAyah CDN (Alafasy 128kbps MP3s)"]
        R2["Cloudflare R2 (playerma-audios bucket)"]
        GFonts["Google Fonts (Amiri + Noto Naskh Arabic)"]
    end

    App --> PlayerCtx
    App --> DownloadsCtx
    App --> ThemeCtx
    App --> Lyrics
    PlayerCtx --> CatalogSvc
    CatalogSvc --> AlbumsJSON
    Lyrics --> TafsirJSON

    PlayerCtx -- "Web / Desktop" --> WebAudio
    PlayerCtx -- "iOS Native" --> Bridge
    DownloadsCtx -- "iOS Native" --> Bridge

    Bridge --> NativePlayer
    Bridge --> Offline
    CarPlay <--> NativePlayer
    NativePlayer --> Offline
    CarPlay --> Offline

    VercelAPI --> R2Lib
    ViteMW --> R2Lib
    NodeSrv --> R2Lib

    WebAudio --> EveryAyah
    WebAudio --> R2Lib
    NativePlayer --> EveryAyah
    NativePlayer --> R2Lib
    Offline --> EveryAyah
    Offline --> R2Lib
    CarPlay --> EveryAyah

    R2Lib -- "Presigned 302 / JSON" --> R2
    App --> GFonts
```

---

## 3. Core Data & Playback Flows

### 3.1 Three-Stage Sequential Playback Flow

```mermaid
flowchart LR
    Start["Select Verse (surah, ayah)"] --> Arabic["Stage 1: Arabic (EveryAyah / Local / OfflineStore)"]
    Arabic -- "mode == off" --> NextCheck["Repeat Verse?"]
    Arabic -- "mode == urdu or urdu_footnotes" --> Urdu["Stage 2: Urdu (/api/r2-audio?edition=urdu -> R2 302 or OfflineStore)"]
    Urdu -- "mode == urdu" --> NextCheck
    Urdu -- "mode == urdu_footnotes" --> FnLookup["GET /api/r2-audio?edition=footnote&format=json"]
    FnLookup -- "available == false" --> NextCheck
    FnLookup -- "available == true (mp3 or cleaned wav)" --> Footnote["Stage 3: Footnote (Trim / WAV Clean + DSP)"]
    Footnote --> NextCheck
    NextCheck -- "repeatMode == verse" --> Arabic
    NextCheck -- "next verse in chapter" --> Start
    NextCheck -- "end of chapter (1..113)" --> NextChapter["Auto-load Chapter N+1"]
```

### 3.2 Cold Boot & Launch Cover Handoff
1. **iOS Native Launch:** `ios/App/App/Base.lproj/LaunchScreen.storyboard` renders the black-and-gold `Splash` image over `#000000`. `capacitor.config.ts` sets `SplashScreen.launchAutoHide: false`.
2. **Pre-Paint HTML:** `index.html` runs an inline script reading `localStorage['qiraah-theme']` (default `'light'`) to set `data-theme`, `colorScheme`, and `<meta name="theme-color">`, while `#root` renders a matching `#000000` cover with `/splash-logo.png`.
3. **Seamless Handoff:** `src/main.tsx` forces the native iOS StatusBar to light glyphs (`Style.Dark`) over the black cover. `AppShell` in `src/App.tsx` waits two `requestAnimationFrame` ticks (or 1.2s fallback) and calls `SplashScreen.hide({ fadeOutDuration: 0 })` so the WebView `.launch-cover` takes over pixel-for-pixel with zero flash.
4. **Catalog Ready:** Once `fetchCatalog()` resolves `/data/albums.json`, `.launch-cover` cross-fades out over 240ms (instant under `prefers-reduced-motion`), `StatusBar` updates to match the active theme, and `playbackBridge.setAppearance({ isDark })` updates the native `UIWindow` and `WKWebView` background colors.

### 3.3 Audio Delivery, WAV Cleaning & Anti-Crackle DSP
- **Arabic:** Web tries `/audio/albums/<slug>/<fn>` (or `VITE_AUDIO_BASE_URL`) and flips permanently to `remoteUrl` (`https://everyayah.com/data/Alafasy_128kbps/<fn>`) on first error. iOS checks `OfflineStore` → `AudioPrefetchCache` → `remoteUrl`.
- **Urdu Translation:** Resolved via `/api/r2-audio?edition=urdu&surah=S&ayah=A` (302 redirect to a 1-hour AWS SigV4 presigned Cloudflare R2 URL). iOS checks `OfflineStore` and `AudioPrefetchCache` first.
- **Tafseer-e-Sagheer Footnote:** Resolved via `/api/r2-audio?edition=footnote&surah=S&ayah=A&format=json`. Backend probes `.mp3` and `.wav` in parallel via R2 `HEAD`. If `.wav` with `needsWavClean: true`, both Web (`src/utils/cleanWav.ts`) and iOS (`CleanFootnoteWavCache` in `NativeAudioPlayer.swift`) download and strip the double-RIFF header + trailing C2PA/SynthID static burst (`MLS-053`), apply a 1-pass adaptive impulse de-clicker + `-1.5 dBFS` soft-knee limiter + 5ms fades, and play from a local `blob:` / `file://` URL. If web CORS blocks `fetch()`, `PlayerContext.tsx` remembers the origin and falls back to the presigned URL with `trimStartSec`/`trimEndSec` (`0.08s`/`0.24s`) and a 40ms micro-fade.
- **Real-Time DSP:** iOS attaches `AudioSmoothTap` (`MTAudioProcessingTap`) to every `AVPlayerItem`; Web routes CORS-safe same-origin/`blob:` URLs through `dspAudio` (`BiquadFilterNode` high-shelf + `DynamicsCompressorNode`).

### 3.4 Live Word-Synced Karaoke
- **Arabic:** Millisecond word segments `[wordIdx1Based, startMs, endMs]` embedded in `public/data/albums/*.json` (sourced offline from Quran.com QDC reciter 7). Detects repeated phrases and highlights them in amber.
- **Urdu & Unaligned Footnotes:** Parametric speech-weight timeline in `src/utils/urduKaraoke.ts` accounting for base letters, punctuation/paragraph pauses, spoken `"حاشیہ"` intro (`1.26s`), diacritized Arabic quotes, honorific glyphs, Muqatta'at, digits, and prosodic tempo ramp.
- **Aligned Footnotes (168 verses in Surahs 1–3):** Whisper + 10ms RMS silence-snapped anchors (`fa`, `fd`) in `public/data/tafsir/{001,002,003}.json` with automatic duration-mismatch fallback (`max(1.0s, 3%)`) to the parametric model.

---

## 4. External Integrations

| Integration | Scope | Endpoint / Resource | Used By |
| --- | --- | --- | --- |
| **EveryAyah CDN** | Runtime (Arabic MP3s) | `https://everyayah.com/data/Alafasy_128kbps/` | `PlayerContext.tsx`, `NativeAudioPlayer.swift`, `OfflineStore.swift`, `CarPlayPlayer.swift`, `scripts/build_albums.py`, `scripts/fetch_missing.py` |
| **Cloudflare R2** | Runtime (Urdu & Footnote audio) | `R2_ENDPOINT`, bucket `playerma-audios` (via SigV4) | `lib/r2Presign.mjs`, `scripts/inspect_r2.py`, `scripts/align_footnote_timestamps.py`, `scripts/enhance_urdu_audio.py` |
| **Vercel** | Production Web & API host | `https://quran-translation-114.vercel.app` | `api/r2-audio.js`, `vercel.json`, iOS `translationApiBase` default |
| **Google Fonts** | Runtime Web/WebView typography | `Amiri`, `Noto Naskh Arabic` | `index.html` |
| **Quran.com QDC API** | Offline build-time only | `https://api.qurancdn.com/api/qdc/audio/reciters/7/audio_files` | `scripts/fetch_alafasy_segments.py` |
| **Hugging Face** | Offline ML alignment only | `mlx-community/whisper-large-v3-turbo` | `scripts/align_footnote_timestamps.py` |
