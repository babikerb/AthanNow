import AVFoundation
import ExpoModulesCore
import QuartzCore

/// The microphone while following a recitation. AVAudioEngine's input is converted to 16 kHz mono
/// float samples and the last thirty seconds are kept in a ring. While listening, the speech model hears
/// the last few seconds here, at a steady cadence on a queue of its own, and sends what it heard to
/// JavaScript as an event (onHeard): JavaScript never asks, it only matches. Nothing is written to disk
/// and nothing leaves the device.
///
/// It can't freeze the screen:
/// - Nothing here runs on the main or JavaScript thread. The engine and the audio session are touched
///   only on `micQueue`; the models run only on `modelQueue` (one at a time, never both at once).
/// - Each start makes a fresh AVAudioEngine, and every way out (stop, pause, an interruption, a route
///   change, the media server resetting, a stall) tears it down the same way, so `running` is never left
///   stuck.
/// - In a memorization test the session is set to play and record once and held until it closes. Pausing
///   (Skip, a round's end) only stops feeding the ring: the engine keeps running, so the sheikh's voice
///   plays in the same session with no engine stop or start, and no session call, between them.
/// - No audio buffers for 1.5 s while listening is a stall: restarted once on its own, then an error
///   (onMicError) if that doesn't bring it back.
/// - The sheikh's voice plays here too (playClip, RecitationClip.swift), never through expo-audio: an
///   AVAudioPlayer in the held session, on a queue of its own. While it plays the ring isn't fed, so his
///   voice through the speaker is never heard as the reciter's.
/// - What happens is told to JavaScript as onDiag lines, for the diagnostics log in Settings.
public class RecitationMicModule: Module, RecitationClipHost {
  private static let rate = 16_000.0
  private static let keep = Int(rate) * 30
  /// No buffers for this long while listening: the microphone has stalled.
  private static let stallAfter: CFTimeInterval = 1.5
  /// A second stall this soon after an automatic restart: the restart didn't take, an error.
  private static let restartWindow: CFTimeInterval = 10
  /// While quiet, the loop says so no more often than this (the model isn't run on silence).
  private static let quietEvery: CFTimeInterval = 0.5

  // ---- The engine and the session: micQueue only.
  private var engine: AVAudioEngine?
  private var running = false
  private var engineObserver: NSObjectProtocol?
  private var sessionObservers: [NSObjectProtocol] = []
  // A memorization test open: the session is set to play and record once, as it opens, and kept
  // active until it closes, so the sheikh's voice and the microphone share one session.
  private var held = false
  // Bumped by each engine start: a session let go of later (after a cue) never lets go of the next start's.
  private var generation = 0
  // When the engine was last restarted on its own (a stall), so a second stall soon after is an error.
  private var restartedAt: CFTimeInterval = 0
  // Listening when an interruption began: listened again when it ends, if iOS says to resume.
  private var resumeAfterInterruption = false
  // The listening loop: a timer on modelQueue, made and cancelled on micQueue.
  private var loop: DispatchSourceTimer?
  // The test's cues: two soft notes rising as it starts, falling as it ends.
  private var tone: AVAudioPlayer?
  // Starting and stopping on a queue of their own: AVAudioEngine and the audio session can take a long
  // while to let go, and on Expo's shared queue every other module's async call waited behind them.
  private let micQueue = DispatchQueue(label: "recitation.mic", qos: .userInitiated)

  // ---- Shared with the audio thread: under `lock`.
  private let lock = NSLock()
  private var ring = [Float](repeating: 0, count: RecitationMicModule.keep)
  private var written = 0 // samples written since listening began
  private var listening = false // feeding the ring
  private var interrupted = false // torn down by iOS for a while: not a stall
  private var lastBuffer: CFTimeInterval = 0
  private var loopToken = 0
  private var clipGated = false // the sheikh playing: nothing goes into the ring

  // ---- The sheikh's voice: its own queue (RecitationClipPlayer.queue).
  private let clips = RecitationClipPlayer()

  // ---- The models: modelQueue only. One serial queue for both, so they never run at once.
  private let modelQueue = DispatchQueue(label: "recitation.model", qos: .userInitiated)
  // Loading on a queue of its own, so a model loading never holds up the one hearing.
  private let loadQueue = DispatchQueue(label: "recitation.load", qos: .utility)
  private var hearing: RecitationHearing?
  private var vowels: VowelHearing?
  private var tickToken = -1
  private var lastTotal = 0
  private var wasQuiet = false
  private var lastQuietSent: CFTimeInterval = 0

