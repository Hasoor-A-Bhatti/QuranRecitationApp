import AVFoundation
import MediaPlayer
import UIKit
import WebKit

private struct CarPlayAlbum: Decodable {
    struct Reciter: Decodable {
        let name: String
    }

    struct Verse: Decodable {
        let surah: Int
        let ayah: Int
        let remoteUrl: URL
        let durationSeconds: Double
    }

    let name: String
    let reciter: Reciter
    let tracks: [Verse]
}

@MainActor
final class CarPlayPlayer {
    static let shared = CarPlayPlayer()

    weak var webView: WKWebView? {
        didSet {
            if album != nil {
                webView?.setAllMediaPlaybackSuspended(true, completionHandler: nil)
            }
        }
    }

    private let player = AVPlayer()
    private let remote = MPRemoteCommandCenter.shared()
    private var commandTargets: [(MPRemoteCommand, Any)] = []
    private var statusObserver: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    private var interruptionObserver: NSObjectProtocol?
    private var itemObserver: NSKeyValueObservation?
    private var album: CarPlayAlbum?
    private var trackIndex = 0
    private var playbackRequest = 0
    private var wantToPlay = false
    private var isInterrupted = false
    private var resumeAfterInterruption = false

    private init() {
        statusObserver = player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.updateNowPlaying() }
        }
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main
        ) { [weak self] notification in
            guard let item = notification.object as? AVPlayerItem else { return }
            DispatchQueue.main.async {
                guard let self, self.player.currentItem === item else { return }
                if let verse = self.album?.tracks[self.trackIndex] {
                    NativeAudioPlayer.shared.recordCompletedVerse(surah: verse.surah, ayah: verse.ayah)
                }
                if self.hasNextTrack {
                    self.loadTrack(at: self.trackIndex + 1)
                } else {
                    self.wantToPlay = false
                    self.player.pause()
                    self.rewind()
                }
            }
        }
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
        ) { [weak self] notification in
            DispatchQueue.main.async {
                self?.handleInterruption(notification)
            }
        }
    }

    func playSurah(slug: String) -> Bool {
        let url = Bundle.main.bundleURL.appendingPathComponent("public/data/albums/\(slug).json")
        guard let data = try? Data(contentsOf: url),
              let selected = try? JSONDecoder().decode(CarPlayAlbum.self, from: data),
              !selected.tracks.isEmpty else { return false }

        playbackRequest += 1
        let request = playbackRequest
        NativeAudioPlayer.shared.yieldToCarPlay()
        player.pause()
        album = selected
        wantToPlay = true
        resumeAfterInterruption = false
        let start: @MainActor @Sendable () -> Void = { [weak self] in
            guard let self, request == self.playbackRequest else { return }
            self.registerRemoteCommands()
            self.loadTrack(at: 0)
        }

        if let webView {
            webView.pauseAllMediaPlayback { [weak self, weak webView] in
                guard let self, let webView, request == self.playbackRequest else { return }
                webView.setAllMediaPlaybackSuspended(true, completionHandler: start)
            }
        } else {
            start()
        }
        return true
    }

    func pauseForSleepTimer() {
        guard album != nil else { return }
        wantToPlay = false
        resumeAfterInterruption = false
        player.pause()
        updateNowPlaying()
    }

    func handOffToPhone(completion: @escaping @MainActor @Sendable () -> Void) {
        guard album != nil else {
            completion()
            return
        }

        playbackRequest += 1
        album = nil
        wantToPlay = false
        isInterrupted = false
        resumeAfterInterruption = false
        player.pause()
        player.replaceCurrentItem(with: nil)
        itemObserver = nil
        for (command, target) in commandTargets {
            command.removeTarget(target)
        }
        commandTargets.removeAll()
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        if let webView {
            webView.setAllMediaPlaybackSuspended(false, completionHandler: completion)
        } else {
            completion()
        }
    }

    private var hasNextTrack: Bool {
        guard let album else { return false }
        return trackIndex + 1 < album.tracks.count
    }

    private func loadTrack(at index: Int) {
        guard let album, album.tracks.indices.contains(index) else { return }
        trackIndex = index
        let verse = album.tracks[index]
        let url = OfflineStore.shared.localURL(edition: "arabic", surah: verse.surah, ayah: verse.ayah) ?? verse.remoteUrl
        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        itemObserver = item.observe(\.status, options: [.new]) { [weak self] observed, _ in
            DispatchQueue.main.async {
                guard let self, self.player.currentItem === observed else { return }
                if observed.status == .failed {
                    self.player.pause()
                }
                self.updateNowPlaying()
            }
        }
        resume()
    }

    private func playCurrentTrack() {
        if player.currentItem?.status == .failed {
            loadTrack(at: trackIndex)
        } else {
            resume()
        }
    }

    private func resume() {
        wantToPlay = true
        isInterrupted = false
        let req = playbackRequest
        AudioSessionManager.activateAsync { [weak self] activated in
            guard let self, activated, self.wantToPlay, !self.isInterrupted, self.playbackRequest == req else { return }
            self.player.play()
            self.updateNowPlaying()
        }
    }

    private func handleInterruption(_ notification: Notification) {
        guard album != nil,
              let userInfo = notification.userInfo,
              let typeRaw = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else {
            return
        }
        switch type {
        case .began:
            if let reasonRaw = userInfo[AVAudioSessionInterruptionReasonKey] as? UInt,
               AVAudioSession.InterruptionReason(rawValue: reasonRaw) == .appWasSuspended {
                return
            }
            isInterrupted = true
            if wantToPlay || player.timeControlStatus != .paused {
                resumeAfterInterruption = true
            }
            player.pause()
            updateNowPlaying()
        case .ended:
            let optionsRaw = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let shouldResume = AVAudioSession.InterruptionOptions(rawValue: optionsRaw).contains(.shouldResume)
            let wasInterruptedPlaying = resumeAfterInterruption
            isInterrupted = false
            resumeAfterInterruption = false
            if wasInterruptedPlaying && shouldResume && wantToPlay {
                let req = playbackRequest
                AudioSessionManager.activateAsync { [weak self] activated in
                    guard let self, activated, self.wantToPlay, !self.isInterrupted, self.playbackRequest == req else { return }
                    self.player.play()
                    self.updateNowPlaying()
                }
            } else if wasInterruptedPlaying && !shouldResume {
                wantToPlay = false
                updateNowPlaying()
            }
        @unknown default:
            break
        }
    }

    private func rewind() {
        player.seek(to: .zero) { [weak self] _ in
            DispatchQueue.main.async { self?.updateNowPlaying() }
        }
    }

    private func updateNowPlaying() {
        guard let album, album.tracks.indices.contains(trackIndex), let item = player.currentItem else { return }
        let verse = album.tracks[trackIndex]
        let elapsed = player.currentTime().seconds
        let actualDuration = item.duration.seconds
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: "\(album.name) · Ayah \(verse.ayah)",
            MPMediaItemPropertyArtist: album.reciter.name,
            MPMediaItemPropertyAlbumTitle: album.name,
            MPMediaItemPropertyPlaybackDuration: actualDuration.isFinite ? actualDuration : verse.durationSeconds,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed.isFinite ? elapsed : 0,
            MPNowPlayingInfoPropertyPlaybackRate: player.timeControlStatus == .playing ? player.rate : 0,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        remote.nextTrackCommand.isEnabled = hasNextTrack
        remote.previousTrackCommand.isEnabled = true
    }

    private func registerRemoteCommands() {
        guard commandTargets.isEmpty else { return }
        addCommand(remote.playCommand) { $0.playCurrentTrack() }
        addCommand(remote.pauseCommand) {
            $0.wantToPlay = false
            $0.player.pause()
            $0.updateNowPlaying()
        }
        addCommand(remote.togglePlayPauseCommand) {
            if $0.player.timeControlStatus == .paused {
                $0.playCurrentTrack()
            } else {
                $0.wantToPlay = false
                $0.player.pause()
                $0.updateNowPlaying()
            }
        }
        addCommand(remote.nextTrackCommand) {
            if $0.hasNextTrack {
                $0.loadTrack(at: $0.trackIndex + 1)
            }
        }
        addCommand(remote.previousTrackCommand) {
            if $0.trackIndex > 0 {
                $0.loadTrack(at: $0.trackIndex - 1)
            } else {
                $0.rewind()
            }
        }
    }

    private func addCommand(_ command: MPRemoteCommand, action: @escaping (CarPlayPlayer) -> Void) {
        command.isEnabled = true
        let target = command.addTarget { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, self.album != nil else { return }
                action(self)
            }
            return .success
        }
        commandTargets.append((command, target))
    }
}
