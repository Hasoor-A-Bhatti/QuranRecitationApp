# Apple App Store & TestFlight Publishing Guide — Minnatus Samee

> **Living Document:** This guide explains how Apple iOS development, signing, TestFlight testing, cloud CI/CD, and App Store submission work in plain English — mapped specifically to **Minnatus Samee** (`minnatus-samee`). Sections marked `[TBD]` will be filled in as we complete the TestFlight and App Store Connect setup.

---

## 1. How Apple App Publishing Works (Plain-English Overview)

Unlike web hosting (such as Vercel, where pushing code makes a URL live in ~60 seconds), Apple strictly controls what can run on an iPhone:

1. **macOS + Xcode is required** to compile and package an iOS app (either locally on a Mac or on a cloud Mac server).
2. **Every build must be cryptographically signed** to prove it came from your registered Apple Developer Team.
3. **Apple reviews apps** before external users or the public can install them.

Because of this, every iOS app moves through **4 stages**:

| Stage | Who Can Install It? | How They Get It | Apple Review Needed? |
| --- | --- | --- | --- |
| **1. Local Dev** | Just you | Plugged-in iPhone or Mac Simulator via Xcode | No |
| **2. TestFlight (Internal)** | Your team (up to 100 people in App Store Connect) | Apple's free **TestFlight** app on iPhone (auto-notifies when ready) | **No** (~5–15 min automated processing) |
| **3. TestFlight (External Beta)** | Friends / beta testers (up to 10,000) | Email invite or public TestFlight link | Quick **Beta App Review** once per Version (~24 hrs) |
| **4. App Store (Public)** | Anyone in the world | Standard iOS App Store | Full **App Store Review** (~24–48 hrs) |

---

## 2. How Minnatus Samee Is Built for iOS

Minnatus Samee is a **Capacitor 8 hybrid iOS app** (a React/Vite web UI inside a native Swift shell with `NativeAudioPlayer`, `OfflineStore`, and `CarPlay`), using **Swift Package Manager (SwiftPM)** with **no CocoaPods (`Podfile` does not exist)**.

Turning the repo into an installable iOS build is always a **2-step pipeline**:

1. **Web Bundle & Capacitor Sync:**
   ```bash
   npm ci
   npm run build        # tsc -b && vite build -> dist/
   npx cap sync ios     # copies dist/ + public/data/ into gitignored ios/App/App/public/
   ```
   *(Shortcut in `package.json`: `npm run ios:sync` runs `npm run build && npx cap sync ios`.)*
2. **Xcode Archive & Sign:**
   Xcode compiles the Swift audio/offline/CarPlay code + SwiftPM Capacitor packages + the synced web bundle, signs it with your Apple Developer identity, and exports a signed `.ipa` archive for App Store Connect.

### Current Committed Repo & Live App Store Connect Settings

| Setting | Current Value | Source |
| --- | --- | --- |
| **App Name** | `Minnatus Samee` | `capacitor.config.ts`, `ios/App/App/Info.plist`, App Store Connect |
| **Bundle ID** | `com.minnatussamee.app` (Apple Resource ID `HP642L5R4P`) | `capacitor.config.ts`, `project.pbxproj`, App Store Connect |
| **App Store Connect App ID** | `6853298680` (SKU `MINNATUS-SAMEE-IOS`) | Verified live via App Store Connect API |
| **Apple Developer Team** | Zain / ML Sense (`8CRSK3BBP6`) | `ios/App/App.xcodeproj/project.pbxproj` |
| **iOS Deployment Target** | `15.0` | `ios/App/App.xcodeproj/project.pbxproj` |
| **Device Family** | `1` (iPhone-only) | `ios/App/App.xcodeproj/project.pbxproj` |
| **Version (`MARKETING_VERSION`)** | `1.0` (`PREPARE_FOR_SUBMISSION`, primary locale `en-GB`) | `project.pbxproj`, App Store Connect |
| **Existing TestFlight Builds** | Build `1`, Build `2`, & Build `4` (`VALID`; Build `4` built via Xcode Cloud and attached to v1.0 & `Mlsense Internal`) | Verified live via App Store Connect API |
| **TestFlight Beta Groups** | `Mlsense Internal` (Internal), `Private Beta` (External) | Verified live via App Store Connect API |
| **Export Encryption** | `ITSAppUsesNonExemptEncryption = false` | `ios/App/App/Info.plist` |
| **Privacy Manifest** | `NSPrivacyAccessedAPICategoryFileTimestamp` (`C617.1`) | `ios/App/App/PrivacyInfo.xcprivacy` |
| **CarPlay Entitlement** | **Not enabled** on `com.minnatussamee.app` → v1.0 ships with `QIRAAH_CARPLAY_ENTITLEMENTS` unset | Verified via Bundle ID capabilities (`["IN_APP_PURCHASE"]`) |
| **Live Web / API Host** | `https://quran-translation-114.vercel.app` | `src/utils/format.ts`, `ios/App/App/PlaybackBridge.swift` |
| **Privacy Policy URL** | `https://quran-translation-114.vercel.app/privacy` | `public/privacy/index.html` |
| **Support URL** | `https://quran-translation-114.vercel.app/support` *(set on App Store Version 1.0 `en-GB`)* | `public/support/index.html`, App Store Connect API |

