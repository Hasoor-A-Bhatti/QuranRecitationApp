import AVFoundation
import MediaPlayer
import UIKit

enum AudioSessionManager {
    static func configureCategory() {
        let session = AVAudioSession.sharedInstance()
        do {
            // Use .default mode (not .spokenAudio) so navigation apps like Google Maps / Waze
            // duck Qira'ah briefly instead of sending a hard pause interruption.
            try session.setCategory(
                .playback,
                mode: .default,
                policy: .longFormAudio,
                options: []
            )
        } catch {
            // Fallback without route-sharing policy if unavailable on a specific route
            do {
                try session.setCategory(.playback, mode: .default, options: [])
            } catch {
                print("Failed to configure AVAudioSession category: \(error.localizedDescription)")
            }
        }
    }

    @discardableResult
    static func activate() -> Bool {
        configureCategory()
        do {
            try AVAudioSession.sharedInstance().setActive(true)
            return true
        } catch {
            print("Failed to activate AVAudioSession: \(error.localizedDescription)")
            return false
        }
    }
}

struct NativeAudioTrack {
    let surah: Int
    let ayah: Int
    let verseKey: String
    let title: String
    let remoteUrl: URL
    let durationSeconds: Double
}

enum NativePlaybackStage: String {
    case arabic
    case urdu
    case footnote
}

private struct FootnoteLookupResult {
    let available: Bool
    let url: URL?
    let audioFormat: String
    let needsWavClean: Bool
    let trimStartSec: Double
    let trimEndSec: Double
}

/// Cleans Gemini 3.8 Flash TTS WAV downloads on iOS (no CORS limits via URLSession):
/// - Strips double-RIFF inner 44B header + trailing C2PA/JUMBF bytes of arbitrary length.
/// - Applies 5ms linear fade-in/out on 16-bit LE PCM samples and writes a canonical 44B RIFF/WAVE.
/// - Keeps a bounded cache in `Caches/cleaned-footnotes/` (max 5 files).
private actor CleanFootnoteWavCache {
    static let shared = CleanFootnoteWavCache()

    private let rootDir: URL
    private let session: URLSession
    private let maxCachedFiles = 5

    private init() {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        rootDir = caches.appendingPathComponent("cleaned-footnotes", isDirectory: true)
        try? FileManager.default.createDirectory(at: rootDir, withIntermediateDirectories: true)

        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        config.waitsForConnectivity = false
        session = URLSession(configuration: config)
    }

    private func fileURL(surah: Int, ayah: Int) -> URL {
        rootDir.appendingPathComponent(String(format: "%03d_%03d.wav", surah, ayah))
    }

    func cachedCleanURL(surah: Int, ayah: Int) -> URL? {
        let url = fileURL(surah: surah, ayah: ayah)
        let fm = FileManager.default
        guard fm.fileExists(atPath: url.path) else { return nil }
        let size = (try? fm.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
        guard size > 44 else {
            try? fm.removeItem(at: url)
            return nil
        }
        try? fm.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
        return url
    }

    func fetchAndClean(surah: Int, ayah: Int, remoteUrl: URL) async -> URL? {
        if let existing = cachedCleanURL(surah: surah, ayah: ayah) {
            return existing
        }
        guard !Task.isCancelled else { return nil }
        do {
            let (rawData, response) = try await session.data(from: remoteUrl)
            guard !Task.isCancelled else { return nil }
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                return nil
            }
            guard let cleanData = Self.cleanGeminiWavData(rawData) else {
                return nil
            }
            guard !Task.isCancelled else { return nil }
            let fm = FileManager.default
            try fm.createDirectory(at: rootDir, withIntermediateDirectories: true)
            let dest = fileURL(surah: surah, ayah: ayah)
            try cleanData.write(to: dest, options: .atomic)
            pruneIfNeeded()
            return dest
        } catch {
            return nil
        }
    }

    private func pruneIfNeeded() {
        let fm = FileManager.default
        guard let urls = try? fm.contentsOfDirectory(
            at: rootDir,
            includingPropertiesForKeys: [.contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ), urls.count > maxCachedFiles else {
            return
        }
        let sorted = urls.sorted { a, b in
            let da = (try? a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let db = (try? b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return da < db
        }
        for old in sorted.prefix(urls.count - maxCachedFiles) {
            try? fm.removeItem(at: old)
        }
    }

    nonisolated static func readUInt16LE(_ data: Data, at offset: Int) -> UInt16 {
        data.withUnsafeBytes { buf in
            let b0 = UInt16(buf[offset])
            let b1 = UInt16(buf[offset + 1])
            return b0 | (b1 << 8)
        }
    }

    nonisolated static func readUInt32LE(_ data: Data, at offset: Int) -> UInt32 {
        data.withUnsafeBytes { buf in
            let b0 = UInt32(buf[offset])
            let b1 = UInt32(buf[offset + 1])
            let b2 = UInt32(buf[offset + 2])
            let b3 = UInt32(buf[offset + 3])
            return b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)
        }
    }

    nonisolated static func fourCC(_ data: Data, at offset: Int) -> String {
        String(bytes: data[offset..<(offset + 4)], encoding: .ascii) ?? ""
    }

    nonisolated static func cleanGeminiWavData(_ raw: Data, fadeMs: Double = 5.0) -> Data? {
        guard raw.count >= 44 else { return nil }
        guard fourCC(raw, at: 0) == "RIFF", fourCC(raw, at: 8) == "WAVE" else { return nil }

        let isDouble = raw.count >= 88 && fourCC(raw, at: 44) == "RIFF" && fourCC(raw, at: 52) == "WAVE"
        let riffStart = isDouble ? 44 : 0
        let declaredRiffSize = Int(readUInt32LE(raw, at: riffStart + 4))
        let riffEnd = min(raw.count, riffStart + 8 + declaredRiffSize)

        var pos = riffStart + 12
        var audioFormat: UInt16 = 0
        var channels: UInt16 = 0
        var sampleRate: UInt32 = 0
        var bitsPerSample: UInt16 = 0
        var hasFmt = false
        var dataRange: Range<Int>?

        while pos + 8 <= riffEnd {
            let chunkId = fourCC(raw, at: pos)
            let chunkSize = Int(readUInt32LE(raw, at: pos + 4))
            let bodyStart = pos + 8
            let bodyEnd = bodyStart + chunkSize
            if bodyEnd > raw.count || chunkSize < 0 { break }

            if chunkId == "fmt " && chunkSize >= 16 {
                audioFormat = readUInt16LE(raw, at: bodyStart)
                channels = readUInt16LE(raw, at: bodyStart + 2)
                sampleRate = readUInt32LE(raw, at: bodyStart + 4)
                bitsPerSample = readUInt16LE(raw, at: bodyStart + 14)
                hasFmt = true
            } else if chunkId == "data" {
                dataRange = bodyStart..<bodyEnd
            }

            pos = bodyEnd + (chunkSize & 1)
        }

        guard hasFmt, let range = dataRange, audioFormat == 1, bitsPerSample == 16, channels >= 1, sampleRate > 0 else {
            return nil
        }

        let frameBytes = Int(channels) * 2
        let alignedSize = range.count - (range.count % frameBytes)
        guard alignedSize > 0 else { return nil }

        var pcm = Data(raw[range.lowerBound..<(range.lowerBound + alignedSize)])
        let totalFrames = alignedSize / frameBytes
        let fadeFrames = min(totalFrames / 2, Int((Double(sampleRate) * (fadeMs / 1000.0)).rounded()))

        if fadeFrames > 0 {
            pcm.withUnsafeMutableBytes { rawBuf in
                let samples = rawBuf.bindMemory(to: Int16.self)
                let chCount = Int(channels)
                for f in 0..<fadeFrames {
                    let gainIn = Double(f) / Double(fadeFrames)
                    let gainOut = Double(fadeFrames - 1 - f) / Double(fadeFrames)
                    let outFrame = totalFrames - fadeFrames + f
                    for c in 0..<chCount {
                        let inIdx = f * chCount + c
                        let inVal = Double(Int16(littleEndian: samples[inIdx]))
                        let inScaled = Int16(max(-32768.0, min(32767.0, (inVal * gainIn).rounded())))
                        samples[inIdx] = inScaled.littleEndian

                        let outIdx = outFrame * chCount + c
                        let outVal = Double(Int16(littleEndian: samples[outIdx]))
                        let outScaled = Int16(max(-32768.0, min(32767.0, (outVal * gainOut).rounded())))
                        samples[outIdx] = outScaled.littleEndian
                    }
                }
            }
        }

        var header = Data(capacity: 44)
        func appendASCII(_ s: String) { header.append(contentsOf: s.utf8) }
        func appendU32(_ v: UInt32) { var le = v.littleEndian; Swift.withUnsafeBytes(of: &le) { header.append(contentsOf: $0) } }
        func appendU16(_ v: UInt16) { var le = v.littleEndian; Swift.withUnsafeBytes(of: &le) { header.append(contentsOf: $0) } }

        let byteRate = sampleRate * UInt32(frameBytes)
        appendASCII("RIFF")
        appendU32(UInt32(36 + alignedSize))
        appendASCII("WAVE")
        appendASCII("fmt ")
        appendU32(16)
        appendU16(1)
        appendU16(channels)
        appendU32(sampleRate)
        appendU32(byteRate)
        appendU16(UInt16(frameBytes))
        appendU16(16)
        appendASCII("data")
        appendU32(UInt32(alignedSize))

        var out = Data(capacity: 44 + alignedSize)
        out.append(header)
        out.append(pcm)
        return out
    }
}

private actor FootnoteAvailabilityCache {
    static let shared = FootnoteAvailabilityCache()

    private struct Entry {
        let result: FootnoteLookupResult
        let expiresAt: Date
    }

    private var cache: [String: Entry] = [:]
    private let session: URLSession

    private init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 8
        config.waitsForConnectivity = false
        session = URLSession(configuration: config)
    }

    func lookup(apiBase: String, surah: Int, ayah: Int) async -> FootnoteLookupResult {
        let key = "\(apiBase)|\(surah):\(ayah)"
        if let cached = cache[key], cached.expiresAt > Date() {
            return cached.result
        }
        guard let url = URL(string: "\(apiBase)/api/r2-audio?edition=footnote&surah=\(surah)&ayah=\(ayah)&format=json") else {
            return FootnoteLookupResult(available: false, url: nil, audioFormat: "mp3", needsWavClean: false, trimStartSec: 0, trimEndSec: 0)
        }
        do {
            let (data, response) = try await session.data(from: url)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                let miss = FootnoteLookupResult(available: false, url: nil, audioFormat: "mp3", needsWavClean: false, trimStartSec: 0, trimEndSec: 0)
                cache[key] = Entry(result: miss, expiresAt: Date().addingTimeInterval(15))
                return miss
            }
            if let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
               let avail = obj["available"] as? Bool,
               avail,
               let urlStr = obj["url"] as? String,
               let signedUrl = URL(string: urlStr) {
                let inferredFormat = (obj["audioFormat"] as? String) ?? (urlStr.lowercased().contains(".wav") ? "wav" : "mp3")
                let needsClean = (obj["needsWavClean"] as? Bool) ?? (inferredFormat == "wav")
                let trimStart = max(0, (obj["trimStartSec"] as? Double) ?? 0.08)
                let trimEnd = max(0, (obj["trimEndSec"] as? Double) ?? 0.24)
                let hit = FootnoteLookupResult(available: true, url: signedUrl, audioFormat: inferredFormat, needsWavClean: needsClean, trimStartSec: trimStart, trimEndSec: trimEnd)
                cache[key] = Entry(result: hit, expiresAt: Date().addingTimeInterval(900))
                return hit
            }
            let miss = FootnoteLookupResult(available: false, url: nil, audioFormat: "mp3", needsWavClean: false, trimStartSec: 0, trimEndSec: 0)
            cache[key] = Entry(result: miss, expiresAt: Date().addingTimeInterval(90))
            return miss
        } catch {
            return FootnoteLookupResult(available: false, url: nil, audioFormat: "mp3", needsWavClean: false, trimStartSec: 0, trimEndSec: 0)
        }
    }
}

