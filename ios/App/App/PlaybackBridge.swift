import Capacitor
import Foundation

class QiraahBridgeViewController: CAPBridgeViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        applyAppearance(isDark: false)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        NativeAudioPlayer.shared.attachSystemVolumeHostView(view)
    }

    override func capacitorDidLoad() {
        CarPlayPlayer.shared.webView = bridge?.webView
        bridge?.registerPluginInstance(PlaybackBridge())
        bridge?.registerPluginInstance(NativeAuthPlugin())
        applyAppearance(isDark: false)
    }

    func applyAppearance(isDark: Bool) {
        let bg = isDark
            ? UIColor.black
            : UIColor(red: 245.0 / 255.0, green: 247.0 / 255.0, blue: 251.0 / 255.0, alpha: 1.0)
        overrideUserInterfaceStyle = isDark ? .dark : .light
        view.backgroundColor = bg
        if let webView = bridge?.webView {
            webView.isOpaque = false
            webView.backgroundColor = bg
            webView.scrollView.backgroundColor = bg
        }
        view.window?.backgroundColor = bg
    }
}

@objc(PlaybackBridge)
class PlaybackBridge: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PlaybackBridge"
    let jsName = "PlaybackBridge"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "preparePhonePlayback", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadQueue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "next", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "previous", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAppearance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadVerses", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelDownload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeVerses", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeAllDownloads", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getOfflineState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drainCompletedVerses", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSleepTimer", returnType: CAPPluginReturnPromise),
    ]

    override func load() {
        DispatchQueue.main.async { [weak self] in
            NativeAudioPlayer.shared.attachSystemVolumeHostView(self?.bridge?.viewController?.view)
            NativeAudioPlayer.shared.onStateChange = { [weak self] payload in
                self?.notifyListeners("playbackState", data: payload)
            }
            NativeAudioPlayer.shared.onTimeUpdate = { [weak self] payload in
                self?.notifyListeners("timeUpdate", data: payload)
            }
            NativeAudioPlayer.shared.onVolumeChange = { [weak self] payload in
                self?.notifyListeners("volumeChange", data: payload)
            }
            NativeAudioPlayer.shared.onVerseCompleted = { [weak self] payload in
                self?.notifyListeners("verseCompleted", data: payload)
            }
            NativeAudioPlayer.shared.onSleepTimerFired = { [weak self] in
                self?.notifyListeners("sleepTimerFired", data: [:])
            }
            OfflineStore.shared.onProgress = { [weak self] payload in
                self?.notifyListeners("downloadProgress", data: payload)
            }
        }
    }

    @objc func preparePhonePlayback(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            CarPlayPlayer.shared.handOffToPhone { call.resolve() }
        }
    }

    @objc func loadQueue(_ call: CAPPluginCall) {
        let albumSlug = call.getString("albumSlug") ?? ""
        let albumNumber = call.getInt("albumNumber") ?? 0
        let albumName = call.getString("albumName") ?? ""
        let albumEnglishTitle = call.getString("albumEnglishTitle") ?? ""
        let reciterName = call.getString("reciterName") ?? "Mishary Rashid Alafasy"
        let startIndex = call.getInt("startIndex") ?? 0
        let stageRaw = call.getString("stage") ?? "arabic"
        let stage = NativePlaybackStage(rawValue: stageRaw) ?? .arabic
        let autoPlay = call.getBool("autoPlay") ?? true
        let seekTime = call.getDouble("seekTime")
        let translationMode = call.getString("translationMode") ?? "urdu"
        let repeatMode = call.getString("repeatMode") ?? "off"
        let shuffle = call.getBool("shuffle") ?? false
        let arabicRate = call.getFloat("arabicRate") ?? 1.0
        let urduRate = call.getFloat("urduRate") ?? 1.0
        let volume = call.getFloat("volume") ?? 0.9
        let isMuted = call.getBool("muted") ?? false
        let translationApiBase = call.getString("translationApiBase") ?? "https://quran-translation-114.vercel.app"

        let rawTracks = call.getArray("tracks", JSObject.self) ?? []
        let tracks: [NativeAudioTrack] = rawTracks.compactMap { obj in
            guard let surah = obj["surah"] as? Int,
                  let ayah = obj["ayah"] as? Int,
                  let remoteUrlString = obj["remoteUrl"] as? String,
                  let remoteUrl = URL(string: remoteUrlString) else {
                return nil
            }
            let verseKey = (obj["verseKey"] as? String) ?? "\(surah):\(ayah)"
            let title = (obj["title"] as? String) ?? "Verse \(ayah)"
            let durationSeconds = (obj["durationSeconds"] as? Double)
                ?? Double(obj["durationSeconds"] as? Int ?? 0)
            return NativeAudioTrack(
                surah: surah,
                ayah: ayah,
                verseKey: verseKey,
                title: title,
                remoteUrl: remoteUrl,
                durationSeconds: durationSeconds
            )
        }

        DispatchQueue.main.async {
            NativeAudioPlayer.shared.loadQueue(
                albumSlug: albumSlug,
                albumNumber: albumNumber,
                albumName: albumName,
                albumEnglishTitle: albumEnglishTitle,
                reciterName: reciterName,
                tracks: tracks,
                startIndex: startIndex,
                stage: stage,
                autoPlay: autoPlay,
                seekTime: seekTime,
                translationMode: translationMode,
                repeatMode: repeatMode,
                shuffle: shuffle,
                arabicRate: arabicRate,
                urduRate: urduRate,
                volume: volume,
                isMuted: isMuted,
                translationApiBase: translationApiBase
            )
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            NativeAudioPlayer.shared.play()
            call.resolve()
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            NativeAudioPlayer.shared.pause()
            call.resolve()
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let time = call.getDouble("time") ?? 0
        DispatchQueue.main.async {
            NativeAudioPlayer.shared.seek(to: time)
            call.resolve()
        }
    }

    @objc func next(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            NativeAudioPlayer.shared.next()
            call.resolve()
        }
    }

    @objc func previous(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            NativeAudioPlayer.shared.previous()
            call.resolve()
        }
    }

    @objc func updateSettings(_ call: CAPPluginCall) {
        let translationMode = call.getString("translationMode")
        let repeatMode = call.getString("repeatMode")
        let shuffle = call.getBool("shuffle")
        let arabicRate = call.getFloat("arabicRate")
        let urduRate = call.getFloat("urduRate")
        let volume = call.getFloat("volume")
        let isMuted = call.getBool("muted")
        let translationApiBase = call.getString("translationApiBase")

        DispatchQueue.main.async {
            NativeAudioPlayer.shared.updateSettings(
                translationMode: translationMode,
                repeatMode: repeatMode,
                shuffle: shuffle,
                arabicRate: arabicRate,
                urduRate: urduRate,
                volume: volume,
                isMuted: isMuted,
                translationApiBase: translationApiBase
            )
            call.resolve()
        }
    }

    @objc func getState(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(NativeAudioPlayer.shared.stateSnapshot())
        }
    }

    @objc func setAppearance(_ call: CAPPluginCall) {
        let isDark = call.getBool("isDark") ?? false
        DispatchQueue.main.async { [weak self] in
            if let vc = self?.bridge?.viewController as? QiraahBridgeViewController {
                vc.applyAppearance(isDark: isDark)
            }
            call.resolve()
        }
    }

    // MARK: - Lock-screen completion & sleep timer

    @objc func drainCompletedVerses(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["verses": NativeAudioPlayer.shared.drainCompletedVerses()])
        }
    }

    @objc func setSleepTimer(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? "off"
        let seconds = call.getDouble("durationSeconds") ?? 0
        guard mode == "off" || mode == "end_of_surah" || (mode == "minutes" && seconds > 0) else {
            call.reject("Invalid sleep timer")
            return
        }
        DispatchQueue.main.async {
            NativeAudioPlayer.shared.setSleepTimer(mode: mode, durationSeconds: seconds)
            call.resolve()
        }
    }

    // MARK: - Offline downloads

    /// verses: [{ surah, ayah, remoteUrl }]; downloads Arabic plus (optionally) the Urdu translation.
    @objc func downloadVerses(_ call: CAPPluginCall) {
        guard let jobId = call.getString("jobId"), !jobId.isEmpty else {
            call.reject("jobId is required")
            return
        }
        let includeTranslation = call.getBool("includeTranslation") ?? true
        let apiBase = call.getString("translationApiBase") ?? "https://quran-translation-114.vercel.app"
        let rawVerses = call.getArray("verses", JSObject.self) ?? []

        var items: [OfflineItem] = []
        for obj in rawVerses {
            guard let surah = obj["surah"] as? Int, let ayah = obj["ayah"] as? Int else { continue }
            if let remote = obj["remoteUrl"] as? String, let url = URL(string: remote) {
                items.append(OfflineItem(edition: "arabic", surah: surah, ayah: ayah, sourceUrl: url))
            }
            if includeTranslation,
               let url = URL(string: "\(apiBase)/api/r2-audio?edition=urdu&surah=\(surah)&ayah=\(ayah)") {
                items.append(OfflineItem(edition: "urdu", surah: surah, ayah: ayah, sourceUrl: url))
            }
        }

        DispatchQueue.main.async {
            OfflineStore.shared.download(jobId: jobId, items: items)
            call.resolve(["total": items.count])
        }
    }

    @objc func cancelDownload(_ call: CAPPluginCall) {
        let jobId = call.getString("jobId") ?? ""
        DispatchQueue.main.async {
            OfflineStore.shared.cancel(jobId: jobId)
            call.resolve()
        }
    }

    @objc func removeVerses(_ call: CAPPluginCall) {
        let rawVerses = call.getArray("verses", JSObject.self) ?? []
        let verses: [(surah: Int, ayah: Int)] = rawVerses.compactMap { obj in
            guard let surah = obj["surah"] as? Int, let ayah = obj["ayah"] as? Int else { return nil }
            return (surah, ayah)
        }
        DispatchQueue.global(qos: .utility).async {
            OfflineStore.shared.remove(verses: verses)
            call.resolve()
        }
    }

    @objc func removeAllDownloads(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            OfflineStore.shared.removeAll()
            call.resolve()
        }
    }

    @objc func getOfflineState(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .userInitiated).async {
            call.resolve(OfflineStore.shared.snapshot())
        }
    }
}
