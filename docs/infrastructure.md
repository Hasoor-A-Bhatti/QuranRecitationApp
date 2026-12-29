# Infrastructure & Environment Configuration

## 1. Hosting & Deployment Topology

| Layer | Provider / Runtime | Evidence & Details |
| --- | --- | --- |
| **Web App & Serverless API** | **Vercel** (`https://quran-translation-114.vercel.app`) | `vercel.json` SPA rewrites + `api/r2-audio.js` serverless function. Live URL is hardcoded as the default native API base in `src/utils/format.ts`, `ios/App/App/PlaybackBridge.swift`, `ios/App/App/NativeAudioPlayer.swift`, `src/components/LibraryView.tsx`, `public/privacy/index.html`, and `README.md`. |
| **Audio Object Storage** | **Cloudflare R2** (`playerma-audios`) | Private S3-compatible bucket accessed exclusively via server-side AWS SigV4 presigned URLs (`lib/r2Presign.mjs`). |
| **Arabic Recitation CDN** | **EveryAyah** (`everyayah.com`) | Public HTTPS MP3 delivery (`https://everyayah.com/data/Alafasy_128kbps/`). |
| **Fonts CDN** | **Google Fonts** | `Amiri` and `Noto Naskh Arabic` loaded via `<link>` in `index.html`. |
| **Standalone Self-Host Option** | **Node.js `22+` (`server.mjs`)** | `npm start` serves `dist/`, local `./audio/*`, and `/api/r2-audio` on `HOST:PORT` (default `0.0.0.0:3000`). |
| **Mobile Distribution** | **Apple App Store / TestFlight** | iOS target `com.minnatussamee.app` (Team `8CRSK3BBP6`), built locally via Xcode (`ios/App/App.xcodeproj`). |
| **Containers / K8s / IaC / CI** | **None** | No `Dockerfile`, `docker-compose`, Kubernetes manifests, Terraform/CDK, or `.github/workflows/` exist in the repo. |

---

## 2. Vercel Routing (`vercel.json`)

```json
{
  "rewrites": [
    {
      "source": "/((?!api/|assets/|data/|audio/|privacy(?:/|$)|support(?:/|$)|manifest\\.webmanifest|apple-touch-icon\\.png|icon-512\\.png).*)",
      "destination": "/index.html"
    }
  ]
}
```

- Preserves `/api/*` (Vercel serverless functions), static assets (`/assets/*`, `/data/*`, `/audio/*`), PWA icons/manifest, and standalone App Store HTML pages (`/privacy`, `/support`).
- Rewrites all other paths to `/index.html` for the React SPA.

---

## 3. Environment Variables & Build Settings

### 3.1 Server-Side Runtime Variables (`lib/r2Presign.mjs`, `server.mjs`)
Locally loaded from `.env.local` (gitignored) when not present in `process.env`.

| Variable | Required | Default | Purpose & Reference |
| --- | --- | --- | --- |
| `R2_ENDPOINT` | Yes (for Urdu/Footnotes) | — | Cloudflare R2 S3-compatible endpoint URL (`lib/r2Presign.mjs`) |
| `R2_BUCKET` | Yes (for Urdu/Footnotes) | — | R2 bucket name (e.g. `playerma-audios`, `lib/r2Presign.mjs`) |
| `R2_ACCESS_KEY_ID` | Yes (for Urdu/Footnotes) | — | R2 S3 access key ID (`lib/r2Presign.mjs`) |
| `R2_SECRET_ACCESS_KEY` | Yes (for Urdu/Footnotes) | — | R2 S3 secret access key (`lib/r2Presign.mjs`) |
| `R2_REGION` | No | `auto` | SigV4 credential scope region (`lib/r2Presign.mjs`) |
| `R2_FOOTNOTE_PREFIX` | No | `quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/<voice>` | Explicit R2 key prefix override for footnote audio (`lib/r2Presign.mjs`) |
| `R2_FOOTNOTE_VOICE` | No | `charon` | Footnote TTS voice (`charon` or `sadaltager`) when `R2_FOOTNOTE_PREFIX` is unset (`lib/r2Presign.mjs`) |
| `R2_FOOTNOTE_CLEANED` | No | unset (`false`) | Set to `1` once R2 footnote files are permanently re-encoded cleanly; disables client WAV cleaning (`needsWavClean: false`) and sets `trimStartSec`/`trimEndSec` to `0` (`lib/r2Presign.mjs`) |
| `PORT` | No | `3000` | Listening port for standalone `server.mjs` |
| `HOST` | No | `0.0.0.0` | Bind address for standalone `server.mjs` |

### 3.2 Client Build-Time Variables (Vite — `src/vite-env.d.ts`, `src/utils/format.ts`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | No | `""` on web; `https://quran-translation-114.vercel.app` on native Capacitor | Base origin prepended to `/api/r2-audio` requests |
| `VITE_AUDIO_BASE_URL` | No | unset | Optional custom CDN/origin override for Arabic audio files (`{base}/albums/<slug>/<fn>`) |

### 3.3 Offline Python & Xcode Build Settings

| Setting | Scope | Default | Purpose |
| --- | --- | --- | --- |
| `ENHANCE_TOOLS` | `scripts/enhance_urdu_audio.py` | `~/.cache/qiraah-enhance` | Directory containing `ffmpeg`, `enhance-env`, `asr-env`, Resemble `model/enhancer_stage2`, and `whisper-turbo` |
| `QIRAAH_CARPLAY_ENTITLEMENTS` | Xcode (`ios/App/App.xcodeproj/project.pbxproj`) | unset (empty) | Value for `CODE_SIGN_ENTITLEMENTS`; leave unset for standard signing without CarPlay, or set to `App/CarPlay.entitlements` when building with Apple's CarPlay audio entitlement |
| `CAPACITOR_DEBUG` | Xcode (`ios/debug.xcconfig`) | `true` (Debug) | Injected into `Info.plist` for Capacitor debug mode |

---

## 4. External Infra Items Requiring Verification

- `[NEEDS VERIFICATION]` **Vercel Dashboard Settings:** Confirm which git branch triggers production deploys (`main` vs `release/minnatus-samee-ios`), the configured Node.js runtime version, and serverless function region/timeout.
- `[NEEDS VERIFICATION]` **Production Vercel Env Vars:** Confirm whether `R2_FOOTNOTE_CLEANED`, `R2_FOOTNOTE_PREFIX`, or `R2_FOOTNOTE_VOICE` are currently set in Vercel production/preview environments.
- `[NEEDS VERIFICATION]` **Cloudflare R2 Live Bucket State:** Confirm current count of `.mp3` vs `.wav` footnotes in `playerma-audios`, bucket CORS policy, and any Cloudflare/Vercel rate-limiting rules.