---

## 3. The 4 Core Apple Concepts Demystified

1. **Apple Developer Program (\$99/year) & Two Apple Portals**
   - **developer.apple.com** — Manages Bundle IDs, signing certificates, provisioning profiles, and special capabilities (like CarPlay).
   - **appstoreconnect.apple.com** — Manages your app record, TestFlight testers/builds, screenshots, pricing, and App Store submissions.
2. **Bundle ID (`com.minnatussamee.app`)**
   - Your app's permanent unique identifier across Apple's ecosystem (like a domain name). Once created in App Store Connect, it never changes.
3. **Signing Certificate + Provisioning Profile + App Store Connect API Key**
   - **Distribution Certificate ("Passport"):** Cryptographically proves *"this build came from Team `8CRSK3BBP6`."*
   - **Provisioning Profile ("Visa"):** Apple's permission slip saying *"this certificate is allowed to distribute `com.minnatussamee.app` with these capabilities."*
   - **App Store Connect API Key (`.p8`):** A team-level API token (Key ID + Issuer ID + private key) that lets CI/CD upload builds or trigger Xcode Cloud workflows without needing an Apple ID password or 2FA prompt.
4. **Version vs. Build Number**
   - **Version** (`1.0`, `1.1`, `2.0`) = user-facing version on the App Store (`MARKETING_VERSION`).
   - **Build Number** (`1`, `2`, `3`, `4`…) = internal integer (`CURRENT_PROJECT_VERSION`).
   - **Strict Apple rule:** Every upload to TestFlight under the same Version *must* have a strictly higher Build Number than all previous uploads, or Apple rejects it. CI/CD auto-increments this on every run.

---

## 4. How TestFlight Works

1. A signed build is uploaded to **App Store Connect**.
2. Apple runs automated validation and processing (**~5–15 minutes**).
3. **Internal Testing** (team members added in App Store Connect, up to 100):
   - Available **immediately** after processing — **no Apple human review required**.
   - Every internal tester's iPhone receives a TestFlight push notification to install/update.
4. **External Testing** (outside testers via email or public link, up to 10,000):
   - The **first build** of a new Version (e.g., `1.0`) goes through a lightweight **Beta App Review (~24 hours)**.
   - Subsequent builds under the same Version usually go through quickly unless major changes are introduced.
5. Each TestFlight build automatically expires after **90 days**.

---

## 5. Cloud CI/CD Options (`workflow_dispatch` via `gh` CLI)

> **Important:** **Neither Xcode Cloud nor GitHub Actions depends on your personal Mac.** Both run 100% on cloud macOS servers. Your laptop can be closed or you can trigger builds from Linux, Windows, or a coding agent using `gh workflow run`.

Because we want a **manual-trigger (`workflow_dispatch` only)** workflow — triggered by a developer or coding agent via `gh` CLI rather than on every push — there are **three** clean ways to set this up:

| Option | Where It Builds | Trigger via `gh workflow run`? | Signing Management | Cost / Quotas |
| --- | --- | --- | --- | --- |
| **A. Pure GitHub Actions (`macos-latest`, `workflow_dispatch`)** | GitHub's cloud Mac runner | **Native** (`gh workflow run ios-testflight.yml`) | Requires storing Distribution Cert (`.p12`), Provisioning Profile, and App Store Connect API Key (`.p8`) in GitHub Secrets | Low usage since manual-only (~5–8 min/build; 10× Linux minute multiplier on private repos) |
| **B. Hybrid (`workflow_dispatch` on Linux → triggers Xcode Cloud via API)** | Apple's cloud Mac (Xcode Cloud) | **Yes** (`gh workflow run` runs a tiny Linux job that calls Apple's App Store Connect API to start & monitor the Xcode Cloud build) | **Zero cert/profile secrets** — Apple manages signing automatically! Only needs an App Store Connect API Key (`.p8`) in GitHub Secrets | **25 free cloud Mac hours/month** included with the \$99 Apple Developer Program + negligible Linux runner minutes |
| **C. Native Xcode Cloud Only** | Apple's cloud Mac (Xcode Cloud) | Via App Store Connect UI / Xcode (or manual API curl) | **Zero cert/profile secrets** — Apple manages signing automatically | **25 free cloud Mac hours/month** included with Apple Developer Program |

