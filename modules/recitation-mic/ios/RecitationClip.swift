import AVFoundation
import CryptoKit
import ExpoModulesCore
import QuartzCore

/// What the clip player tells the module: events for JavaScript, the microphone's feed gated while the
/// sheikh plays, and a line for the diagnostics log.
protocol RecitationClipHost: AnyObject {
  func clipEvent(_ name: String, _ body: [String: Any?])
  func clipWillPlay()
  func clipGate(_ on: Bool)
  func clipDiag(_ line: String)
}

/// The sheikh's voice in a memorization test, played natively: no expo-audio, no JavaScript-thread call.
///
/// - The recording is fetched once (or found in the cache) on a background URLSession, then played with
///   an AVAudioPlayer in the session the test already holds (play and record): no category change, no
///   setActive, no engine stop or start.
/// - Everything runs on `queue` (the module runs playClip and stopClip on it); the player is made on a
///   queue of its own, so a large file never holds up a stop.
/// - Every wait has an end: the file (`wait` seconds), the player not moving (3 s), the clip running
///   past its length (4 s over). Each clip's promise is resolved exactly once: "done", "stopped",
///   "failed" or "timeout".
final class RecitationClipPlayer: NSObject, AVAudioPlayerDelegate {
  let queue = DispatchQueue(label: "recitation.clip", qos: .userInitiated)
  private let makeQueue = DispatchQueue(label: "recitation.clip.make", qos: .userInitiated)
  private let cache = RecitationClipCache()
  weak var host: RecitationClipHost?

  private static let tick: TimeInterval = 0.06
  private static let stuckAfter: CFTimeInterval = 3
  private static let overBy: CFTimeInterval = 4
  private static let fade: TimeInterval = 0.14

  private struct Current {
    let id: Int
    let promise: Promise
    let from: Double
    let to: Double
  }

  // ---- queue only
  private var player: AVAudioPlayer?
  private var playerURL: URL?
  private var current: Current?
  private var token = 0
  private var timer: DispatchSourceTimer?
  private var started = false
  private var fading = false
  private var startedAt: CFTimeInterval = 0
  private var movedAt: CFTimeInterval = 0
  private var lastAt: TimeInterval = -1

  /// On `queue`: plays `from` to `to` (seconds) of the recording at `uri`, resolving as it ends.
  func play(id: Int, uri: String, from: Double, to: Double, wait: Double, promise: Promise) {
    finish("stopped")
    token += 1
    let mine = token
    current = Current(id: id, promise: promise, from: max(0, from), to: max(from, to))
    host?.clipDiag("clip \(id) load \(Self.short(uri)) \(Self.fmt(from))-\(Self.fmt(to))s")
    // The file not ready in time: given up on for this clip (the download goes on, for the next).
    queue.asyncAfter(deadline: .now() + max(0.5, wait)) { [weak self] in
      guard let self, self.token == mine, self.current != nil, !self.started else { return }
      self.finish("timeout")
    }
    cache.file(for: uri) { [weak self] url, problem in
      guard let self else { return }
      self.queue.async {
        guard self.token == mine, self.current != nil else { return }
        guard let url else {
          self.host?.clipDiag("clip \(id) file failed: \(problem ?? "unknown")")
          self.finish("failed")
          return
        }
        self.prepare(url, token: mine)
      }
    }
  }

  /// On `queue`: the clip `upTo` or any before it stopped (never a later one asked for since).
  /// `release`: the player let go of too (the test closing).
  func stop(upTo: Int, release: Bool) {
    if let c = current, c.id <= upTo { finish("stopped") }
    if release {
      player?.stop()
      player = nil
      playerURL = nil
    }
  }

  /// On `queue`: the recording fetched ahead, so its clip plays at once.
  func prefetch(_ uri: String) {
    cache.file(for: uri) { [weak self] url, problem in
      self?.host?.clipDiag(url != nil ? "clip prefetched \(Self.short(uri))" : "clip prefetch failed: \(problem ?? "unknown")")
    }
  }

