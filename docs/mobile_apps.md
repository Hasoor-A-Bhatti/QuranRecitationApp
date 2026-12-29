# Mobile App Architecture (iOS & CarPlay)

## 1. Platform Scope & Build Configuration

- **Supported Mobile Platform:** **iOS only** (no Android platform directory exists).
- **Wrapper:** Capacitor `8.6.3` (`@capacitor/core`, `@capacitor/ios`, `@capacitor/splash-screen` `8.0.2`, `@capacitor/status-bar` `8.0.4`).
- **Dependency Manager:** **Swift Package Manager (SwiftPM)** via `ios/App/CapApp-SPM/Package.swift` (auto-managed by `npx cap sync ios` — **do not edit manually**). There is **no CocoaPods / `Podfile`**.
- **Capacitor Config (`capacitor.config.ts`):**
  - `appId`: `com.minnatussamee.app`
  - `appName`: `Minnatus Samee`
  - `webDir`: `dist` (synced into gitignored `ios/App/App/public/`)
  - `ios`: `contentInset: 'never'`, `backgroundColor: '#f5f7fb'`, `allowsLinkPreview: false`
  - `plugins.StatusBar`: `style: 'LIGHT'`, `overlaysWebView: true`
  - `plugins.SplashScreen`: `launchShowDuration: 3000`, `launchAutoHide: false`, `backgroundColor: '#000000'`, `showSpinner: false`
- **Xcode Build Settings (`ios/App/App.xcodeproj/project.pbxproj`):**
  - `PRODUCT_BUNDLE_IDENTIFIER = com.minnatussamee.app`
  - `DEVELOPMENT_TEAM = 8CRSK3BBP6`
  - `IPHONEOS_DEPLOYMENT_TARGET = 15.0`
  - `TARGETED_DEVICE_FAMILY = 1` (iPhone)
  - `MARKETING_VERSION = 1.0`, `CURRENT_PROJECT_VERSION = 2`
  - `SWIFT_VERSION = 5.0`
  - `CODE_SIGN_ENTITLEMENTS = "$(QIRAAH_CARPLAY_ENTITLEMENTS)"`
- **Info.plist (`ios/App/App/Info.plist`):**
  - `UIBackgroundModes`: `["audio"]`
  - `CADisableMinimumFrameDurationOnPhone`: `true` (enables 120Hz ProMotion)
  - `UIUserInterfaceStyle`: `Light`
  - `ITSAppUsesNonExemptEncryption`: `false`
  - Multi-scene manifest (`UIApplicationSupportsMultipleScenes: true`): Default `SceneDelegate` + CarPlay `CarPlaySceneDelegate`.

---

## 2. Native Swift Component Inventory (`ios/App/App/`)

| File | Role |
| --- | --- |
| `AppDelegate.swift` | Configures `AVAudioSession` on launch via `AudioSessionManager.configureCategory()`; routes scene sessions to `CarPlaySceneDelegate` (`.carTemplateApplication`) or `SceneDelegate`. |
| `SceneDelegate.swift` | Creates `UIWindow` with `#f5f7fb` light background, `.light` interface style, and `QiraahBridgeViewController` root; forwards URL/activity callbacks to `SceneDelegateProxy`. |
| `PlaybackBridge.swift` | Subclasses `CAPBridgeViewController` (`QiraahBridgeViewController`) to register `PlaybackBridge`, attach hidden `MPVolumeView`, link `CarPlayPlayer.shared.webView`, and sync Light/Dark backing colors. Exposes 15 JS methods and 4 native→JS events. |
| `NativeAudioPlayer.swift` | Core native playback engine (2,839 lines): `AVQueuePlayer`, `AudioSmoothTap` CoreAudio DSP, `AudioSessionManager`, `CleanFootnoteWavCache`, `FootnoteAvailabilityCache`, `AudioPrefetchCache`, hardware system volume sync, Lock Screen/Control Center controls, interruption/route recovery. |
| `OfflineStore.swift` | Concurrent offline audio downloader (Arabic + Urdu) backed by `Application Support/OfflineAudio/`. |
| `CarPlaySceneDelegate.swift` | Paginated 114-Surah `CPListTemplate` (up to 22 items/page with Previous/Next Surahs navigation) pushing `CPNowPlayingTemplate.shared`. |
| `CarPlayPlayer.swift` | Standalone `AVPlayer` for CarPlay (Arabic only) with clean handoff to/from `NativeAudioPlayer` and `WKWebView`. |
| `CarPlay.entitlements` | Declares `com.apple.developer.carplay-audio = true` (opt-in via `QIRAAH_CARPLAY_ENTITLEMENTS`). |
| `PrivacyInfo.xcprivacy` | Declares `NSPrivacyAccessedAPICategoryFileTimestamp` (`C617.1`). |