### Active Setup: Option B (Xcode Cloud + GitHub Actions `workflow_dispatch` Trigger)

Minnatus Samee uses **Option B** — Apple's **25 free Xcode Cloud Mac hours/month** (~185–300 builds/month, zero signing certificates/profiles in GitHub Secrets), triggered on demand by any developer or coding agent via `gh workflow run`:

- **Shared Xcode Scheme:** `ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme` (tells Xcode Cloud which target to archive).
- **Xcode Cloud Post-Clone Script:** `ios/App/ci_scripts/ci_post_clone.sh` (`chmod +x`, downloads the official SHA-256-verified Node.js `v22.18.0` macOS tarball — avoiding Homebrew dylib mismatches on Xcode Cloud — and runs `npm ci`, `npm run build`, and `npx cap sync ios` **before** SwiftPM resolves `CapApp-SPM` and before Xcode archives).
- **GitHub Actions Trigger:** `.github/workflows/ios-testflight.yml` (`workflow_dispatch` only — never runs on push; runs on a lightweight `ubuntu-latest` Linux runner, authenticates via the App Store Connect Team Key, triggers `POST /v1/ciBuildRuns`, polls until Xcode Cloud completes and App Store Connect marks the build `VALID`, and idempotently distributes it to the target TestFlight beta group via `beta_group` input, defaulting to `Mlsense Internal`).

#### GitHub Secrets & Repo Variable (`zaindaniyal/minnatus-samee`)
- **Secrets (already configured):** `ASC_ISSUER_ID`, `ASC_KEY_ID`, `ASC_PRIVATE_KEY`
- **Repo Variable (configured):** `XCODE_CLOUD_WORKFLOW_ID=7A8D9B0B-1826-4377-8F08-2CEDBA3C8299` (Xcode Cloud workflow `TestFlight Release`, Product ID `4563954a-645b-4e6d-9a49-eda5f830f649`)

#### Triggering a TestFlight Build via `gh` CLI (Human or Coding Agent)
```bash
# Trigger on main and wait for Xcode Cloud to finish (default)
gh workflow run ios-testflight.yml -f ref=main

# Watch the GitHub Actions run live
gh run watch

# Fire-and-forget without waiting in GitHub Actions
gh workflow run ios-testflight.yml -f ref=main -f wait=false
```

#### One-Time Setup on Account Holder's Mac (Zain — `ZAINULL ABIDDIN DANIYAL`, Team `8CRSK3BBP6`)
> **Why the Account Holder's Mac is needed once:** Zain's membership is an **Individual** Apple Developer account, so Apple shows a red `(x)` on *Certificates, Identifiers, & Profiles* for invited Admins and hides Xcode Cloud onboarding from their Xcode sessions. Once Zain links the repo and saves the workflow **once**, Zain's Mac is never needed again — anyone (or any coding agent) can trigger cloud builds via `gh workflow run`.

1. **Clone/pull the repo & sync iOS locally** *(Node `22+` required so Capacitor Swift packages resolve in Xcode)*:
   ```bash
   git clone https://github.com/zaindaniyal/minnatus-samee.git
   cd minnatus-samee
   # (or if already cloned: git pull origin main)
   npm ci && npm run ios:sync
   open ios/App/App.xcodeproj
   ```
2. **Confirm Zain's Account Holder session in Xcode:** Press `⌘,` → **Apple Accounts** → confirm `ZAINULL ABIDDIN DANIYAL` shows **Account Holder** (no red `(x)` on *Certificates, Identifiers, & Profiles*).
3. **Start Xcode Cloud wizard:** Wait ~15s for Swift packages to finish resolving, then in the top menu bar click **`Integrate` → `Create Workflow...`** (or press `⌘9` → **Cloud** tab → **Get Started**) → pick product **`App`** → click **Next**.
4. **Click `Edit Workflow` before saving:**
   - **Name:** `iOS TestFlight`
   - **Start Conditions:** Remove automatic **Branch Changes** so builds only run when triggered via `gh workflow run` (manual/API-only).
   - **Archive — iOS Action:** Scheme = **`App`**, Deployment Preparation = **`TestFlight and App Store`** *(so tested TestFlight builds can be promoted directly to the App Store without rebuilding)*.
   - **Post-Actions:** Click `+` → **TestFlight Internal Testing** → select **`Mlsense Internal`**.
   - Click **Save**.
