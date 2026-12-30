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

### Current Committed Repo Settings

| Setting | Current Value | Source in Repo |
| --- | --- | --- |
| **App Name** | `Minnatus Samee` | `capacitor.config.ts`, `ios/App/App/Info.plist` |
| **Bundle ID** | `com.minnatussamee.app` | `capacitor.config.ts`, `ios/App/App.xcodeproj/project.pbxproj` |
| **Apple Developer Team** | Zain / ML Sense (`8CRSK3BBP6`) | `ios/App/App.xcodeproj/project.pbxproj` |
| **iOS Deployment Target** | `15.0` | `ios/App/App.xcodeproj/project.pbxproj` |
| **Device Family** | `1` (iPhone-only) | `ios/App/App.xcodeproj/project.pbxproj` |
| **Version (`MARKETING_VERSION`)** | `1.0` | `ios/App/App.xcodeproj/project.pbxproj` |
| **Build (`CURRENT_PROJECT_VERSION`)** | `2` | `ios/App/App.xcodeproj/project.pbxproj` |
| **Export Encryption** | `ITSAppUsesNonExemptEncryption = false` | `ios/App/App/Info.plist` |
| **Privacy Manifest** | `NSPrivacyAccessedAPICategoryFileTimestamp` (`C617.1`) | `ios/App/App/PrivacyInfo.xcprivacy` |
| **CarPlay Entitlement** | `com.apple.developer.carplay-audio` (opt-in via `QIRAAH_CARPLAY_ENTITLEMENTS`; unset by default) | `ios/App/App/CarPlay.entitlements`, `ios/App/App.xcodeproj/project.pbxproj` |
| **Live Web / API Host** | `https://quran-translation-114.vercel.app` | `src/utils/format.ts`, `ios/App/App/PlaybackBridge.swift` |
| **Privacy Policy URL** | `https://quran-translation-114.vercel.app/privacy` | `public/privacy/index.html` |
| **Support URL** | `https://quran-translation-114.vercel.app/support` | `public/support/index.html` |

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

### What Xcode Cloud Needs in the Repo (if Option B or C is chosen)
Because Minnatus Samee is a Capacitor app, Apple's cloud Mac needs Node.js to build `dist/` and run `npx cap sync ios` before Xcode archives. That is handled by a small script at `ios/App/ci_scripts/ci_post_clone.sh` that installs Node, runs `npm ci`, and runs `npm run ios:sync`.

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

## 7. Repo-Specific Setup Checklist (To Be Updated Together)

- [ ] **App Store Connect App Record:** `[TBD]` Confirm whether `Minnatus Samee` (`com.minnatussamee.app`) is already created under Zain / ML Sense (Team `8CRSK3BBP6`) and record its numeric App ID.
- [ ] **Chosen CI/CD Architecture:** `[TBD]` Option A (Pure GitHub Actions `macos-latest`) vs Option B (GitHub `workflow_dispatch` → Xcode Cloud API).
- [ ] **Workflow File & `gh` CLI Command:** `[TBD]` Add `.github/workflows/ios-testflight.yml` (and `ios/App/ci_scripts/ci_post_clone.sh` if using Xcode Cloud) + exact `gh workflow run` command.
- [ ] **Required GitHub Secrets:** `[TBD]` Document exact secret names once CI/CD option is chosen.
- [ ] **TestFlight Groups:** `[TBD]` Internal testing group name(s) and whether External Beta testing is needed.
- [ ] **CarPlay Decision for v1.0:** `[TBD]` Confirm whether v1.0 ships without CarPlay entitlement (`QIRAAH_CARPLAY_ENTITLEMENTS` unset) or with `App/CarPlay.entitlements`.
- [ ] **iPhone-Only vs iPad:** `[TBD]` Confirm iPhone-only (`TARGETED_DEVICE_FAMILY = 1`) and whether to clean up leftover iPad orientation keys in `Info.plist`.
- [ ] **App Store Listing Assets:** `[TBD]` Final description, keywords, category, age rating, and iPhone `6.9"` screenshots.