---

## 3. JS ↔ Native Bridge Contract (`PlaybackBridge.swift`)

### Methods Called from JS (`PlayerContext.tsx`, `DownloadsContext.tsx`, `App.tsx`)
- **Playback:** `preparePhonePlayback()`, `loadQueue(options)`, `play()`, `pause()`, `seek({ time })`, `next()`, `previous()`, `updateSettings(options)`, `getState()`
- **Appearance:** `setAppearance({ isDark })`
- **Offline Downloads:** `downloadVerses({ jobId, verses, includeTranslation, translationApiBase })`, `cancelDownload({ jobId })`, `removeVerses({ verses })`, `removeAllDownloads()`, `getOfflineState()`

### Events Emitted from Native → JS
- `playbackState`: Full state snapshot (`hasQueue`, `albumSlug`, `albumNumber`, `currentIndex`, `stage`, `isPlaying`, `isBuffering`, `currentTime`, `duration`, `trimStartSec`, `trimEndSec`, `audioError?`, `volume`, `muted`, `isSystemVolume`).
- `timeUpdate`: `{ currentTime, duration }` emitted every `33ms` (~30fps) while foregrounded (stopped automatically in background to save battery).
- `volumeChange`: `{ volume, muted, isSystemVolume }` synced with iPhone hardware volume buttons.
- `downloadProgress`: `{ jobId, completed, failed, total, state: 'running' | 'done' | 'cancelled' }`.

---

## 4. Deep Dive: `NativeAudioPlayer.swift`

1. **Real-Time CoreAudio Anti-Crackle DSP (`AudioSmoothTap`):**
   - Uses `MTAudioProcessingTap` (`kMTAudioProcessingTapCreationFlag_PostEffects`) with pre-allocated fixed buffers (`maxChannels = 8`), zero heap allocations, and zero locks in the audio render callback.
   - Signal chain per sample:
     1. Adaptive impulse de-clicker (slew limiter with smoothed difference envelope).
     2. 2nd-order high-shelf biquad (Direct Form II Transposed): `-1.5 dB @ 9.5 kHz` for `.recitation` (Arabic), `-4.0 dB @ 7.5 kHz` for `.speech` (Urdu/Footnote).
     3. Soft-knee headroom limiter (`-1.5 dBFS` ceiling = `0.84139514`).
   - Always attached via `AVMutableAudioMix` **before** starting playback or inserting a pre-queued successor into `AVQueuePlayer` (prevents `FigPlaybackBossGoQuiescent` collisions).
2. **Gapless `AVQueuePlayer` & EOF Stall Prevention:**
   - Dynamically switches `player.actionAtItemEnd` between `.advance` (when a pre-buffered next clip is queued) and `.pause` (when current item is alone in queue, e.g., before async footnote lookup or end of Surah) so `AVQueuePlayer` never empties `currentItem` to `nil`.
   - Advances across chapters (`1 → 114`) even while locked/backgrounded by reading bundled `public/data/albums.json` and `public/data/albums/<slug>.json` directly from `Bundle.main`.
3. **Audio Session, Interruptions & Route Changes:**
   - `AudioSessionManager` configures `.playback`, mode `.default`, policy `.longFormAudio` (explicitly avoiding `.spokenAudio` so Google Maps/Waze duck playback instead of issuing a hard pause).
   - Pauses on external output disconnect (`headphones`, `bluetoothA2DP/HFP/LE`, `carAudio`, `usbAudio`, `airPlay` → built-in speaker); auto-resumes on transient HFP→A2DP route switches and recoverable interruptions; recovers cleanly from `mediaServicesWereResetNotification`.
   - Uses `UIApplication.beginBackgroundTask(withName: "QiraahAudioTransition")` across background clip transitions.