5. **Grant GitHub access:** Click **Grant Access** → approve installing the **Apple Xcode Cloud** GitHub App on **`zaindaniyal/minnatus-samee`** → return to Xcode → click **Complete**.
6. **Set Next Build Number to `3`:** Open [App Store Connect → Xcode Cloud → Settings](https://appstoreconnect.apple.com/apps/6853298680/ci/settings) → **Build Number** → set **Next Build Number** to **`3`** (above existing Build `2`) → **Save**.

---

## 6. How App Store Submission Works

You **do not rebuild** a separate binary for the App Store. Once a TestFlight build passes your testing on iPhone, you promote that **exact same build** inside App Store Connect:

1. **Complete the one-time App Store listing in App Store Connect:**
   - App Name (`Minnatus Samee`), Subtitle, Description, Keywords, Category, Age Rating.
   - **Screenshots:** Required iPhone `6.9"` screenshots (iPad `13"` screenshots are only required if iPad support is enabled; currently `TARGETED_DEVICE_FAMILY = 1` = iPhone-only).
   - **Privacy Policy URL:** `https://quran-translation-114.vercel.app/privacy`
   - **Support URL:** `https://quran-translation-114.vercel.app/support`
   - **App Privacy Questionnaire:** Select **"Data Not Collected"** (matches `public/privacy/index.html` and zero-account architecture).
   - **Export Compliance:** Already satisfied (`ITSAppUsesNonExemptEncryption = false` in `ios/App/App/Info.plist`).
   - **App Review Notes:** Clarify that no login/account is required and that audio streams over HTTPS from EveryAyah and `quran-translation-114.vercel.app`.
2. **Attach your tested TestFlight build** to the App Store version and click **Add for Review**.
3. **Human App Store Review (~24–48 hours):**
   - **Approved:** Goes live on the App Store (automatically or on manual release).
   - **Rejected:** Apple cites the exact guideline issue (very common on a first submission). Fix it, trigger a new TestFlight build, attach the new build, and resubmit with no penalty.

---

## 7. Repo-Specific Setup Checklist

- [x] **App Store Connect App Record:** Verified live — `Minnatus Samee`, App ID `6853298680`, Bundle ID `com.minnatussamee.app`, SKU `MINNATUS-SAMEE-IOS` under Zain / ML Sense (`8CRSK3BBP6`).
- [x] **Chosen CI/CD Architecture:** Option B — Xcode Cloud (25 free Mac hrs/month) triggered via GitHub Actions `workflow_dispatch` on `ubuntu-latest`.
- [x] **Workflow & Repo Files:** Added `App.xcscheme`, `ios/App/ci_scripts/ci_post_clone.sh`, and `.github/workflows/ios-testflight.yml`.
- [x] **GitHub Actions Secrets:** Uploaded `ASC_ISSUER_ID`, `ASC_KEY_ID`, `ASC_PRIVATE_KEY` to `zaindaniyal/minnatus-samee`.
- [x] **TestFlight Groups:** Verified live — `Mlsense Internal` (Internal) and `Private Beta` (External).
- [x] **CarPlay Decision for v1.0:** Confirmed not enabled on Bundle ID `HP642L5R4P`; v1.0 ships with `QIRAAH_CARPLAY_ENTITLEMENTS` unset.
- [x] **One-Time Xcode Cloud Link (on Zain's Mac):** Linked `zaindaniyal/minnatus-samee` (Product `4563954a-645b-4e6d-9a49-eda5f830f649`, Workflow `TestFlight Release` `7A8D9B0B-1826-4377-8F08-2CEDBA3C8299`, manual-only `Archive - iOS` for `TestFlight and App Store`, Next Build Number initialized above `2`).
- [x] **Test First Cloud Build:** Verified via `gh workflow run ios-testflight.yml -f ref=main` — Build `4` succeeded (~9 min) and landed `VALID` in TestFlight (`Mlsense Internal`).
- [x] **App Store Version 1.0 API-Writable Metadata:** Set Support URL (`https://quran-translation-114.vercel.app/support`), attached Build `4`, and verified Age Rating (`4+`), Pricing/Availability, Privacy Policy URL, Export Compliance, and Review Notes.
- [ ] **Remaining Before Clicking Submit for Review (v1.0):**
  - Add **App Review Contact Phone** (name & email pre-filled; phone number required).
  - Upload required **iPhone `6.9"` (or `6.5"`) screenshots** (currently only 1 `6.1"` screenshot is uploaded).
  - Confirm & publish **App Privacy ("Data Not Collected")** in the App Store Connect web UI.
  - Review/update `en-GB` subtitle (currently `"Qur'an, Hadiths and audiobooks"` — should match actual v1.0 Quran audio features to avoid Guideline 2.3 rejection).