  public func definition() -> ModuleDefinition {
    Name("RecitationMic")

    Events("onStop", "onHeard", "onStalled", "onMicError", "onMicState", "onClipProgress", "onClipEnded", "onDiag")

    OnCreate { [weak self] in
      guard let self else { return }
      self.clips.host = self
      self.micQueue.async { [weak self] in self?.observeSession() }
    }

    AsyncFunction("permission") { () -> String in
      switch AVAudioSession.sharedInstance().recordPermission {
      case .granted: return "granted"
      case .denied: return "denied"
      default: return "undetermined"
      }
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      AVAudioSession.sharedInstance().requestRecordPermission { promise.resolve($0) }
    }

    /// The microphone on, feeding the ring, without the listening loop (for development checks).
    AsyncFunction("start") { [weak self] () throws -> Void in
      guard let self else { return }
      try self.startEngine()
      self.beginFeeding()
    }.runOnQueue(micQueue)

    /// Listening: the microphone on (a fresh engine if it isn't running), the ring emptied, and the
    /// loop hearing the last `window` seconds every `every` seconds while the voice is above `quiet`.
    AsyncFunction("listen") { [weak self] (window: Double, every: Double, quiet: Double) throws -> Void in
      guard let self else { return }
      try self.startEngine()
      self.beginFeeding()
      self.restartedAt = 0
      self.startLoop(window: window, every: every, quiet: quiet)
      self.diag("mic listen (held \(self.held))")
    }.runOnQueue(micQueue)

    /// Listening paused: the loop stops, nothing more goes into the ring, and the engine stops, so the
    /// microphone is really off (its indicator too). Held for a test, the session stays active.
    AsyncFunction("pause") { [weak self] () -> Void in
      guard let self else { return }
      self.stopLoop()
      self.endFeeding()
      self.teardown(letGo: !self.held)
      self.diag("mic pause (held \(self.held), engine \(self.running ? "on" : "off"))")
    }.runOnQueue(micQueue)

    /// The microphone off altogether.
    AsyncFunction("stop") { [weak self] () -> Void in
      guard let self else { return }
      self.stopLoop()
      self.endFeeding()
      self.teardown(letGo: true)
      self.diag("mic stop")
    }.runOnQueue(micQueue)

    /// A memorization test opening (true) or closing (false): the audio session set to play and record
    /// once and held active for the whole test, on this queue, never the main or JavaScript thread.
    AsyncFunction("holdSession") { [weak self] (on: Bool) in
      try self?.hold(on)
      self?.diag("session hold \(on)")
    }.runOnQueue(micQueue)

    /// The sheikh's voice: `from` to `to` (seconds) of the recording at `uri` (fetched and kept first,
    /// waited on no longer than `wait` seconds), in the session the test holds. Resolves as it ends:
    /// "done", "stopped", "failed" or "timeout". `id` comes back with its onClipProgress and onClipEnded.
    AsyncFunction("playClip") { [weak self] (id: Int, uri: String, from: Double, to: Double, wait: Double, promise: Promise) in
      guard let self else { return promise.resolve("failed") }
      self.clips.play(id: id, uri: uri, from: from, to: to, wait: wait, promise: promise)
    }.runOnQueue(clips.queue)

    /// The clip `upTo` (or any before it) stopped; `release`: the player let go of too.
    AsyncFunction("stopClip") { [weak self] (upTo: Int, release: Bool) in
      self?.clips.stop(upTo: upTo, release: release)
    }.runOnQueue(clips.queue)

    /// A recording fetched ahead of its clip (never waited on).
    AsyncFunction("prefetchClip") { [weak self] (uri: String) in
      self?.clips.prefetch(uri)
    }.runOnQueue(clips.queue)

    /// A cue for the test: "start", two soft rising notes; "end", the same two falling.
    AsyncFunction("cue") { [weak self] (kind: String) in
      self?.cue(kind)
    }.runOnQueue(micQueue)

    /// The last `seconds` of audio as base64 float32 samples, the loudness (RMS) of its last second,
    /// and how many samples have been heard since listening began.
    AsyncFunction("recent") { [weak self] (seconds: Double) -> [String: Any] in
      self?.recent(seconds) ?? ["audio": "", "level": 0, "total": 0]
    }

    /// Whether this build carries the speech model's runtime (sherpa-onnx).
    Function("canHear") { () -> Bool in
      #if canImport(SherpaOnnxC)
      return true
      #else
      return false
      #endif
    }

    /// Whether this build hears on its own (the listening loop and its events).
    Function("canListen") { () -> Bool in
      return true
    }

    /// Loads the speech model from its downloaded files, once.
    AsyncFunction("loadHearing") { [weak self] (model: String, tokens: String, promise: Promise) in
      guard let self else { return }
      self.modelQueue.async {
        if self.hearing != nil { return promise.resolve() }
        self.loadQueue.async {
          do {
            let made = try RecitationHearing(model: RecitationMicModule.path(model), tokens: RecitationMicModule.path(tokens))
            self.modelQueue.async {
              if self.hearing == nil { self.hearing = made }
              promise.resolve()
            }
          } catch {
            promise.reject("HearingLoad", String(describing: error))
          }
        }
      }
    }

    /// What the last `seconds` of audio say, heard once (the final hearing at a passage's end), with
    /// the loudness of its last second and of its last 0.3 s, the samples heard, and how long it took.
    AsyncFunction("hear") { [weak self] (seconds: Double, promise: Promise) in
      guard let self else { return }
      self.modelQueue.async {
        let (clip, total) = self.clip(seconds)
        let level = RecitationMicModule.level(clip)
        let tail = RecitationMicModule.level(clip, last: 0.3)
        guard let hearing = self.hearing else {
          return promise.reject("HearingLoad", "The speech model isn't loaded")
        }
        let t = CACurrentMediaTime()
        let text = hearing.hear(clip)
        let heard: [String: Any] = ["text": text, "level": level, "tail": tail, "total": total, "ms": (CACurrentMediaTime() - t) * 1000]
        promise.resolve(heard)
      }
    }

    /// Loads the harakat model from its downloaded files, once.
    AsyncFunction("loadVowelHearing") { [weak self] (encoder: String, decoder: String, tokens: String, promise: Promise) in
      guard let self else { return }
      self.modelQueue.async {
        if self.vowels != nil { return promise.resolve() }
        self.loadQueue.async {
          do {
            let made = try VowelHearing(encoder: RecitationMicModule.path(encoder), decoder: RecitationMicModule.path(decoder), tokens: RecitationMicModule.path(tokens))
            self.modelQueue.async {
              if self.vowels == nil { self.vowels = made }
              promise.resolve()
            }
          } catch {
            promise.reject("HearingLoad", String(describing: error))
          }
        }
      }
    }

    /// What the audio between two points says, with its harakat: `from` and `to` counted in samples
    /// since listening began (as `total` is). On the models' one queue: never while the follower's
    /// model is hearing.
    AsyncFunction("hearVowels") { [weak self] (from: Int, to: Int, promise: Promise) in
      guard let self else { return }
      self.modelQueue.async {
        guard let vowels = self.vowels else {
          return promise.reject("HearingLoad", "The harakat model isn't loaded")
        }
        let clip = self.span(from: from, to: to)
        let t = CACurrentMediaTime()
        let text = vowels.hear(clip)
        promise.resolve(["text": text, "ms": (CACurrentMediaTime() - t) * 1000, "seconds": Double(clip.count) / Self.rate])
      }
    }

    OnDestroy { [weak self] in
      guard let self else { return }
      self.micQueue.async {
        self.stopLoop()
        self.endFeeding()
        self.held = false
        self.teardown(letGo: true)
        self.sessionObservers.forEach { NotificationCenter.default.removeObserver($0) }
        self.sessionObservers = []
      }
      self.clips.queue.async { self.clips.stop(upTo: Int.max, release: true) }
    }

    View(ListeningOrbView.self)
  }