4. **Hardware System Volume Sync (`#if !targetEnvironment(simulator)`):**
   - Attaches a hidden `MPVolumeView` (`alpha = 0.01`) to `QiraahBridgeViewController.view` and observes `AVAudioSession.sharedInstance().outputVolume` via KVO.
   - Keeps `AVQueuePlayer.volume = 1.0` to prevent double-attenuation, throttles slider writes (`40ms` min interval), and suppresses echo (`220ms`) during in-app slider drags.
5. **Lock Screen & Control Center:**
   - Populates `MPNowPlayingInfoCenter` (title with `(Urdu)` / `(Footnote)` suffix, artist, album, duration, elapsed, rate, bundled `public/icon-512.png` artwork).
   - Disables `skipForwardCommand` / `skipBackwardCommand` so Lock Screen and steering-wheel controls display Next/Previous Verse buttons; enables `changePlaybackPositionCommand` scrubbing.
6. **On-Device Caches:**
   - `AudioPrefetchCache`: `Caches/QiraahPrefetch/{edition}_{SSS}_{VVV}.mp3` (LRU max `24` files), prefetches 2 clips ahead.
   - `CleanFootnoteWavCache`: `Caches/cleaned-footnotes/{SSS}_{VVV}.wav` (LRU max `5` files), strips double-RIFF + C2PA and applies impulse de-clicker + `-1.5 dBFS` limiter + 5ms fades via `URLSession` (no CORS restrictions).
   - `FootnoteAvailabilityCache`: Caches `/api/r2-audio?edition=footnote&format=json` responses (`15m` positive, `90s` negative, `15s` error).

---

## 5. Offline Storage (`OfflineStore.swift`) & CarPlay

- **Offline Storage:**
  - Path: `Application Support/OfflineAudio/{arabic,urdu}/{SSS}/{VVV}.mp3` (`isExcludedFromBackup = true`).
  - Downloads up to `4` files concurrently with `3` retry attempts (`0.7s`, `1.4s` backoff), `UIBackgroundTaskIdentifier` (`offline-<jobId>`), and JSON-error rejection.
  - Both `NativeAudioPlayer` and `CarPlayPlayer` check `OfflineStore.shared.localURL(...)` before streaming.
  - **Limitation:** Footnote audio is **not** downloaded by `OfflineStore`; footnotes require network connectivity.
- **CarPlay (`CarPlaySceneDelegate.swift`, `CarPlayPlayer.swift`):**
  - Displays all 114 Surahs from bundled `public/data/albums.json` in paginated `CPListTemplate` pages.
  - Plays **Arabic recitation only** via a dedicated `AVPlayer` (checking `OfflineStore` Arabic first, then EveryAyah `remoteUrl`).
  - Coordinates handoff cleanly: `CarPlayPlayer.playSurah()` calls `NativeAudioPlayer.shared.yieldToCarPlay()` and suspends `WKWebView` media; `NativeAudioPlayer.loadQueue()`/`play()` calls `CarPlayPlayer.shared.handOffToPhone()`.

---

## 6. Open iOS Verification Items

- `[NEEDS VERIFICATION]` **CarPlay Entitlement Provisioning:** Confirm whether Apple has approved `com.apple.developer.carplay-audio` for `com.minnatussamee.app` on Team `8CRSK3BBP6` and whether release archives set `QIRAAH_CARPLAY_ENTITLEMENTS=App/CarPlay.entitlements`.
- `[NEEDS VERIFICATION]` **iPad Support Metadata:** `project.pbxproj` sets `TARGETED_DEVICE_FAMILY = 1` (iPhone-only), whereas `Info.plist` retains `UISupportedInterfaceOrientations~ipad` and `README.md` mentions iPad support conditionally. Confirm active App Store Connect device target settings.