  // MARK: - Playing

  private func prepare(_ url: URL, token mine: Int) {
    if let p = player, playerURL == url {
      start(p, token: mine)
      return
    }
    makeQueue.async { [weak self] in
      let made: AVAudioPlayer?
      let problem: String
      do {
        let p = try AVAudioPlayer(contentsOf: url)
        p.prepareToPlay()
        made = p
        problem = ""
      } catch {
        made = nil
        problem = error.localizedDescription
      }
      guard let self else { return }
      self.queue.async {
        guard self.token == mine, let c = self.current else { return }
        guard let p = made else {
          self.host?.clipDiag("clip \(c.id) player failed: \(problem)")
          self.finish("failed")
          return
        }
        self.player?.stop()
        self.player = p
        self.playerURL = url
        self.start(p, token: mine)
      }
    }
  }

  private func start(_ p: AVAudioPlayer, token mine: Int) {
    guard let c = current else { return }
    p.delegate = self
    p.pause()
    p.currentTime = min(c.from, max(0, p.duration - 0.05))
    p.volume = 1
    host?.clipWillPlay()
    host?.clipGate(true)
    started = true
    fading = false
    guard p.play() else {
      host?.clipDiag("clip \(c.id) play() refused")
      finish("failed")
      return
    }
    let now = CACurrentMediaTime()
    startedAt = now
    movedAt = now
    lastAt = p.currentTime
    host?.clipDiag("clip \(c.id) play at \(Self.fmt(p.currentTime))s of \(Self.fmt(p.duration))s")
    let t = DispatchSource.makeTimerSource(queue: queue)
    t.schedule(deadline: .now() + Self.tick, repeating: Self.tick, leeway: .milliseconds(10))
    t.setEventHandler { [weak self] in self?.step(token: mine) }
    timer = t
    t.resume()
  }

  private func step(token mine: Int) {
    guard token == mine, let c = current, let p = player else { return }
    let now = CACurrentMediaTime()
    let at = p.currentTime
    if at > lastAt + 0.001 {
      lastAt = at
      movedAt = now
    }
    host?.clipEvent("onClipProgress", ["id": c.id, "ms": at * 1000])
    if at >= c.to - 0.04 { return finish("done") }
    if !p.isPlaying && now - startedAt > 0.3 {
      // Stopped under it: the file's end is its end; anything else (a call, Siri) a failure.
      return finish(at >= p.duration - 0.2 ? "done" : "failed")
    }
    if now - movedAt > Self.stuckAfter { return finish("failed") }
    if now - startedAt > (c.to - c.from) + Self.overBy { return finish("done") }
    let left = c.to - at
    if !fading && left < Self.fade {
      fading = true
      p.setVolume(0, fadeDuration: max(0.01, left))
    }
  }

  /// The clip ended, however it ended: its promise resolved once, the event sent, the feed let go.
  private func finish(_ reason: String) {
    guard let c = current else { return }
    current = nil
    token += 1
    timer?.cancel()
    timer = nil
    // Kept for the next clip of the same recording; only paused.
    player?.pause()
    if started { host?.clipGate(false) }
    started = false
    fading = false
    c.promise.resolve(reason)
    host?.clipEvent("onClipEnded", ["id": c.id, "reason": reason])
    host?.clipDiag("clip \(c.id) \(reason)")
  }

  // MARK: - AVAudioPlayerDelegate (called on the main thread: moved to the queue at once)

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    queue.async { [weak self] in
      guard let self, self.player === player, self.current != nil else { return }
      self.finish(flag ? "done" : "failed")
    }
  }

  func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    queue.async { [weak self] in
      guard let self, self.player === player, self.current != nil else { return }
      self.host?.clipDiag("clip decode error: \(error?.localizedDescription ?? "unknown")")
      self.finish("failed")
    }
  }

  private static func fmt(_ s: Double) -> String { String(format: "%.2f", s) }

  private static func short(_ uri: String) -> String {
    let last = uri.split(separator: "/").last.map(String.init) ?? uri
    return String(last.prefix(40))
  }
}