  // MARK: - The session

  private func configureSession() throws {
    let session = AVAudioSession.sharedInstance()
    // Already play and record (held for a test): left alone, changing it reroutes the sheikh's player.
    if session.category != .playAndRecord {
      try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
    }
    // iOS mutes haptics while recording unless asked not to: the tap on a mistake needs them.
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    try session.setActive(true)
  }

  private func hold(_ on: Bool) throws {
    if on {
      held = true
      try configureSession()
      return
    }
    guard held else { return }
    held = false
    if !isListening() {
      stopLoop()
      teardown(letGo: true)
    }
  }

  /// Interruptions and the media server resetting, watched for as long as the module lives.
  private func observeSession() {
    guard sessionObservers.isEmpty else { return }
    let session = AVAudioSession.sharedInstance()
    let center = NotificationCenter.default
    sessionObservers = [
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: nil) { [weak self] note in
        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        let type = raw.flatMap { AVAudioSession.InterruptionType(rawValue: $0) }
        let optionsRaw = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        let resume = AVAudioSession.InterruptionOptions(rawValue: optionsRaw).contains(.shouldResume)
        self?.micQueue.async {
          if type == .began { self?.interruptionBegan() } else if type == .ended { self?.interruptionEnded(resume: resume) }
        }
      },
      center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: nil) { [weak self] _ in
        self?.micQueue.async { self?.mediaServicesReset() }
      },
      center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: nil) { [weak self] _ in
        self?.micQueue.async { self?.routeChanged() }
      },
    ]
  }

  private func interruptionBegan() {
    diag("interruption began")
    guard running || isListening() else { return }
    resumeAfterInterruption = isListening()
    setInterrupted(true)
    // The engine is stopped by iOS: let go of it cleanly (the session is iOS's for now).
    teardown(letGo: false)
    sendEvent("onMicState", ["state": "interrupted"])
  }

  private func interruptionEnded(resume: Bool) {
    diag("interruption ended (resume \(resume))")
    guard resumeAfterInterruption else {
      setInterrupted(false)
      return
    }
    resumeAfterInterruption = false
    setInterrupted(false)
    guard isListening() else { return }
    if !resume {
      fail(code: "interrupted", message: "Mic stopped")
      return
    }
    do {
      try startEngine()
      touchBuffer()
      sendEvent("onMicState", ["state": "resumed"])
    } catch {
      fail(code: "interrupted", message: "Mic stopped")
    }
  }

  private func mediaServicesReset() {
    diag("media services reset")
    // Every audio object is gone: the old engine is dropped, not stopped, and everything made anew.
    if let observer = engineObserver { NotificationCenter.default.removeObserver(observer) }
    engineObserver = nil
    engine = nil
    running = false
    tone = nil
    resetLevel()
    guard held || isListening() else { return }
    do {
      try configureSession()
      if isListening() {
        try startEngine()
        touchBuffer()
      }
      sendEvent("onMicState", ["state": "resumed"])
    } catch {
      if isListening() { fail(code: "reset", message: "Mic stopped") }
    }
  }

  private func routeChanged() {
    // The engine stopped under us (an input going away): made anew on the new route.
    guard running, let e = engine, !e.isRunning, isListening(), !isInterrupted() else { return }
    rebuild(code: "route")
  }

  // MARK: - The engine

  /// A fresh engine, on: nothing if one is already running.
  private func startEngine() throws {
    if running, let e = engine, e.isRunning { return }
    teardown(letGo: false)
    try configureSession()
    generation += 1

    let e = AVAudioEngine()
    let input = e.inputNode
    let from = input.outputFormat(forBus: 0)
    guard from.sampleRate > 0, from.channelCount > 0,
          let to = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Self.rate, channels: 1, interleaved: false),
          let converter = AVAudioConverter(from: from, to: to)
    else {
      throw Exception(name: "NoMicrophone", description: "No microphone input is available")
    }
    input.installTap(onBus: 0, bufferSize: 4096, format: from) { [weak self] buffer, _ in
      self?.take(buffer, converter: converter, to: to)
    }
    e.prepare()
    do {
      try e.start()
    } catch {
      input.removeTap(onBus: 0)
      e.stop()
      throw error
    }
    engine = e
    running = true
    touchBuffer()
    // The input changed (headphones in or out, another app's audio): the converter no longer fits, so
    // the engine is made anew on its own queue, never the main thread.
    engineObserver = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: e, queue: nil) { [weak self, weak e] _ in
      self?.micQueue.async {
        guard let self, let e, self.engine === e else { return }
        self.diag("engine configuration change (listening \(self.isListening()))")
        if self.isListening() && !self.isInterrupted() {
          self.rebuild(code: "route")
        } else {
          // Not listening (a test between rounds): nothing to hear, so it just goes; the next round
          // starts a fresh one.
          self.teardown(letGo: false)
        }
      }
    }
  }

  /// The engine made anew, keeping what the ring has heard; an error if it won't come back.
  private func rebuild(code: String) {
    teardown(letGo: false)
    do {
      try startEngine()
    } catch {
      fail(code: code, message: "Mic stopped")
    }
  }

  /// The engine stopped and let go of, the same way from every path. `letGo`: the session too, where
  /// it is still the microphone's and no test holds it.
  private func teardown(letGo: Bool) {
    if let observer = engineObserver { NotificationCenter.default.removeObserver(observer) }
    engineObserver = nil
    if let e = engine {
      e.inputNode.removeTap(onBus: 0)
      e.stop()
    }
    engine = nil
    let wasRunning = running
    running = false
    resetLevel()
    guard letGo, wasRunning else { return }
    let mine = generation
    let release: () -> Void = { [weak self] in
      guard let self, !self.running, !self.held, self.generation == mine else { return }
      let session = AVAudioSession.sharedInstance()
      guard session.category == .playAndRecord else { return }
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
    // A cue still sounding plays to its end before the session goes: later, on this queue.
    if let cue = tone, cue.isPlaying {
      micQueue.asyncAfter(deadline: .now() + max(0, cue.duration - cue.currentTime) + 0.1, execute: release)
    } else {
      release()
    }
  }

  private func resetLevel() {
    DispatchQueue.main.async { RecitationMicLevel.current = 0 }
  }

  /// Something that can't be put right on its own: listening ends and JavaScript is told.
  private func fail(code: String, message: String) {
    diag("mic error \(code)")
    stopLoop()
    endFeeding()
    teardown(letGo: !held)
    sendEvent("onMicError", ["code": code, "message": message])
  }

  // MARK: - Feeding and the loop

  private func beginFeeding() {
    lock.lock()
    written = 0
    listening = true
    interrupted = false
    lastBuffer = CACurrentMediaTime()
    lock.unlock()
  }

  private func endFeeding() {
    lock.lock()
    listening = false
    lock.unlock()
  }

  private func isListening() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return listening
  }

  private func isInterrupted() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return interrupted
  }

  private func setInterrupted(_ on: Bool) {
    lock.lock()
    interrupted = on
    lastBuffer = CACurrentMediaTime()
    lock.unlock()
  }

  private func touchBuffer() {
    lock.lock()
    lastBuffer = CACurrentMediaTime()
    lock.unlock()
  }

  private func startLoop(window: Double, every: Double, quiet: Double) {
    stopLoop()
    lock.lock()
    loopToken += 1
    let token = loopToken
    lock.unlock()
    let interval = max(0.1, every)
    let timer = DispatchSource.makeTimerSource(queue: modelQueue)
    timer.schedule(deadline: .now() + interval, repeating: interval, leeway: .milliseconds(30))
    timer.setEventHandler { [weak self] in
      self?.tick(token: token, window: window, quiet: quiet)
    }
    loop = timer
    timer.resume()
  }

  private func stopLoop() {
    loop?.cancel()
    loop = nil
    lock.lock()
    loopToken += 1
    lock.unlock()
  }

  /// One step of the loop, on modelQueue: stalls looked for, then the last `window` seconds heard if
  /// there is anything new and it isn't quiet. Events go out only for something new.
  private func tick(token: Int, window: Double, quiet: Double) {
    lock.lock()
    let current = loopToken == token && listening
    let total = written
    let since = lastBuffer
    let paused = interrupted
    lock.unlock()
    guard current else { return }
    if tickToken != token {
      tickToken = token
      lastTotal = 0
      wasQuiet = false
      lastQuietSent = 0
    }
    let now = CACurrentMediaTime()
    if !paused && now - since > Self.stallAfter {
      stalled(token: token)
      return
    }
    guard total > lastTotal else { return }
    lastTotal = total
    let (clip, _) = self.clip(window)
    let level = Self.level(clip)
    let tail = Self.level(clip, last: 0.3)
    if level < quiet {
      // Quiet: the model isn't run. Said once as it goes quiet, then now and then, so the follower
      // can tell how long the reciter has paused.
      if !wasQuiet || now - lastQuietSent >= Self.quietEvery {
        wasQuiet = true
        lastQuietSent = now
        sendEvent("onHeard", ["text": "", "level": level, "tail": tail, "total": total, "ms": 0, "quiet": true])
      }
      return
    }
    wasQuiet = false
    guard let hearing = self.hearing else {
      sendEvent("onMicError", ["code": "model", "message": "The speech model isn't loaded"])
      micQueue.async { [weak self] in self?.stopLoop() }
      return
    }
    let t = CACurrentMediaTime()
    let text = hearing.hear(clip)
    // Stopped or paused while it was hearing: nothing goes out.
    lock.lock()
    let still = loopToken == token && listening
    lock.unlock()
    guard still else { return }
    sendEvent("onHeard", ["text": text, "level": level, "tail": tail, "total": total, "ms": (CACurrentMediaTime() - t) * 1000, "quiet": false])
  }

  private func stalled(token: Int) {
    touchBuffer()
    micQueue.async { [weak self] in
      guard let self else { return }
      self.lock.lock()
      let current = self.loopToken == token && self.listening
      self.lock.unlock()
      guard current else { return }
      let now = CACurrentMediaTime()
      if self.restartedAt > 0 && now - self.restartedAt < Self.restartWindow {
        self.fail(code: "stalled", message: "Mic stopped")
        return
      }
      self.restartedAt = now
      self.diag("mic stalled: restarting")
      self.sendEvent("onStalled", ["restarting": true])
      self.teardown(letGo: false)
      do {
        try self.startEngine()
        self.touchBuffer()
      } catch {
        self.fail(code: "stalled", message: "Mic stopped")
      }
    }
  }

  // MARK: - Cues

  private func cue(_ kind: String) {
    // "start": two round notes rising; "end": the same two falling. In the session the microphone has
    // open, so they play over the speaker.
    let notes: [(f: Double, at: Double)] = kind == "end" ? [(1396.91, 0), (1046.50, 0.12)] : [(523.25, 0), (698.46, 0.12)]
    tone = try? AVAudioPlayer(data: RecitationMicModule.chimeWav(notes))
    tone?.volume = 0.8
    tone?.play()
  }

  /// Two quick, round notes a fourth apart, each struck and gone in a moment, with a quiet octave
  /// above it: rising for the start, falling for the end.
  private static func chimeWav(_ notes: [(f: Double, at: Double)]) -> Data {
    let rate = 44_100, count = Int(Double(rate) * 0.45)
    var out = [Double](repeating: 0, count: count)
    for i in 0..<count {
      let t = Double(i) / Double(rate)
      for n in notes where t >= n.at {
        let u = t - n.at
        let e = min(1, u / 0.003) * exp(-u / 0.10)
        out[i] += e * (sin(2 * .pi * n.f * u) * exp(-u * 3) + 0.25 * sin(2 * .pi * n.f * 2 * u) * exp(-u * 6))
      }
    }
    let peak = out.map(abs).max() ?? 1
    let pcm = out.map { Int16(max(-1, min(1, $0 / peak * 0.3)) * Double(Int16.max)) }
    return wav(pcm, rate: rate)
  }

  /// 16-bit mono samples as a WAV file in memory.
  private static func wav(_ pcm: [Int16], rate: Int) -> Data {
    var samples = Data(capacity: pcm.count * 2)
    for v in pcm { withUnsafeBytes(of: v.littleEndian) { samples.append(contentsOf: $0) } }
    var wav = Data()
    func u32(_ x: Int) { withUnsafeBytes(of: UInt32(x).littleEndian) { wav.append(contentsOf: $0) } }
    func u16(_ x: Int) { withUnsafeBytes(of: UInt16(x).littleEndian) { wav.append(contentsOf: $0) } }
    wav.append(contentsOf: Array("RIFF".utf8)); u32(36 + samples.count)
    wav.append(contentsOf: Array("WAVEfmt ".utf8)); u32(16); u16(1); u16(1); u32(rate); u32(rate * 2); u16(2); u16(16)
    wav.append(contentsOf: Array("data".utf8)); u32(samples.count)
    wav.append(samples)
    return wav
  }

  // MARK: - Audio

  /// On the audio thread: each buffer marks the microphone alive; only while listening does it go
  /// into the ring (paused, the sheikh's voice through the speaker is never heard as the reciter's).
  private func take(_ buffer: AVAudioPCMBuffer, converter: AVAudioConverter, to: AVAudioFormat) {
    lock.lock()
    lastBuffer = CACurrentMediaTime()
    let feeding = listening && !clipGated
    lock.unlock()
    guard feeding else { return }
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * Self.rate / buffer.format.sampleRate) + 32
    guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: capacity) else { return }
    var given = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return buffer
    }
    guard error == nil, let samples = out.floatChannelData?[0] else { return }
    let n = Int(out.frameLength)
    var sum: Float = 0
    for k in 0..<n {
      sum += samples[k] * samples[k]
    }
    let rms = n > 0 ? (sum / Float(n)).squareRoot() : 0
    DispatchQueue.main.async { RecitationMicLevel.current = rms }
    lock.lock()
    if listening && !clipGated {
      for k in 0..<n {
        ring[(written + k) % Self.keep] = samples[k]
      }
      written += n
    }
    lock.unlock()
  }

  /// The last `seconds` of samples, and how many have been heard since listening began.
  private func clip(_ seconds: Double) -> ([Float], Int) {
    lock.lock()
    defer { lock.unlock() }
    let n = max(0, min(written, Self.keep, Int(seconds * Self.rate)))
    var clip = [Float](repeating: 0, count: n)
    for k in 0..<n {
      clip[k] = ring[(written - n + k) % Self.keep]
    }
    return (clip, written)
  }

  /// The samples between two points counted since listening began: what the ring still holds of them,
  /// at most the last 28 s (Whisper hears 30 s at a time).
  private func span(from: Int, to: Int) -> [Float] {
    lock.lock()
    defer { lock.unlock() }
    let end = min(to, written)
    let start = max(from, end - Int(Self.rate) * 28, written - Self.keep, 0)
    guard end > start else { return [] }
    return (start..<end).map { ring[$0 % Self.keep] }
  }

  /// The loudness (RMS) of a clip's last second.
  private static func level(_ clip: [Float], last seconds: Double = 1) -> Double {
    let last = clip.suffix(Int(rate * seconds))
    return last.isEmpty ? 0 : (last.reduce(0) { $0 + Double($1 * $1) } / Double(last.count)).squareRoot()
  }

  private static func path(_ uri: String) -> String {
    uri.hasPrefix("file://") ? (URL(string: uri)?.path ?? String(uri.dropFirst(7))) : uri
  }

  // MARK: - RecitationClipHost (called on the clip queue)

  func clipEvent(_ name: String, _ body: [String: Any?]) {
    sendEvent(name, body)
  }

  /// The sheikh about to play: the microphone off on its own queue first (waited on, from the clip's
  /// queue, never the main or JavaScript thread), and the session set to playback so iOS shows no
  /// microphone in use while he recites. Listening again sets it back to play and record.
  func clipWillPlay() {
    micQueue.sync {
      self.stopLoop()
      self.endFeeding()
      self.teardown(letGo: false)
      let session = AVAudioSession.sharedInstance()
      if session.category != .playback {
        do {
          try session.setCategory(.playback, mode: .spokenAudio, options: [])
          try session.setActive(true)
          self.diag("mic off for the sheikh (playback)")
        } catch {
          self.diag("playback session refused: \(error.localizedDescription)")
        }
      }
    }
  }

  func clipGate(_ on: Bool) {
    lock.lock()
    clipGated = on
    // The gap while he played is no stall.
    lastBuffer = CACurrentMediaTime()
    lock.unlock()
  }

  func clipDiag(_ line: String) {
    diag(line)
  }

  /// A line for the diagnostics log in JavaScript (its time stamped there).
  private func diag(_ line: String) {
    sendEvent("onDiag", ["line": line])
  }

  private func recent(_ seconds: Double) -> [String: Any] {
    let (clip, total) = self.clip(seconds)
    let data = clip.withUnsafeBufferPointer { Data(buffer: $0) }
    return ["audio": data.base64EncodedString(), "level": Self.level(clip), "total": total]
  }
}
