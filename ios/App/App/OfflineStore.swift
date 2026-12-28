import Foundation
import UIKit

/// One audio file to keep on the device: a verse in a given edition ("arabic" or "urdu").
struct OfflineItem {
    let edition: String
    let surah: Int
    let ayah: Int
    let sourceUrl: URL
}

/// Stores verse audio on disk for offline playback.
///
/// Layout: Application Support/OfflineAudio/<edition>/<SSS>/<VVV>.mp3 (excluded from iCloud backup).
/// NativeAudioPlayer and CarPlayPlayer call `localURL` first and fall back to streaming.
final class OfflineStore {
    static let shared = OfflineStore()

    static let editions = ["arabic", "urdu"]

    /// Progress events for the JS layer: jobId, completed, failed, total, state (running|done|cancelled).
    var onProgress: (([String: Any]) -> Void)?

    private let fileManager = FileManager.default
    private let rootDir: URL
    private let session: URLSession
    private var jobs: [String: Task<Void, Never>] = [:]
    private var backgroundTasks: [String: UIBackgroundTaskIdentifier] = [:]
    private let maxConcurrent = 4

    private init() {
        let base = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        rootDir = base.appendingPathComponent("OfflineAudio", isDirectory: true)
        try? fileManager.createDirectory(at: rootDir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var mutableRoot = rootDir
        try? mutableRoot.setResourceValues(values)

        let config = URLSessionConfiguration.default
        config.httpMaximumConnectionsPerHost = maxConcurrent
        config.timeoutIntervalForRequest = 60
        config.waitsForConnectivity = false
        session = URLSession(configuration: config)
    }

    // MARK: - Lookup

    func fileURL(edition: String, surah: Int, ayah: Int) -> URL {
        rootDir
            .appendingPathComponent(edition, isDirectory: true)
            .appendingPathComponent(String(format: "%03d", surah), isDirectory: true)
            .appendingPathComponent(String(format: "%03d.mp3", ayah))
    }

    func localURL(edition: String, surah: Int, ayah: Int) -> URL? {
        let url = fileURL(edition: edition, surah: surah, ayah: ayah)
        return fileManager.fileExists(atPath: url.path) ? url : nil
    }

    /// Every stored verse per edition as "surah:ayah" keys, plus total bytes on disk.
    func snapshot() -> [String: Any] {
        var result: [String: Any] = [:]
        var totalBytes: Int64 = 0
        for edition in Self.editions {
            var keys: [String] = []
            let editionDir = rootDir.appendingPathComponent(edition, isDirectory: true)
            let surahDirs = (try? fileManager.contentsOfDirectory(at: editionDir, includingPropertiesForKeys: nil)) ?? []
            for surahDir in surahDirs {
                guard let surah = Int(surahDir.lastPathComponent) else { continue }
                let files = (try? fileManager.contentsOfDirectory(
                    at: surahDir,
                    includingPropertiesForKeys: [.fileSizeKey]
                )) ?? []
                for file in files where file.pathExtension == "mp3" {
                    guard let ayah = Int(file.deletingPathExtension().lastPathComponent) else { continue }
                    keys.append("\(surah):\(ayah)")
                    let size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                    totalBytes += Int64(size)
                }
            }
            result[edition] = keys
        }
        result["totalBytes"] = totalBytes
        return result
    }

    // MARK: - Mutations

    func remove(verses: [(surah: Int, ayah: Int)]) {
        for verse in verses {
            for edition in Self.editions {
                try? fileManager.removeItem(at: fileURL(edition: edition, surah: verse.surah, ayah: verse.ayah))
            }
        }
    }

    func removeAll() {
        for (_, task) in jobs { task.cancel() }
        jobs.removeAll()
        for edition in Self.editions {
            try? fileManager.removeItem(at: rootDir.appendingPathComponent(edition, isDirectory: true))
        }
    }

    func cancel(jobId: String) {
        jobs[jobId]?.cancel()
    }

    /// Downloads every item not already on disk, at most `maxConcurrent` at a time. Must be called on main.
    func download(jobId: String, items: [OfflineItem]) {
        jobs[jobId]?.cancel()

        let total = items.count
        let pending = items.filter { localURL(edition: $0.edition, surah: $0.surah, ayah: $0.ayah) == nil }
        let alreadyDone = total - pending.count

        // A background task buys extra time if the user leaves the app mid-download.
        endBackgroundTask(jobId: jobId)
        backgroundTasks[jobId] = UIApplication.shared.beginBackgroundTask(withName: "offline-\(jobId)") { [weak self] in
            self?.endBackgroundTask(jobId: jobId)
        }

        emit(jobId: jobId, completed: alreadyDone, failed: 0, total: total, state: "running")

        let task = Task.detached(priority: .utility) { [weak self] in
            guard let self else { return }
            var completed = alreadyDone
            var failed = 0
            var iterator = pending.makeIterator()

            await withTaskGroup(of: Bool.self) { group in
                for _ in 0..<self.maxConcurrent {
                    guard let item = iterator.next() else { break }
                    group.addTask { await self.fetch(item) }
                }
                while let ok = await group.next() {
                    if ok { completed += 1 } else { failed += 1 }
                    self.emit(jobId: jobId, completed: completed, failed: failed, total: total, state: "running")
                    if Task.isCancelled {
                        group.cancelAll()
                        continue
                    }
                    if let item = iterator.next() {
                        group.addTask { await self.fetch(item) }
                    }
                }
            }

            let state = Task.isCancelled ? "cancelled" : "done"
            self.emit(jobId: jobId, completed: completed, failed: failed, total: total, state: state)
            await MainActor.run {
                self.jobs[jobId] = nil
                self.endBackgroundTask(jobId: jobId)
            }
        }
        jobs[jobId] = task
    }

    // MARK: - Internals

    private func fetch(_ item: OfflineItem) async -> Bool {
        if Task.isCancelled { return false }
        let destination = fileURL(edition: item.edition, surah: item.surah, ayah: item.ayah)
        for attempt in 0..<3 {
            if Task.isCancelled { return false }
            do {
                let (tempUrl, response) = try await session.download(from: item.sourceUrl)
                guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                    try? fileManager.removeItem(at: tempUrl)
                    throw URLError(.badServerResponse)
                }
                // The translation API answers errors with JSON; never store those as audio.
                if let type = http.value(forHTTPHeaderField: "Content-Type"), type.contains("json") {
                    try? fileManager.removeItem(at: tempUrl)
                    throw URLError(.cannotDecodeContentData)
                }
                try fileManager.createDirectory(
                    at: destination.deletingLastPathComponent(),
                    withIntermediateDirectories: true
                )
                if fileManager.fileExists(atPath: destination.path) {
                    try fileManager.removeItem(at: destination)
                }
                try fileManager.moveItem(at: tempUrl, to: destination)
                return true
            } catch {
                if attempt < 2 {
                    try? await Task.sleep(nanoseconds: UInt64(attempt + 1) * 700_000_000)
                }
            }
        }
        return false
    }

    private func endBackgroundTask(jobId: String) {
        if let id = backgroundTasks.removeValue(forKey: jobId), id != .invalid {
            UIApplication.shared.endBackgroundTask(id)
        }
    }

    private func emit(jobId: String, completed: Int, failed: Int, total: Int, state: String) {
        let payload: [String: Any] = [
            "jobId": jobId,
            "completed": completed,
            "failed": failed,
            "total": total,
            "state": state,
        ]
        DispatchQueue.main.async { [weak self] in
            self?.onProgress?(payload)
        }
    }
}