/// Recordings kept in Caches/recitation-clips, fetched once on a background URLSession. Callers asking
/// for one already on its way wait on the same download. The folder is kept under 400 MB, oldest first.
final class RecitationClipCache {
  private let queue = DispatchQueue(label: "recitation.clip.cache", qos: .utility)
  private var waiting: [String: [(URL?, String?) -> Void]] = [:]
  private let session: URLSession = {
    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 20
    config.timeoutIntervalForResource = 300
    config.waitsForConnectivity = false
    return URLSession(configuration: config)
  }()
  private let dir: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("recitation-clips", isDirectory: true)
  private static let maxBytes: Int64 = 400 * 1024 * 1024

  /// The recording on the device, `done` called once (on any queue) with its file, or nil and why.
  func file(for uri: String, done: @escaping (URL?, String?) -> Void) {
    if uri.hasPrefix("/") || uri.hasPrefix("file://") {
      let url = uri.hasPrefix("/") ? URL(fileURLWithPath: uri) : (URL(string: uri) ?? URL(fileURLWithPath: String(uri.dropFirst(7))))
      let there = FileManager.default.fileExists(atPath: url.path)
      done(there ? url : nil, there ? nil : "no file at \(url.path)")
      return
    }
    guard let remote = URL(string: uri) else {
      done(nil, "bad address")
      return
    }
    let ext = remote.pathExtension.isEmpty ? "mp3" : remote.pathExtension
    let name = Insecure.MD5.hash(data: Data(uri.utf8)).map { String(format: "%02x", $0) }.joined()
    let local = dir.appendingPathComponent("\(name).\(ext)")
    let dir = self.dir
    queue.async { [weak self] in
      guard let self else { return }
      if FileManager.default.fileExists(atPath: local.path) {
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: local.path)
        done(local, nil)
        return
      }
      if self.waiting[uri] != nil {
        self.waiting[uri]?.append(done)
        return
      }
      self.waiting[uri] = [done]
      let task = self.session.downloadTask(with: remote) { [weak self] temp, response, error in
        // On the session's own queue: the file is moved into place before this returns (iOS deletes it after).
        let code = (response as? HTTPURLResponse)?.statusCode ?? 200
        let outcome: (URL?, String?)
        if let temp, error == nil, (200..<300).contains(code) {
          do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let part = local.appendingPathExtension("part")
            try? FileManager.default.removeItem(at: part)
            try FileManager.default.moveItem(at: temp, to: part)
            try? FileManager.default.removeItem(at: local)
            try FileManager.default.moveItem(at: part, to: local)
            outcome = (local, nil)
          } catch let failure {
            outcome = (nil, "save: \(failure.localizedDescription)")
          }
        } else {
          outcome = (nil, error?.localizedDescription ?? "http \(code)")
        }
        let saved = outcome.0
        let problem = outcome.1
        guard let self else {
          done(saved, problem)
          return
        }
        self.queue.async {
          let callers = self.waiting.removeValue(forKey: uri) ?? []
          callers.forEach { $0(saved, problem) }
          if saved != nil { self.prune(keeping: local) }
        }
      }
      task.resume()
    }
  }

  /// The folder kept under its limit: the recordings least recently played go first.
  private func prune(keeping: URL) {
    let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey]
    guard let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: keys) else { return }
    var entries: [(url: URL, date: Date, size: Int64)] = files.compactMap { url -> (url: URL, date: Date, size: Int64)? in
      guard let v = try? url.resourceValues(forKeys: Set(keys)) else { return nil }
      return (url: url, date: v.contentModificationDate ?? Date.distantPast, size: Int64(v.fileSize ?? 0))
    }
    var total = entries.reduce(Int64(0)) { $0 + $1.size }
    guard total > Self.maxBytes else { return }
    entries.sort { $0.date < $1.date }
    for e in entries where total > Self.maxBytes && e.url != keeping {
      try? FileManager.default.removeItem(at: e.url)
      total -= e.size
    }
  }
}
