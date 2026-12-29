# Frontend Architecture

## 1. Stack & Entry Points

- **Framework & Tooling:** React `19.1.0`, React DOM `19.1.0`, TypeScript `5.8.3` (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`), Vite `6.3.5`, Tailwind CSS `4.1.4` (`@tailwindcss/vite`), `lucide-react` `0.511.0`, `motion` `15.0.3` (Framer Motion).
- **Boot Chain:**
  1. `index.html`: Pins Tailwind cascade layers (`@layer theme, base, components, utilities`), runs a synchronous pre-paint theme script (`localStorage['qiraah-theme']`, default `'light'`), renders the static `#000000` splash cover with `/splash-logo.png`, and loads Google Fonts (`Amiri`, `Noto Naskh Arabic`).
  2. `src/main.tsx`: Sets native iOS `StatusBar` to `Style.Dark` (light glyphs over black launch cover), wraps `<App />` in `AppErrorBoundary`, and mounts to `#root`.
  3. `src/App.tsx`: Composes `ThemeProvider` → `MotionConfig reducedMotion="user"` → `PlayerProvider` → `DownloadsProvider` → `AppShell`.

---

## 2. Client-Side Hash Routing

`AppShell` (`src/App.tsx`) parses `window.location.hash` via `parseHashRoute()`:

| Hash | Tab (`NavTab`) | View Component | Mounting Behavior |
| --- | --- | --- | --- |
| `#/` (default) | `home` | `HomeView (mode="home")` | Always mounted, toggled via CSS `block` / `hidden` |
| `#/browse` | `browse` | `HomeView (mode="browse")` | Always mounted, toggled via CSS `block` / `hidden` |
| `#/library` | `library` | `LibraryView` | Always mounted, toggled via CSS `block` / `hidden` |
| `#/search` | `search` | `SearchView` | Mounted conditionally |
| `#/album/:slug` | `album` | `AlbumView` | Mounted conditionally |

- **Why primary tabs stay mounted:** Keeping `home`, `browse`, and `library` mounted with `block`/`hidden` guarantees 0ms paint and prevents iOS `WKWebView` black tile eviction on tab switches.
- **Desktop Reading View:** Toggling `isLyricsOpen` (`L` key or `Read` button) replaces the main scroll pane with full-pane `<SyncedLyrics />`. On mobile, reading opens inside `NowPlayingModal` (`nowPlayingTab === 'lyrics'`).

---

## 3. State Management (React Contexts)

| Context | File | Responsibilities |
| --- | --- | --- |
| `ThemeContext` | `src/context/ThemeContext.tsx` | `'light' \| 'dark'` (defaults to `'light'`), persists to `qiraah-theme`, updates `data-theme`, `.dark`/`.light`, `colorScheme`, `<meta name="theme-color">`; `AppShell` mirrors theme to iOS via `playbackBridge.setAppearance`. |
| `PlayerContext` | `src/context/PlayerContext.tsx` | Queue (`QueueTrack[]`), `currentIndex`, `isPlaying`, `isBuffering`, `playbackStage` (`arabic` \| `urdu` \| `footnote`), `translationMode` (`off` \| `urdu` \| `urdu_footnotes`, default `'urdu'`), independent `arabicPlaybackRate` & `urduPlaybackRate` (`0.75x–2.5x` in `0.25x` steps), `repeatMode` (`off` \| `chapter` \| `verse`), `shuffle`, `volume`/`isMuted`, favorites, liked verses, recent chapters, modal/drawer/lyrics UI flags, audio error banner. |
| `PlaybackTimeContext` | `src/context/PlayerContext.tsx` | Split high-frequency context (`usePlaybackTime()`) emitting `currentTime`, `duration`, `trimStartSec`, `trimEndSec` at ~30fps so track lists and chrome do not re-render during playback. |
| `DownloadsContext` | `src/context/DownloadsContext.tsx` | iOS-only (`Capacitor.getPlatform() === 'ios' && isPluginAvailable('PlaybackBridge')`). Manages offline chapter (`album:<slug>`) and Liked Verses (`liked`) download jobs via `PlaybackBridge` (`downloadProgress` events). A verse counts as downloaded only when both `arabic` and `urdu` files are stored. |

---

## 4. Web Audio Engine & Prefetch Pipeline

On web/desktop (`!isNativeIosAudioEnabled()`), `PlayerContext.tsx` manages playback directly:

- **Triple `HTMLAudioElement` Pool:** `primaryAudio`, `standbyAudio` (primed with the immediate next clip), and `dspAudio` (wired to a persistent `AudioContext`).
- **WebAudio Anti-Crackle DSP:** `dspAudio` → `BiquadFilterNode` (`highshelf`: `9.5 kHz, -1 dB` for Arabic; `8 kHz, -3 dB` for Urdu/Footnote) → `DynamicsCompressorNode` (`threshold: -6 dB`, `knee: 12`, `ratio: 8`, `attack: 2ms`, `release: 60ms`). Strictly gated by `isWebAudioDspSafeUrl()` (allows only `blob:` and same-origin static URLs; excludes `/api/r2-audio` and cross-origin streams so CORS never mutes audio).
- **Blob Prefetch Cache (`src/utils/audioPrefetch.ts`):** LRU cache (max `8` entries, `45m` TTL) for same-origin and `everyayah.com` Arabic clips, with object-URL pinning (`pinAudioObjectUrl`/`unpinAudioObjectUrl`) so active playback blobs are never revoked mid-verse.
- **Footnote Resolution & Pure-TS WAV Cleaning (`src/utils/cleanWav.ts`):**
  - Calls `/api/r2-audio?edition=footnote&surah=S&ayah=A&format=json` (cached `15m` positive / `90s` negative in `footnoteMetaCache`).
  - For `.wav` with `needsWavClean: true`, fetches the `ArrayBuffer` and runs `cleanGeminiWavBuffer()` (strips double-RIFF header + trailing C2PA/SynthID bytes, runs 1-pass adaptive impulse de-clicker + `-1.5 dBFS` soft-knee limiter + 5ms linear fade-in/out) into a local `blob:` URL.
  - If cross-origin `fetch()` fails due to missing R2 CORS headers, caches the origin in `blockedCorsOrigins` and falls back to the presigned URL with `trimStartSec`/`trimEndSec` early-cutoff and a 40ms `requestAnimationFrame` volume micro-fade-in.
- **Arabic Local-to-Remote Fallback:** `resolveAudioUrl()` (`src/utils/format.ts`) starts with `/audio/...` on web (or `VITE_AUDIO_BASE_URL` if configured), and flips `useRemoteFallbackRef` to `track.remoteUrl` (`everyayah.com`) on the first load error.
- **OS Media Session & Shortcuts:** Sets `navigator.mediaSession` metadata (generated SVG artwork from `getMediaArtworkUrl()` in `src/utils/artwork.ts`), position state, and transport handlers. Desktop keyboard shortcuts: `Space` (play/pause), `ArrowLeft`/`ArrowRight` (±5s), `Shift+ArrowLeft/Right` (prev/next), `M` (mute), `L` (toggle Read view).

---

## 5. Live Synced Reading & Karaoke (`SyncedLyrics.tsx`, `urduKaraoke.ts`)

- **Render Isolation:** `ActiveLyricsVerseCard` subscribes to `usePlaybackTime()`, while all other verses render via `React.memo` `InactiveLyricsVerseCard` (zero re-renders at 30fps). `LiveActiveArabicVerse` (in `AlbumView`) and `LiveCompactVersePreview` (in `NowPlayingModal`) also subscribe independently.
- **Arabic Sync (`resolveActiveWordFromSegments`):** Uses QDC millisecond segments (`[wordIdx1Based, startMs, endMs]`) with a `+45ms` onset lead-in; detects repeated phrases and highlights them in amber (`text-amber-600`).
- **Urdu & Footnote Sync (`src/utils/urduKaraoke.ts`):**
  - Tokenizes text into paragraphs and weighted spoken spans (`parseUrduKaraokeDocument`, LRU cache of 128 docs), handling glued Urdu full-stops (`ہے۔جب`), diacritized Arabic quotations (`1.35x` weight + post-quote pause), Muqatta'at, honorific glyphs (`ؐ`, `ﷺ`, `ؓ`, `ؑ`, `ؒ`), and spoken digits.
  - For `footnote` stage: checks `isFootnoteTimingCompatible()` (rejects if live audio duration differs from `fd` by more than `max(1.0s, 3%)`). When compatible, resolves active word in $O(\log K + \log N)$ via piecewise binary search over `fa` anchors; otherwise falls back to the calibrated parametric model (`1.26s` `"حاشیہ"` intro offset + prosodic tempo ramp).
- **Reading UX:** Independent `Arabic` / `Urdu` / `Footnotes` layer filter pills (auto-synced when `translationMode` changes, manually overridable), S/M/L/XL font scale (`qiraah:lyricsFontSize:v1`), and auto-scroll lock that releases on user wheel/touch scroll with a floating `"Sync to Verse"` button.

---

## 6. Styling & Component Inventory

- **Design Tokens (`src/index.css`):** Tailwind v4 `@theme` maps semantic utilities (`bg-app-bg`, `text-label`, `text-label-2`, `text-accent`, `bg-fill`, `bg-grouped`, `border-separator`) to CSS custom properties for Light (`#f5f7fb` bg, `#0066cc` Apple Blue) and Dark (`#000000` bg, `#0a84ff` Apple Blue).
- **GPU-Composited Glass:** `.glass-dock`, `.glass-panel`, `.liquid`, `.glass-nav-shell`, `.seg-track`/`.seg-pill` use CSS `backdrop-filter` and `translate3d` transforms — zero WebGL overhead. (`src/components/liquid-glass/` is an unused legacy directory; see [legacy_quirks.md](legacy_quirks.md).)
- **Key Components (`src/components/`):**
  - **Views:** `HomeView.tsx` (Top Picks, Recents, Frequently Recited, Short, All 114; Browse filter/sort/grid-list), `AlbumView.tsx` (chapter hero, sticky IntersectionObserver header, verse filter, memoized `VerseRow`), `LibraryView.tsx` (Saved Chapters, Liked Verses, iOS Downloaded, Recently Played + Privacy/Support link), `SearchView.tsx` (Surah name/number/meaning + direct `surah:ayah` jump like `2:255`).
  - **Player Chrome:** `PlayerBar.tsx` (mobile floating glass capsule with horizontal swipe next/prev + desktop 176px console), `NowPlayingModal.tsx` (full-screen sheet with artwork spring scale, swipe-down dismiss, artwork swipe next/prev, Player/Read/Playlist tabs, bottom `[Arabic speed] [Urdu] [Footnotes] [Urdu speed]` toolbar), `QueueDrawer.tsx` (desktop Up Next drawer), `Scrubber.tsx`, `AudioModeControl.tsx` (`AudioModePicker` popover).
  - **Navigation & Primitives:** `Sidebar.tsx` (desktop left rail + 114-chapter quick filter), `MobileNav.tsx` (floating glass dock + Search circle), `SegmentedTabs.tsx`, `AlbumArtwork.tsx` (SVG geometric octagram covers with 12 deterministic palettes from `src/utils/artwork.ts`), `AlbumCard.tsx`, `DownloadButton.tsx` (progress ring + 2-tap remove confirmation), `ThemeToggle.tsx`, `EqualizerBars.tsx`, `AppErrorBoundary.tsx`.