private struct BundledCatalog: Decodable {
    struct Entry: Decodable {
        let number: Int
        let slug: String
        let name: String
        let englishTitle: String
    }

    let albums: [Entry]
}

private struct BundledAlbumManifest: Decodable {
    struct Reciter: Decodable {
        let name: String
    }

    struct Track: Decodable {
        let surah: Int
        let ayah: Int
        let verseKey: String
        let title: String
        let remoteUrl: URL
        let durationSeconds: Double
    }

    let number: Int
    let slug: String
    let name: String
    let englishTitle: String
    let reciter: Reciter
    let tracks: [Track]
}

/// Rolling local cache in `Caches/QiraahPrefetch` for upcoming clips so `AVQueuePlayer`
/// plays Arabic -> Urdu (and next-verse) transitions directly from local `file://` URLs
/// with zero network / Vercel 302 redirect latency.
private actor AudioPrefetchCache {
    static let shared = AudioPrefetchCache()

    private let rootDir: URL
    private let session: URLSession
    private let maxCachedFiles = 24
    private var inFlight: [String: Task<URL?, Never>] = [:]

    private init() {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        rootDir = caches.appendingPathComponent("QiraahPrefetch", isDirectory: true)
        try? FileManager.default.createDirectory(at: rootDir, withIntermediateDirectories: true)

        let config = URLSessionConfiguration.default
        config.httpMaximumConnectionsPerHost = 3
        config.timeoutIntervalForRequest = 30
        config.waitsForConnectivity = false
        session = URLSession(configuration: config)
    }

    nonisolated private func fileURL(edition: String, surah: Int, ayah: Int) -> URL {
        rootDir.appendingPathComponent(String(format: "%@_%03d_%03d.mp3", edition, surah, ayah))
    }

    nonisolated func cachedURL(edition: String, surah: Int, ayah: Int) -> URL? {
        let url = fileURL(edition: edition, surah: surah, ayah: ayah)
        let fm = FileManager.default
        guard fm.fileExists(atPath: url.path) else { return nil }
        let size = (try? fm.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
        guard size > 0 else {
            try? fm.removeItem(at: url)
            return nil
        }
        return url
    }

    func prefetch(edition: String, surah: Int, ayah: Int, remoteUrl: URL) async -> URL? {
        if let offline = OfflineStore.shared.localURL(edition: edition, surah: surah, ayah: ayah) {
            return offline
        }
        if let existing = cachedURL(edition: edition, surah: surah, ayah: ayah) {
            try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: existing.path)
            return existing
        }

        let key = "\(edition):\(surah):\(ayah)"
        if let existingTask = inFlight[key] {
            return await existingTask.value
        }

        let destination = fileURL(edition: edition, surah: surah, ayah: ayah)
        let session = self.session
        let rootDir = self.rootDir

        let task = Task<URL?, Never> {
            do {
                let (tempUrl, response) = try await session.download(from: remoteUrl)
                let fm = FileManager.default
                guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                    try? fm.removeItem(at: tempUrl)
                    return nil
                }
                if let contentType = http.value(forHTTPHeaderField: "Content-Type")?.lowercased(),
                   contentType.contains("json") || contentType.contains("html") || contentType.hasPrefix("text/") {
                    try? fm.removeItem(at: tempUrl)
                    return nil
                }
                let size = (try? fm.attributesOfItem(atPath: tempUrl.path)[.size] as? NSNumber)?.intValue ?? 0
                guard size > 0 else {
                    try? fm.removeItem(at: tempUrl)
                    return nil
                }
                try fm.createDirectory(at: rootDir, withIntermediateDirectories: true)
                if fm.fileExists(atPath: destination.path) {
                    try? fm.removeItem(at: destination)
                }
                try fm.moveItem(at: tempUrl, to: destination)
                return destination
            } catch {
                return nil
            }
        }

        inFlight[key] = task
        let result = await task.value
        inFlight[key] = nil
        if result != nil {
            evictIfNeeded()
        }
        return result
    }

    private func evictIfNeeded() {
        let fm = FileManager.default
        guard let urls = try? fm.contentsOfDirectory(
            at: rootDir,
            includingPropertiesForKeys: [.contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ), urls.count > maxCachedFiles else {
            return
        }

        let sorted = urls.sorted { a, b in
            let da = (try? a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let db = (try? b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return da < db
        }

        for old in sorted.prefix(urls.count - maxCachedFiles) {
            try? fm.removeItem(at: old)
        }
    }
}

private struct QueuedClip: Equatable {
    let albumSlug: String
    let trackIndex: Int
    let surah: Int
    let ayah: Int
    let stage: NativePlaybackStage
}

@MainActor
final class NativeAudioPlayer {
    static let shared = NativeAudioPlayer()

    var onStateChange: (([String: Any]) -> Void)?
    var onTimeUpdate: (([String: Any]) -> Void)?

    private let player = AVQueuePlayer()
    private let remote = MPRemoteCommandCenter.shared()
    private var commandTargets: [(MPRemoteCommand, Any)] = []

    private var statusObserver: NSKeyValueObservation?
    private var currentItemObserver: NSKeyValueObservation?
    private var itemStatusObserver: NSKeyValueObservation?
    private var itemDurationObserver: NSKeyValueObservation?
    private var timeObserverToken: Any?

    private var notificationObservers: [NSObjectProtocol] = []

    // Queue & metadata
    private var albumSlug: String = ""
    private var albumNumber: Int = 0
    private var albumName: String = ""
    private var albumEnglishTitle: String = ""
    private var reciterName: String = "Mishary Rashid Alafasy"
    private var tracks: [NativeAudioTrack] = []
    private var currentIndex: Int = -1
    private var stage: NativePlaybackStage = .arabic

    // Preferences synced from JS
    private var translationMode: String = "urdu"
    private var repeatMode: String = "off"
    private var shuffle: Bool = false
    private var arabicRate: Float = 1.0
    private var urduRate: Float = 1.0
    private var volume: Float = 0.9
    private var isMuted: Bool = false
    private var translationApiBase: String = "https://quran-translation-114.vercel.app"

    // Playback & interruption state
    private var wantToPlay: Bool = false
    private var isBuffering: Bool = false
    private var audioError: String? = nil
    private var isInterrupted: Bool = false
    private var resumeAfterInterruption: Bool = false
    private var pendingSeekTime: Double? = nil
    private var retryWorkItem: DispatchWorkItem?
    private var stallRetryWorkItem: DispatchWorkItem?
    private var transitionBackgroundTask: UIBackgroundTaskIdentifier = .invalid
    private var nextQueued: (clip: QueuedClip, item: AVPlayerItem, isLocalFile: Bool)?
    private var activeItemID: ObjectIdentifier? = nil
    private var isReplacingQueue: Bool = false
    private var queueGeneration: Int = 0
    private var footnoteTask: Task<Void, Never>?
    private var activeFootnoteTrim: (start: Double, end: Double) = (0, 0)
    private var activeFootnoteAudioMixConfigured: Bool = false
    private var isForeground: Bool = true
    private var cachedArtwork: MPMediaItemArtwork?

    private init() {
        player.automaticallyWaitsToMinimizeStalling = true
        player.allowsExternalPlayback = false
        player.actionAtItemEnd = .pause
        if #available(iOS 15.0, *) {
            player.audiovisualBackgroundPlaybackPolicy = .continuesIfPossible
        }
        isForeground = UIApplication.shared.applicationState != .background
        cachedArtwork = loadBundledArtwork()
        observePlayer()
        observeSystemNotifications()
    }

    // MARK: - Public API (called by PlaybackBridge)

    func loadQueue(
        albumSlug: String,
        albumNumber: Int,
        albumName: String,
        albumEnglishTitle: String,
        reciterName: String,
        tracks: [NativeAudioTrack],
        startIndex: Int,
        stage: NativePlaybackStage,
        autoPlay: Bool,
        seekTime: Double?,
        translationMode: String,
        repeatMode: String,
        shuffle: Bool,
        arabicRate: Float,
        urduRate: Float,
        volume: Float,
        isMuted: Bool,
        translationApiBase: String
    ) {
        CarPlayPlayer.shared.handOffToPhone { [weak self] in
            guard let self else { return }
            self.applySettings(
                translationMode: translationMode,
                repeatMode: repeatMode,
                shuffle: shuffle,
                arabicRate: arabicRate,
                urduRate: urduRate,
                volume: volume,
                isMuted: isMuted,
                translationApiBase: translationApiBase
            )

            self.albumSlug = albumSlug
            self.albumNumber = albumNumber
            self.albumName = albumName
            self.albumEnglishTitle = albumEnglishTitle
            self.reciterName = reciterName.isEmpty ? "Mishary Rashid Alafasy" : reciterName
            self.tracks = tracks
            self.pendingSeekTime = seekTime
            self.audioError = nil
            self.isInterrupted = false
            self.resumeAfterInterruption = false
            self.cancelScheduledRetries()

            guard tracks.indices.contains(startIndex) else {
                self.currentIndex = -1
                self.wantToPlay = false
                self.isBuffering = false
                self.player.pause()
                self.replaceCurrentQueueItem(with: nil)
                self.emitState()
                return
            }

            self.registerRemoteCommands()
            self.loadTrack(at: startIndex, stage: stage, autoPlay: autoPlay)
        }
    }

    func play() {
        CarPlayPlayer.shared.handOffToPhone { [weak self] in
            guard let self else { return }
            guard self.tracks.indices.contains(self.currentIndex) else { return }
            self.registerRemoteCommands()
            self.audioError = nil
            self.isInterrupted = false
            self.resumeAfterInterruption = false
            self.wantToPlay = true

            if self.player.currentItem == nil || self.player.currentItem?.status == .failed {
                self.loadTrack(at: self.currentIndex, stage: self.stage, autoPlay: true)
                return
            }

            self.beginTransitionBackgroundTask()
            self.resumeWithRetry(attempt: 0)
        }
    }

    func pause() {
        wantToPlay = false
        isInterrupted = false
        resumeAfterInterruption = false
        isBuffering = false
        footnoteTask?.cancel()
        footnoteTask = nil
        queueGeneration += 1
        cancelScheduledRetries()
        player.pause()
        endTransitionBackgroundTask()
        stopTimeObserver()
        updateNowPlaying()
        emitState()
    }

    func yieldToCarPlay() {
        wantToPlay = false
        isInterrupted = false
        resumeAfterInterruption = false
        isBuffering = false
        footnoteTask?.cancel()
        footnoteTask = nil
        queueGeneration += 1
        cancelScheduledRetries()
        player.pause()
        replaceCurrentQueueItem(with: nil)
        unregisterRemoteCommands()
        endTransitionBackgroundTask()
        stopTimeObserver()
        emitState()
    }

    func seek(to timeSeconds: Double) {
        guard timeSeconds.isFinite else { return }
        let clamped = max(0, min(timeSeconds, currentDuration > 0 ? currentDuration : timeSeconds))
        guard let item = player.currentItem, item.status == .readyToPlay else {
            pendingSeekTime = clamped
            updateNowPlaying()
            emitTimeUpdate(overrideTime: clamped)
            return
        }
        pendingSeekTime = nil
        let target = CMTime(seconds: clamped, preferredTimescale: 600)
        player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.updateNowPlaying()
                self.emitTimeUpdate(overrideTime: clamped)
            }
        }
    }

    func next(autoPlay: Bool = true) {
        guard !tracks.isEmpty, tracks.indices.contains(currentIndex) else { return }
        audioError = nil
        pendingSeekTime = nil

        if shuffle && tracks.count > 1 {
            if let queued = nextQueued,
               queued.clip.albumSlug == albumSlug,
               queued.clip.stage == .arabic,
               queued.clip.trackIndex != currentIndex,
               tracks.indices.contains(queued.clip.trackIndex) {
                loadTrack(at: queued.clip.trackIndex, stage: .arabic, autoPlay: autoPlay)
                return
            }
            var nextIdx = currentIndex
            while nextIdx == currentIndex {
                nextIdx = Int.random(in: 0..<tracks.count)
            }
            loadTrack(at: nextIdx, stage: .arabic, autoPlay: autoPlay)
            return
        }

        if currentIndex + 1 < tracks.count {
            loadTrack(at: currentIndex + 1, stage: .arabic, autoPlay: autoPlay)
            return
        }

        if repeatMode == "chapter" {
            loadTrack(at: 0, stage: .arabic, autoPlay: autoPlay)
            return
        }

        if loadNextBundledChapter(after: albumNumber, autoPlay: autoPlay) {
            return
        }

        // End of Surah 114
        wantToPlay = false
        isBuffering = false
        player.pause()
        player.seek(to: .zero)
        endTransitionBackgroundTask()
        stopTimeObserver()
        updateNowPlaying()
        emitState()
    }

    func previous() {
        guard !tracks.isEmpty, tracks.indices.contains(currentIndex) else { return }
        audioError = nil

        if stage == .footnote {
            pendingSeekTime = nil
            loadTrack(at: currentIndex, stage: .urdu, autoPlay: true)
            return
        }

        if stage == .urdu {
            pendingSeekTime = nil
            loadTrack(at: currentIndex, stage: .arabic, autoPlay: true)
            return
        }

        if currentElapsedTime > 3.0 {
            seek(to: 0)
            return
        }

        if currentIndex > 0 {
            pendingSeekTime = nil
            loadTrack(at: currentIndex - 1, stage: .arabic, autoPlay: true)
            return
        }

        if repeatMode == "chapter" {
            pendingSeekTime = nil
            loadTrack(at: tracks.count - 1, stage: .arabic, autoPlay: true)
            return
        }

        seek(to: 0)
    }

    func updateSettings(
        translationMode: String?,
        repeatMode: String?,
        shuffle: Bool?,
        arabicRate: Float?,
        urduRate: Float?,
        volume: Float?,
        isMuted: Bool?,
        translationApiBase: String?
    ) {
        let previousTranslationMode = self.translationMode
        applySettings(
            translationMode: translationMode ?? self.translationMode,
            repeatMode: repeatMode ?? self.repeatMode,
            shuffle: shuffle ?? self.shuffle,
            arabicRate: arabicRate ?? self.arabicRate,
            urduRate: urduRate ?? self.urduRate,
            volume: volume ?? self.volume,
            isMuted: isMuted ?? self.isMuted,
            translationApiBase: translationApiBase ?? self.translationApiBase
        )

        let dropToArabic = self.translationMode == "off" && previousTranslationMode != "off" && (stage == .urdu || stage == .footnote)
        let dropToUrdu = self.translationMode == "urdu" && previousTranslationMode == "urdu_footnotes" && stage == .footnote

        if dropToArabic && tracks.indices.contains(currentIndex) {
            pendingSeekTime = nil
            loadTrack(at: currentIndex, stage: .arabic, autoPlay: wantToPlay)
        } else if dropToUrdu && tracks.indices.contains(currentIndex) {
            pendingSeekTime = nil
            loadTrack(at: currentIndex, stage: .urdu, autoPlay: wantToPlay)
        } else {
            applyPlayerAudioProperties()
            scheduleNextInQueue()
            updateNowPlaying()
        }
    }

    func stateSnapshot() -> [String: Any] {
        var payload: [String: Any] = [
            "hasQueue": !tracks.isEmpty && tracks.indices.contains(currentIndex),
            "albumSlug": albumSlug,
            "albumNumber": albumNumber,
            "currentIndex": currentIndex,
            "stage": stage.rawValue,
            "isPlaying": isEffectivelyPlaying,
            "isBuffering": isBuffering,
            "currentTime": currentElapsedTime,
            "duration": currentDuration,
        ]
        if let audioError {
            payload["audioError"] = audioError
        }
        return payload
    }

    // MARK: - Internal Playback Logic

    private var activeRate: Float {
        let raw = (stage == .urdu || stage == .footnote) ? urduRate : arabicRate
        return raw > 0 ? raw : 1.0
    }

    private var isEffectivelyPlaying: Bool {
        if player.timeControlStatus == .playing {
            return true
        }
        if player.timeControlStatus == .waitingToPlayAtSpecifiedRate && wantToPlay && !isInterrupted {
            return true
        }
        return false
    }

    private var currentElapsedTime: Double {
        if let pendingSeekTime {
            return pendingSeekTime
        }
        let sec = player.currentTime().seconds
        return sec.isFinite && sec >= 0 ? sec : 0
    }

    private var currentDuration: Double {
        if let item = player.currentItem {
            let sec = item.duration.seconds
            if sec.isFinite && sec > 0 {
                return sec
            }
        }
        if stage == .arabic && tracks.indices.contains(currentIndex) {
            return max(0, tracks[currentIndex].durationSeconds)
        }
        return 0
    }

    private func applySettings(
        translationMode: String,
        repeatMode: String,
        shuffle: Bool,
        arabicRate: Float,
        urduRate: Float,
        volume: Float,
        isMuted: Bool,
        translationApiBase: String
    ) {
        if translationMode == "off" || translationMode == "urdu" || translationMode == "urdu_footnotes" {
            self.translationMode = translationMode
        } else {
            self.translationMode = "urdu"
        }
        self.repeatMode = (repeatMode == "chapter" || repeatMode == "verse") ? repeatMode : "off"
        self.shuffle = shuffle
        self.arabicRate = arabicRate > 0 ? min(2.5, max(0.5, arabicRate)) : 1.0
        self.urduRate = urduRate > 0 ? min(2.5, max(0.5, urduRate)) : 1.0
        self.volume = min(1.0, max(0.0, volume))
        self.isMuted = isMuted
        let trimmed = translationApiBase.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            self.translationApiBase = trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
        }
        applyPlayerAudioProperties()
    }

    private func applyPlayerAudioProperties() {
        player.volume = volume
        player.isMuted = isMuted
        if #available(iOS 16.0, *) {
            player.defaultRate = activeRate
        }
        if player.timeControlStatus == .playing && abs(player.rate - activeRate) > 0.001 {
            player.rate = activeRate
        }
    }

    private func remoteURLFor(track: NativeAudioTrack, stage: NativePlaybackStage) -> URL? {
        if stage == .urdu {
            return URL(string: "\(translationApiBase)/api/r2-audio?edition=urdu&surah=\(track.surah)&ayah=\(track.ayah)")
        }
        if stage == .footnote {
            return URL(string: "\(translationApiBase)/api/r2-audio?edition=footnote&surah=\(track.surah)&ayah=\(track.ayah)")
        }
        return track.remoteUrl
    }

    private func localURLFor(track: NativeAudioTrack, stage: NativePlaybackStage) -> URL? {
        if stage == .footnote {
            return nil
        }
        if let offline = OfflineStore.shared.localURL(edition: stage.rawValue, surah: track.surah, ayah: track.ayah) {
            return offline
        }
        return AudioPrefetchCache.shared.cachedURL(edition: stage.rawValue, surah: track.surah, ayah: track.ayah)
    }

    private func configureFootnoteTrimAndFadeIfNeeded(for item: AVPlayerItem) {
        guard stage == .footnote, !activeFootnoteAudioMixConfigured else { return }
        let dur = item.duration.seconds
        guard dur.isFinite, dur > 0.6 else { return }

        let trimStart = max(0, min(activeFootnoteTrim.start, dur * 0.2))
        let trimEnd = max(0, min(activeFootnoteTrim.end, dur * 0.3))
        let safeEnd = max(trimStart + 0.25, dur - trimEnd)
        activeFootnoteAudioMixConfigured = true

        item.forwardPlaybackEndTime = CMTime(seconds: safeEnd, preferredTimescale: 600)

        if pendingSeekTime == nil && trimStart > 0 {
            let target = CMTime(seconds: trimStart, preferredTimescale: 600)
            player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero)
        }

        let fadeInDur = min(0.04, (safeEnd - trimStart) * 0.1)
        let fadeOutDur = min(0.05, (safeEnd - trimStart) * 0.1)
        let targetItem = item
        Task { [weak self] in
            let audioTrack: AVAssetTrack?
            if #available(iOS 15.0, *) {
                audioTrack = (try? await targetItem.asset.loadTracks(withMediaType: .audio))?.first
            } else {
                audioTrack = targetItem.asset.tracks(withMediaType: .audio).first
            }
            guard let audioTrack else { return }
            await MainActor.run {
                guard let self, self.player.currentItem === targetItem, self.stage == .footnote else { return }
                let params = AVMutableAudioMixInputParameters(track: audioTrack)
                let tStart = CMTime(seconds: trimStart, preferredTimescale: 600)
                let tFadeIn = CMTime(seconds: fadeInDur, preferredTimescale: 600)
                let tFadeOutStart = CMTime(seconds: max(trimStart, safeEnd - fadeOutDur), preferredTimescale: 600)
                let tFadeOut = CMTime(seconds: fadeOutDur, preferredTimescale: 600)
                params.setVolumeRamp(fromStartVolume: 0.0, toEndVolume: 1.0, timeRange: CMTimeRange(start: tStart, duration: tFadeIn))
                params.setVolumeRamp(fromStartVolume: 1.0, toEndVolume: 0.0, timeRange: CMTimeRange(start: tFadeOutStart, duration: tFadeOut))
                let mix = AVMutableAudioMix()
                mix.inputParameters = [params]
                targetItem.audioMix = mix
            }
        }
    }

    private func resolveURL(for track: NativeAudioTrack, stage: NativePlaybackStage) -> (url: URL, isLocalFile: Bool)? {
        if let local = localURLFor(track: track, stage: stage) {
            return (local, true)
        }
        if let remote = remoteURLFor(track: track, stage: stage) {
            return (remote, false)
        }
        return nil
    }

    private func makePlayerItem(for url: URL, isLocalFile: Bool) -> AVPlayerItem {
        let asset = AVURLAsset(url: url)
        let item = AVPlayerItem(asset: asset)
        item.audioTimePitchAlgorithm = .timeDomain
        if !isLocalFile {
            item.preferredForwardBufferDuration = 12.0
        }
        return item
    }

    /// Keeps `actionAtItemEnd` aligned with queue depth:
    /// - `.advance` when a pre-buffered successor is queued (true gapless playback)
    /// - `.pause` when the current item is the only item in `AVQueuePlayer` (e.g. Urdu -> Footnote
    ///   in `+ Notes` mode or end of Surah), preventing `AVQueuePlayer` from emptying `currentItem`
    ///   to `nil` and getting stuck in `AVPlayerWaitingWithNoItemToPlayReason` before EOF handling.
    private func syncActionAtItemEnd() {
        player.actionAtItemEnd = (nextQueued != nil) ? .advance : .pause
    }

    private func replaceCurrentQueueItem(with item: AVPlayerItem?) {
        isReplacingQueue = true
        queueGeneration += 1
        nextQueued = nil
        itemStatusObserver = nil
        itemDurationObserver = nil
        activeItemID = item.map { ObjectIdentifier($0) }
        player.removeAllItems()
        if let item {
            player.insert(item, after: nil)
        }
        syncActionAtItemEnd()
        isReplacingQueue = false
    }

    private func clearUpcomingQueuedItems() {
        let active = player.currentItem
        for item in player.items() where item !== active {
            player.remove(item)
        }
        nextQueued = nil
        syncActionAtItemEnd()
    }

    private func handleCurrentItemStatus(_ observed: AVPlayerItem) {
        guard player.currentItem === observed else { return }
        switch observed.status {
        case .readyToPlay:
            configureFootnoteTrimAndFadeIfNeeded(for: observed)
            applyPendingSeekIfNeeded()
            if wantToPlay && !isInterrupted && player.timeControlStatus == .paused {
                startPlaybackAtActiveRate()
            }
            updateNowPlaying()
            emitState()
        case .failed:
            handleCurrentItemFailure()
        default:
            break
        }
    }

    private func observeCurrentItem(_ item: AVPlayerItem) {
        itemStatusObserver = nil
        itemDurationObserver = nil

        itemStatusObserver = item.observe(\.status, options: [.new]) { [weak self] observed, _ in
            DispatchQueue.main.async {
                self?.handleCurrentItemStatus(observed)
            }
        }

        itemDurationObserver = item.observe(\.duration, options: [.new]) { [weak self] observed, _ in
            DispatchQueue.main.async {
                guard let self, self.player.currentItem === observed else { return }
                self.configureFootnoteTrimAndFadeIfNeeded(for: observed)
                self.updateNowPlaying()
                self.emitState()
            }
        }

        // Handle already-resolved local/cached/pre-buffered items so status transitions are never missed.
        if item.status != .unknown {
            handleCurrentItemStatus(item)
        }
    }

    private func handleCurrentItemFailure() {
        if stage == .footnote {
            // Gracefully skip unavailable/broken footnote audio while honoring current play/pause intent
            let shouldAutoPlay = wantToPlay
            if repeatMode == "verse", tracks.indices.contains(currentIndex) {
                loadTrack(at: currentIndex, stage: .arabic, autoPlay: shouldAutoPlay)
            } else {
                next(autoPlay: shouldAutoPlay)
            }
            return
        }
        isBuffering = false
        wantToPlay = false
        player.pause()
        endTransitionBackgroundTask()
        stopTimeObserver()
        audioError = stage == .urdu
            ? "Unable to load Urdu translation audio. Check your connection or server R2 configuration."
            : "Unable to play this audio track."
        updateNowPlaying()
        emitState()
    }

    private func loadTrack(at index: Int, stage: NativePlaybackStage, autoPlay: Bool) {
        guard tracks.indices.contains(index) else { return }
        let track = tracks[index]
        footnoteTask?.cancel()
        footnoteTask = nil
        activeFootnoteAudioMixConfigured = false
        activeFootnoteTrim = (0, 0)

        if stage == .footnote {
            cancelScheduledRetries()
            currentIndex = index
            self.stage = .footnote
            wantToPlay = autoPlay
            isBuffering = autoPlay
            audioError = nil
            replaceCurrentQueueItem(with: nil)
            emitState()
            let generation = queueGeneration
            let apiBase = translationApiBase
            footnoteTask = Task { [weak self] in
                let lookup = await FootnoteAvailabilityCache.shared.lookup(apiBase: apiBase, surah: track.surah, ayah: track.ayah)
                guard !Task.isCancelled else { return }

                // If uncleaned WAV, download & strip double-RIFF/C2PA + apply 5ms fades locally via URLSession (no CORS limits)
                var localCleanWavUrl: URL? = nil
                if lookup.available, let signedUrl = lookup.url, lookup.audioFormat == "wav", lookup.needsWavClean {
                    localCleanWavUrl = await CleanFootnoteWavCache.shared.fetchAndClean(
                        surah: track.surah,
                        ayah: track.ayah,
                        remoteUrl: signedUrl
                    )
                    guard !Task.isCancelled else { return }
                }

                await MainActor.run {
                    guard let self, !Task.isCancelled, self.queueGeneration == generation else { return }
                    self.footnoteTask = nil
                    let currentAutoPlay = self.wantToPlay
                    guard lookup.available, let signedUrl = lookup.url else {
                        // Silently skip verses without footnote audio while honoring current pause intent
                        if self.repeatMode == "verse" {
                            self.loadTrack(at: index, stage: .arabic, autoPlay: currentAutoPlay)
                        } else {
                            self.next(autoPlay: currentAutoPlay)
                        }
                        return
                    }
                    // If user paused during lookup/download, stop cleanly without mutating the player item
                    if autoPlay && !currentAutoPlay {
                        self.isBuffering = false
                        self.emitState()
                        return
                    }
                    let playUrl: URL
                    let isLocalClean: Bool
                    if let localCleanWavUrl {
                        playUrl = localCleanWavUrl
                        isLocalClean = true
                        self.activeFootnoteTrim = (0, 0)
                    } else {
                        playUrl = signedUrl
                        isLocalClean = false
                        self.activeFootnoteTrim = (lookup.trimStartSec, lookup.trimEndSec)
                    }
                    self.activeFootnoteAudioMixConfigured = isLocalClean
                    let item = self.makePlayerItem(for: playUrl, isLocalFile: isLocalClean)
                    self.replaceCurrentQueueItem(with: item)
                    self.applyPlayerAudioProperties()
                    self.observeCurrentItem(item)
                    if currentAutoPlay {
                        self.beginTransitionBackgroundTask()
                        self.resumeWithRetry(attempt: 0)
                    } else {
                        self.player.pause()
                        self.stopTimeObserver()
                        self.updateNowPlaying()
                        self.emitState()
                    }
                    self.scheduleNextInQueue()
                }
            }
            return
        }

        guard let resolved = resolveURL(for: track, stage: stage) else { return }

        cancelScheduledRetries()
        currentIndex = index
        self.stage = stage
        wantToPlay = autoPlay
        isBuffering = autoPlay && !resolved.isLocalFile
        audioError = nil

        if autoPlay {
            beginTransitionBackgroundTask()
        } else {
            endTransitionBackgroundTask()
        }

        let item = makePlayerItem(for: resolved.url, isLocalFile: resolved.isLocalFile)
        replaceCurrentQueueItem(with: item)
        applyPlayerAudioProperties()
        observeCurrentItem(item)

        if autoPlay {
            resumeWithRetry(attempt: 0)
        } else {
            player.pause()
            stopTimeObserver()
            updateNowPlaying()
            emitState()
        }

        scheduleNextInQueue()
    }

    private func handleGaplessAdvance(to item: AVPlayerItem, clip: QueuedClip, isLocalFile: Bool) {
        guard tracks.indices.contains(clip.trackIndex), clip.albumSlug == albumSlug else { return }

        // Clear nextQueued & record activeItemID immediately so KVO + DidPlayToEndTime can never double-handle.
        nextQueued = nil
        activeItemID = ObjectIdentifier(item)
        syncActionAtItemEnd()
        cancelScheduledRetries()
        currentIndex = clip.trackIndex
        stage = clip.stage
        pendingSeekTime = nil
        audioError = nil
        isBuffering = wantToPlay && item.status != .readyToPlay && !isLocalFile

        if !isForeground && wantToPlay {
            beginTransitionBackgroundTask()
        }

        if item.status == .failed {
            handleCurrentItemFailure()
            return
        }

        observeCurrentItem(item)

        applyPlayerAudioProperties()
        if wantToPlay && !isInterrupted {
            if player.timeControlStatus == .paused {
                player.play()
            }
            if abs(player.rate - activeRate) > 0.001 {
                player.rate = activeRate
            }
            startTimeObserverIfNeeded()
        }

        updateNowPlaying()
        emitState()
        emitTimeUpdate(overrideTime: 0)
        scheduleNextInQueue()
    }

    private func applyPendingSeekIfNeeded() {
        guard let pending = pendingSeekTime, let item = player.currentItem, item.status == .readyToPlay else {
            return
        }
        let maxDur = currentDuration > 0 ? currentDuration : pending
        let clamped = max(0, min(pending, maxDur))
        pendingSeekTime = nil
        let target = CMTime(seconds: clamped, preferredTimescale: 600)
        player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async {
                self?.updateNowPlaying()
                self?.emitTimeUpdate(overrideTime: clamped)
            }
        }
    }

    private func startPlaybackAtActiveRate() {
        applyPlayerAudioProperties()
        player.play()
        if abs(player.rate - activeRate) > 0.001 {
            player.rate = activeRate
        }
        startTimeObserverIfNeeded()
        updateNowPlaying()
        emitState()
    }

    private func resumeWithRetry(attempt: Int) {
        guard wantToPlay, !isInterrupted else {
            endTransitionBackgroundTask()
            return
        }

        let activated = AudioSessionManager.activate()
        if activated {
            if player.currentItem?.status == .failed, tracks.indices.contains(currentIndex) {
                let resumePos = currentElapsedTime
                pendingSeekTime = resumePos > 0 ? resumePos : nil
                loadTrack(at: currentIndex, stage: stage, autoPlay: true)
                return
            }
            startPlaybackAtActiveRate()
        }

        let delays: [TimeInterval] = [0.4, 0.8, 1.5]
        guard attempt < delays.count else {
            if !activated {
                isBuffering = false
                endTransitionBackgroundTask()
                emitState()
            }
            return
        }

        let delay = delays[attempt]
        retryWorkItem?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            guard self.wantToPlay, !self.isInterrupted else { return }
            if self.player.timeControlStatus == .playing {
                self.endTransitionBackgroundTask()
                return
            }
            if !activated || self.player.timeControlStatus == .paused {
                self.resumeWithRetry(attempt: attempt + 1)
            }
        }
        retryWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    private func cancelScheduledRetries() {
        retryWorkItem?.cancel()
        retryWorkItem = nil
        stallRetryWorkItem?.cancel()
        stallRetryWorkItem = nil
    }

    private func handleTrackEnded() {
        guard tracks.indices.contains(currentIndex) else { return }
        beginTransitionBackgroundTask()

        if stage == .arabic && (translationMode == "urdu" || translationMode == "urdu_footnotes") {
            pendingSeekTime = nil
            loadTrack(at: currentIndex, stage: .urdu, autoPlay: true)
            return
        }

        if stage == .urdu && translationMode == "urdu_footnotes" {
            pendingSeekTime = nil
            loadTrack(at: currentIndex, stage: .footnote, autoPlay: true)
            return
        }

        if repeatMode == "verse" {
            pendingSeekTime = nil
            if stage == .urdu || stage == .footnote {
                loadTrack(at: currentIndex, stage: .arabic, autoPlay: true)
            } else if let currentItem = player.currentItem {
                activeItemID = ObjectIdentifier(currentItem)
                player.seek(to: .zero) { [weak self] _ in
                    DispatchQueue.main.async {
                        guard let self, self.wantToPlay else { return }
                        self.resumeWithRetry(attempt: 0)
                    }
                }
            } else {
                loadTrack(at: currentIndex, stage: .arabic, autoPlay: true)
            }
            return
        }

        next()
    }

    private func computeNextClip(afterIndex index: Int, stage: NativePlaybackStage, allowExistingShuffle: Bool) -> QueuedClip? {
        guard tracks.indices.contains(index) else { return nil }
        let currentTrack = tracks[index]

        if stage == .arabic && (translationMode == "urdu" || translationMode == "urdu_footnotes") {
            return QueuedClip(
                albumSlug: albumSlug,
                trackIndex: index,
                surah: currentTrack.surah,
                ayah: currentTrack.ayah,
                stage: .urdu
            )
        }

        // Footnotes are resolved via JSON availability check + trimmed AVAudioMix in loadTrack (never queued blindly).
        if stage == .urdu && translationMode == "urdu_footnotes" {
            return nil
        }

        if repeatMode == "verse" {
            return QueuedClip(
                albumSlug: albumSlug,
                trackIndex: index,
                surah: currentTrack.surah,
                ayah: currentTrack.ayah,
                stage: .arabic
            )
        }

        if shuffle && tracks.count > 1 {
            if allowExistingShuffle,
               let existing = nextQueued?.clip,
               existing.albumSlug == albumSlug,
               existing.stage == .arabic,
               existing.trackIndex != index,
               tracks.indices.contains(existing.trackIndex) {
                return existing
            }
            var nextIdx = index
            while nextIdx == index {
                nextIdx = Int.random(in: 0..<tracks.count)
            }
            let nextTrack = tracks[nextIdx]
            return QueuedClip(
                albumSlug: albumSlug,
                trackIndex: nextIdx,
                surah: nextTrack.surah,
                ayah: nextTrack.ayah,
                stage: .arabic
            )
        }

        var nextIdx = index + 1
        if nextIdx >= tracks.count && repeatMode == "chapter" {
            nextIdx = 0
        }
        guard tracks.indices.contains(nextIdx) else { return nil }
        let nextTrack = tracks[nextIdx]
        return QueuedClip(
            albumSlug: albumSlug,
            trackIndex: nextIdx,
            surah: nextTrack.surah,
            ayah: nextTrack.ayah,
            stage: .arabic
        )
    }

    private func enqueueNextInPlayer(_ clip: QueuedClip, localUrl: URL) {
        guard let activeItem = player.currentItem else { return }
        clearUpcomingQueuedItems()
        let nextItem = makePlayerItem(for: localUrl, isLocalFile: true)
        player.insert(nextItem, after: activeItem)
        nextQueued = (clip, nextItem, true)
        syncActionAtItemEnd()
    }

    private func enqueueNextRemoteInPlayer(_ clip: QueuedClip, remoteUrl: URL) {
        guard let activeItem = player.currentItem else { return }
        clearUpcomingQueuedItems()
        let nextItem = makePlayerItem(for: remoteUrl, isLocalFile: false)
        player.insert(nextItem, after: activeItem)
        nextQueued = (clip, nextItem, false)
        syncActionAtItemEnd()
    }

    /// Keeps the immediate next clip pre-buffered in `AVQueuePlayer` from a local `file://` URL,
    /// prefetches 2 clips ahead into `Caches/QiraahPrefetch`, and in `+ Notes` mode pre-warms
    /// footnote availability metadata (and WAV cleaning if needed) + next-verse Arabic audio.
    private func scheduleNextInQueue() {
        guard tracks.indices.contains(currentIndex), player.currentItem != nil else {
            clearUpcomingQueuedItems()
            return
        }

        if translationMode == "urdu_footnotes", stage == .arabic || stage == .urdu {
            let currentTrack = tracks[currentIndex]
            let apiBase = translationApiBase
            Task {
                let lookup = await FootnoteAvailabilityCache.shared.lookup(
                    apiBase: apiBase,
                    surah: currentTrack.surah,
                    ayah: currentTrack.ayah
                )
                if lookup.available, let signedUrl = lookup.url, lookup.audioFormat == "wav", lookup.needsWavClean {
                    _ = await CleanFootnoteWavCache.shared.fetchAndClean(
                        surah: currentTrack.surah,
                        ayah: currentTrack.ayah,
                        remoteUrl: signedUrl
                    )
                }
            }
            if let nextArabic = computeNextClip(afterIndex: currentIndex, stage: .footnote, allowExistingShuffle: false),
               tracks.indices.contains(nextArabic.trackIndex) {
                let nextArabicTrack = tracks[nextArabic.trackIndex]
                if localURLFor(track: nextArabicTrack, stage: nextArabic.stage) == nil,
                   let remoteArabicUrl = remoteURLFor(track: nextArabicTrack, stage: nextArabic.stage) {
                    Task {
                        _ = await AudioPrefetchCache.shared.prefetch(
                            edition: nextArabic.stage.rawValue,
                            surah: nextArabic.surah,
                            ayah: nextArabic.ayah,
                            remoteUrl: remoteArabicUrl
                        )
                    }
                }
            }
        }

        guard let next1 = computeNextClip(afterIndex: currentIndex, stage: stage, allowExistingShuffle: true) else {
            queueGeneration += 1
            clearUpcomingQueuedItems()
            if player.timeControlStatus == .playing {
                endTransitionBackgroundTask()
            }
            return
        }

        let alreadyQueuedSame = nextQueued?.clip == next1
            && nextQueued.map({ queued in player.items().contains(where: { $0 === queued.item }) }) == true

        if !alreadyQueuedSame {
            queueGeneration += 1
            clearUpcomingQueuedItems()
            let nextTrack = tracks[next1.trackIndex]
            if let localUrl = localURLFor(track: nextTrack, stage: next1.stage) {
                enqueueNextInPlayer(next1, localUrl: localUrl)
                if player.timeControlStatus == .playing {
                    endTransitionBackgroundTask()
                }
            } else if let remoteUrl = remoteURLFor(track: nextTrack, stage: next1.stage) {
                enqueueNextRemoteInPlayer(next1, remoteUrl: remoteUrl)
                Task {
                    _ = await AudioPrefetchCache.shared.prefetch(
                        edition: next1.stage.rawValue,
                        surah: next1.surah,
                        ayah: next1.ayah,
                        remoteUrl: remoteUrl
                    )
                }
                if player.timeControlStatus == .playing {
                    endTransitionBackgroundTask()
                }
            }
        } else if player.timeControlStatus == .playing {
            endTransitionBackgroundTask()
        }

        // Prefetch 2 clips ahead (e.g. next verse's Arabic while playing current Arabic, or next Urdu while playing current Urdu)
        if let next2 = computeNextClip(afterIndex: next1.trackIndex, stage: next1.stage, allowExistingShuffle: false),
           tracks.indices.contains(next2.trackIndex) {
            let track2 = tracks[next2.trackIndex]
            if localURLFor(track: track2, stage: next2.stage) == nil,
               let remoteUrl2 = remoteURLFor(track: track2, stage: next2.stage) {
                Task {
                    _ = await AudioPrefetchCache.shared.prefetch(
                        edition: next2.stage.rawValue,
                        surah: next2.surah,
                        ayah: next2.ayah,
                        remoteUrl: remoteUrl2
                    )
                }
            }
        }
    }

    private func loadNextBundledChapter(after currentChapterNumber: Int, autoPlay: Bool = true) -> Bool {
        let nextNumber = currentChapterNumber + 1
        let catalogUrl = Bundle.main.bundleURL.appendingPathComponent("public/data/albums.json")
        guard let catalogData = try? Data(contentsOf: catalogUrl),
              let catalog = try? JSONDecoder().decode(BundledCatalog.self, from: catalogData),
              let entry = catalog.albums.first(where: { $0.number == nextNumber }) else {
            return false
        }

        let manifestUrl = Bundle.main.bundleURL.appendingPathComponent("public/data/albums/\(entry.slug).json")
        guard let manifestData = try? Data(contentsOf: manifestUrl),
              let manifest = try? JSONDecoder().decode(BundledAlbumManifest.self, from: manifestData),
              !manifest.tracks.isEmpty else {
            return false
        }

        albumSlug = manifest.slug
        albumNumber = manifest.number
        albumName = manifest.name
        albumEnglishTitle = manifest.englishTitle
        reciterName = manifest.reciter.name
        tracks = manifest.tracks.map {
            NativeAudioTrack(
                surah: $0.surah,
                ayah: $0.ayah,
                verseKey: $0.verseKey,
                title: $0.title,
                remoteUrl: $0.remoteUrl,
                durationSeconds: $0.durationSeconds
            )
        }
        nextQueued = nil
        pendingSeekTime = nil
        loadTrack(at: 0, stage: .arabic, autoPlay: autoPlay)
        return true
    }

    // MARK: - Observers & System Notifications

    private func observePlayer() {
        statusObserver = player.observe(\.timeControlStatus, options: [.new]) { [weak self] observed, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                switch observed.timeControlStatus {
                case .playing:
                    self.isBuffering = false
                    self.retryWorkItem?.cancel()
                    self.retryWorkItem = nil
                    self.endTransitionBackgroundTask()
                    if abs(observed.rate - self.activeRate) > 0.001 {
                        observed.rate = self.activeRate
                    }
                    self.startTimeObserverIfNeeded()
                case .waitingToPlayAtSpecifiedRate:
                    if observed.reasonForWaitingToPlay == .noItemToPlay && self.footnoteTask == nil {
                        self.isBuffering = false
                    } else {
                        self.isBuffering = self.wantToPlay
                    }
                case .paused:
                    if !self.wantToPlay {
                        self.isBuffering = false
                        self.stopTimeObserver()
                    }
                @unknown default:
                    break
                }
                self.updateNowPlaying()
                self.emitState()
            }
        }

        currentItemObserver = player.observe(\.currentItem, options: [.new]) { [weak self] observed, _ in
            DispatchQueue.main.async {
                guard let self, !self.isReplacingQueue else { return }
                if let newItem = observed.currentItem {
                    guard let queued = self.nextQueued, newItem === queued.item else {
                        return
                    }
                    self.handleGaplessAdvance(to: newItem, clip: queued.clip, isLocalFile: queued.isLocalFile)
                    return
                }
                // Defensive recovery if AVQueuePlayer unexpectedly emptied the queue at EOF
                if self.wantToPlay && !self.isInterrupted && self.footnoteTask == nil && self.activeItemID != nil {
                    self.activeItemID = nil
                    self.syncActionAtItemEnd()
                    self.handleTrackEnded()
                }
            }
        }
    }

    private func observeSystemNotifications() {
        let center = NotificationCenter.default

        notificationObservers.append(
            center.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] notification in
                guard let item = notification.object as? AVPlayerItem else { return }
                MainActor.assumeIsolated {
                    guard let self else { return }
                    if let queued = self.nextQueued, self.player.currentItem === queued.item {
                        self.handleGaplessAdvance(to: queued.item, clip: queued.clip, isLocalFile: queued.isLocalFile)
                        return
                    }
                    let isCurrentOrActive = self.player.currentItem === item
                        || self.activeItemID == ObjectIdentifier(item)
                    guard isCurrentOrActive else { return }
                    if let queued = self.nextQueued, self.player.items().contains(where: { $0 === queued.item }) {
                        self.player.advanceToNextItem()
                        if self.player.currentItem === queued.item {
                            self.handleGaplessAdvance(to: queued.item, clip: queued.clip, isLocalFile: queued.isLocalFile)
                        }
                        return
                    }
                    self.activeItemID = nil
                    self.handleTrackEnded()
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: .AVPlayerItemPlaybackStalled, object: nil, queue: .main) { [weak self] notification in
                guard let item = notification.object as? AVPlayerItem else { return }
                DispatchQueue.main.async {
                    guard let self, self.player.currentItem === item, self.wantToPlay, !self.isInterrupted else { return }
                    self.isBuffering = true
                    self.emitState()
                    self.stallRetryWorkItem?.cancel()
                    let work = DispatchWorkItem { [weak self] in
                        guard let self, self.wantToPlay, !self.isInterrupted else { return }
                        if self.player.timeControlStatus != .playing {
                            self.resumeWithRetry(attempt: 0)
                        }
                    }
                    self.stallRetryWorkItem = work
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.0, execute: work)
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: nil, queue: .main) { [weak self] notification in
                guard let item = notification.object as? AVPlayerItem else { return }
                DispatchQueue.main.async {
                    guard let self, self.player.currentItem === item else { return }
                    self.handleCurrentItemFailure()
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] notification in
                DispatchQueue.main.async {
                    self?.handleAudioSessionInterruption(notification)
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] notification in
                DispatchQueue.main.async {
                    self?.handleRouteChange(notification)
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
                DispatchQueue.main.async {
                    self?.handleMediaServicesReset()
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.isForeground = false
                    self.stopTimeObserver()
                }
            }
        )

        notificationObservers.append(
            center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.isForeground = true
                    if self.wantToPlay && !self.isInterrupted {
                        self.startTimeObserverIfNeeded()
                    }
                    self.emitState()
                    self.emitTimeUpdate()
                }
            }
        )
    }

    private func handleAudioSessionInterruption(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let typeRaw = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else {
            return
        }

        switch type {
        case .began:
            // Ignore app-suspension notifications that are not real audio interruptions.
            if let reasonRaw = userInfo[AVAudioSessionInterruptionReasonKey] as? UInt,
               AVAudioSession.InterruptionReason(rawValue: reasonRaw) == .appWasSuspended {
                return
            }
            guard !tracks.isEmpty else { return }
            isInterrupted = true
            if wantToPlay || player.timeControlStatus != .paused {
                resumeAfterInterruption = true
            }
            cancelScheduledRetries()
            player.pause()
            stopTimeObserver()
            updateNowPlaying()
            emitState()

        case .ended:
            let optionsRaw = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw)
            let shouldResume = options.contains(.shouldResume)
            let wasInterruptedPlaying = resumeAfterInterruption
            isInterrupted = false
            resumeAfterInterruption = false

            if wasInterruptedPlaying && shouldResume && wantToPlay {
                beginTransitionBackgroundTask()
                resumeWithRetry(attempt: 0)
            } else if wasInterruptedPlaying && !shouldResume {
                wantToPlay = false
                isBuffering = false
                updateNowPlaying()
                emitState()
            }

        @unknown default:
            break
        }
    }

    private func handleRouteChange(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let reasonRaw = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: reasonRaw) else {
            return
        }

        switch reason {
        case .oldDeviceUnavailable:
            // Pause when external audio output (headphones, Bluetooth, CarAudio) disconnects
            if let previousRoute = userInfo[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription {
                let externalPorts: Set<AVAudioSession.Port> = [
                    .headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .carAudio, .usbAudio, .airPlay
                ]
                let hadExternal = previousRoute.outputs.contains { externalPorts.contains($0.portType) }
                let nowBuiltInOnly = AVAudioSession.sharedInstance().currentRoute.outputs.allSatisfy {
                    $0.portType == .builtInSpeaker || $0.portType == .builtInReceiver
                }
                if hadExternal && nowBuiltInOnly && wantToPlay {
                    pause()
                }
            }

        case .categoryChange, .override, .newDeviceAvailable:
            // Recover cleanly if a car Bluetooth HFP->A2DP route switch (e.g., Waze/Google Maps over HFP)
            // transiently paused AVPlayer while playback should remain active.
            if wantToPlay && !isInterrupted && player.timeControlStatus == .paused {
                beginTransitionBackgroundTask()
                resumeWithRetry(attempt: 0)
            }

        default:
            break
        }
    }

    private func handleMediaServicesReset() {
        AudioSessionManager.configureCategory()
        if !tracks.isEmpty && tracks.indices.contains(currentIndex) {
            unregisterRemoteCommands()
            registerRemoteCommands()
            if wantToPlay && !isInterrupted {
                let resumePosition = currentElapsedTime
                pendingSeekTime = resumePosition > 0 ? resumePosition : nil
                loadTrack(at: currentIndex, stage: stage, autoPlay: true)
            }
        }
    }

    // MARK: - Background Task & Periodic Time Observer

    private func beginTransitionBackgroundTask() {
        endTransitionBackgroundTask()
        transitionBackgroundTask = UIApplication.shared.beginBackgroundTask(withName: "QiraahAudioTransition") { [weak self] in
            DispatchQueue.main.async {
                self?.endTransitionBackgroundTask()
            }
        }
    }

    private func endTransitionBackgroundTask() {
        guard transitionBackgroundTask != .invalid else { return }
        let taskId = transitionBackgroundTask
        transitionBackgroundTask = .invalid
        UIApplication.shared.endBackgroundTask(taskId)
    }

    private func startTimeObserverIfNeeded() {
        guard isForeground, timeObserverToken == nil else { return }
        let interval = CMTime(seconds: 0.033, preferredTimescale: 600)
        timeObserverToken = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
            DispatchQueue.main.async {
                self?.emitTimeUpdate()
            }
        }
    }

    private func stopTimeObserver() {
        guard let token = timeObserverToken else { return }
        player.removeTimeObserver(token)
        timeObserverToken = nil
    }

    private func emitState() {
        onStateChange?(stateSnapshot())
    }

    private func emitTimeUpdate(overrideTime: Double? = nil) {
        guard isForeground else { return }
        onTimeUpdate?([
            "currentTime": overrideTime ?? currentElapsedTime,
            "duration": currentDuration,
        ])
    }

    // MARK: - Lock Screen / Control Center Now Playing & Remote Commands

    private func loadBundledArtwork() -> MPMediaItemArtwork? {
        let iconUrl = Bundle.main.bundleURL.appendingPathComponent("public/icon-512.png")
        guard let image = UIImage(contentsOfFile: iconUrl.path) else { return nil }
        return MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }

    private func updateNowPlaying() {
        guard tracks.indices.contains(currentIndex) else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }

        let track = tracks[currentIndex]
        let baseTitle = track.title.hasPrefix(albumName) ? track.title : "\(albumName) — \(track.title)"
        let title = stage == .footnote
            ? "\(baseTitle) (Footnote)"
            : stage == .urdu
                ? "\(baseTitle) (Urdu)"
                : baseTitle
        let artist = stage == .footnote
            ? "Urdu Footnote • Tafseer-e-Sagheer"
            : stage == .urdu
                ? "Urdu Translation • Tafseer-e-Sagheer"
                : reciterName
        let paddedNumber = String(format: "%03d", albumNumber)
        let albumTitle = albumEnglishTitle.isEmpty
            ? "\(paddedNumber) • \(albumName)"
            : "\(paddedNumber) • \(albumName) (\(albumEnglishTitle))"

        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: artist,
            MPMediaItemPropertyAlbumTitle: albumTitle,
            MPMediaItemPropertyPlaybackDuration: currentDuration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: currentElapsedTime,
            MPNowPlayingInfoPropertyPlaybackRate: player.timeControlStatus == .playing ? activeRate : 0.0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: activeRate,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        if let cachedArtwork {
            info[MPMediaItemPropertyArtwork] = cachedArtwork
        }

        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        if #available(iOS 13.0, *) {
            MPNowPlayingInfoCenter.default().playbackState = isEffectivelyPlaying ? .playing : .paused
        }
    }

    private func registerRemoteCommands() {
        guard commandTargets.isEmpty else { return }

        // Keep Next/Previous Verse buttons visible on Lock Screen & steering wheel controls
        remote.skipForwardCommand.isEnabled = false
        remote.skipBackwardCommand.isEnabled = false

        addCommand(remote.playCommand) { $0.play() }
        addCommand(remote.pauseCommand) { $0.pause() }
        addCommand(remote.togglePlayPauseCommand) { player in
            if player.isEffectivelyPlaying {
                player.pause()
            } else {
                player.play()
            }
        }
        addCommand(remote.nextTrackCommand) { $0.next() }
        addCommand(remote.previousTrackCommand) { $0.previous() }

        remote.changePlaybackPositionCommand.isEnabled = true
        let seekTarget = remote.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            DispatchQueue.main.async {
                self?.seek(to: positionEvent.positionTime)
            }
            return .success
        }
        commandTargets.append((remote.changePlaybackPositionCommand, seekTarget))
    }

    private func unregisterRemoteCommands() {
        for (command, target) in commandTargets {
            command.removeTarget(target)
        }
        commandTargets.removeAll()
    }

    private func addCommand(_ command: MPRemoteCommand, action: @escaping (NativeAudioPlayer) -> Void) {
        command.isEnabled = true
        let target = command.addTarget { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, !self.tracks.isEmpty else { return }
                action(self)
            }
            return .success
        }
        commandTargets.append((command, target))
    }
}
