# Minnatus Samee

- Stack:
  1. Web + iOS app powered by Vite, React, Capacitor, and native Swift playback.
  2. iOS project lives at `ios/App/App.xcodeproj`.
  3. No CocoaPods step in this repo: there is no `ios/App/Podfile`.
  4. Live API base used by the app: `https://quran-translation-114.vercel.app`.
  5. Use Node `22+`.

## 1. Run on Your iPhone via Xcode

- Clone and install:
  1. `git clone https://github.com/zaindaniyal/minnatus-samee.git`
  2. `cd minnatus-samee`
  3. `npm install`
- Sync the web build into iOS:
  1. `npm run ios:sync`
- Open or run iOS:
  1. `npm run ios:open`
  2. Or run from CLI: `npx cap run ios`
  3. If Xcode CLI blocks on the license: `sudo xcodebuild -license accept`
- Prepare the iPhone:
  1. Plug the iPhone into your Mac.
  2. Tap Trust on the iPhone if prompted.
  3. Enable Developer Mode on the iPhone.
- Just prompt AI CLI to package and launch the app on you iphone. if any issues, manual process is below.
- Configure signing in Xcode:
  1. Open target `App`.
  2. Go to `Signing & Capabilities`.
  3. Confirm Team ID `8CRSK3BBP6` (or replace with your own Apple Individual Developer Team).
  4. Confirm Bundle ID `com.minnatussamee.app`.
  5. If you change the Bundle ID, update `capacitor.config.ts`, update it in Xcode too, then re-run `npm run ios:sync`.
- Run on device:
  1. Pick your connected iPhone as the run target.
  2. Press `Cmd+R`.
  3. If iPhone trust/certificate prompts appear, approve them on device.


## 2. Submit to the Apple App Store

- Create the app record:
  1. Register Bundle ID `com.minnatussamee.app` in Apple Developer if it is not already taken.
  2. In App Store Connect, create app `Minnatus Samee`.
  3. Set Privacy Policy URL to `https://quran-translation-114.vercel.app/privacy`.
  4. Set Support URL to `https://quran-translation-114.vercel.app/`.
  5. Set the category, age rating, and privacy answers.
  6. If you keep iPad enabled, prepare both iPhone `6.9"` and iPad `13"` screenshots.
  7. If you do not want iPad screenshots, remove iPad support before upload.
- Prepare the archive:
  1. Set the app `Version` and `Build` in Xcode.
  2. Choose destination `Any iOS Device (arm64)`.
  3. Build the release archive from `Product -> Archive`.
- Upload to Apple:
  1. In Organizer, choose `Distribute App`.
  2. Choose `App Store Connect`.
  3. Choose `Upload`.
  4. `ITSAppUsesNonExemptEncryption` is already `false` in this repo.
- Finish release flow:
  1. Optionally send the build to TestFlight first.
  2. Attach the uploaded build to the App Store Connect version.
  3. Complete metadata, screenshots, and review answers.
  4. Submit for review.
