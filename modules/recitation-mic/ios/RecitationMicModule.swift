import AVFoundation
import ExpoModulesCore

/// The microphone while following a recitation. AVAudioEngine's input is converted to 16 kHz mono
/// float samples and the last thirty seconds are kept in a ring. JavaScript asks a few times a second
/// what the last few seconds say (hear), which the speech model works out here, off the main thread.
/// Nothing is written to disk and nothing leaves the device.
public class RecitationMicModule: Module {
  private static let rate = 16_000.0
  private static let keep = Int(rate) * 30

  private let engine = AVAudioEngine()
  private let lock = NSLock()
  private var ring = [Float](repeating: 0, count: RecitationMicModule.keep)
  private var written = 0 // samples written since start
  private var running = false
  private var observers: [NSObjectProtocol] = []
  private var hearing: RecitationHearing?
  private let hearingQueue = DispatchQueue(label: "recitation.hearing", qos: .userInitiated)
  // The harakat model on a queue of its own: an ayah's second or more never holds up the follower.
  private var vowels: VowelHearing?
  private let vowelQueue = DispatchQueue(label: "recitation.vowels", qos: .utility)
  // Starting and stopping on a queue of their own: AVAudioEngine and the audio session can take a long
  // while to let go, and on Expo's shared queue every other module's async call (the test voice's audio
  // mode, haptics, the reader's words) waited behind them.
  private let micQueue = DispatchQueue(label: "recitation.mic", qos: .userInitiated)
  // Bumped by each start: a session let go of later (after a cue) never lets go of the next start's.
  private var generation = 0
  // The test's cues: two soft notes rising as it starts, falling as it ends.
  private var tone: AVAudioPlayer?
  // A memorization test open: the session is set to play and record once, as it opens, and kept
  // active until it closes, so the sheikh's voice and the microphone take turns in one session and
  // nothing changes its category or lets it go between them (that is what froze the screen).
  private var held = false

  public func definition() -> ModuleDefinition {
    Name("RecitationMic")

    Events("onStop")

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

    AsyncFunction("start") { [weak self] in
      try self?.start()
    }.runOnQueue(micQueue)

    AsyncFunction("stop") { [weak self] in
      self?.stop(reason: nil)
    }.runOnQueue(micQueue)

    /// A memorization test opening (true) or closing (false): the audio session set to play and record
    /// once and held active for the whole test, on this queue, never the main or JavaScript thread.
    AsyncFunction("holdSession") { [weak self] (on: Bool) in
      try self?.hold(on)
    }.runOnQueue(micQueue)

    /// A cue for the test: "start", two soft rising notes; "end", the same two falling (in the session the
    /// microphone has open, so they play over the speaker while it listens).
    AsyncFunction("cue") { [weak self] (kind: String) in
      self?.cue(kind)
    }.runOnQueue(micQueue)

    /// The last `seconds` of audio as base64 float32 samples, the loudness (RMS) of its last second,
    /// and how many samples have been heard since start (so a caller can tell nothing new came in).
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

    /// Loads the speech model from its downloaded files, once.
    AsyncFunction("loadHearing") { [weak self] (model: String, tokens: String, promise: Promise) in
      guard let self else { return }
      self.hearingQueue.async {
        if self.hearing != nil { return promise.resolve() }
        do {
          self.hearing = try RecitationHearing(model: RecitationMicModule.path(model), tokens: RecitationMicModule.path(tokens))
          promise.resolve()
        } catch {
          promise.reject("HearingLoad", String(describing: error))
        }
      }
    }

    /// What the last `seconds` of audio say, with the loudness (RMS) of its last second and of its last
    /// 0.3 s (`tail`: whether the voice has stopped this moment, as a held madd ends), how many
    /// samples have been heard since start, and how long the hearing took in ms.
    AsyncFunction("hear") { [weak self] (seconds: Double, promise: Promise) in
      guard let self else { return }
      self.hearingQueue.async {
        let (clip, total) = self.clip(seconds)
        let level = RecitationMicModule.level(clip)
        let tail = RecitationMicModule.level(clip, last: 0.3)
        guard let hearing = self.hearing else {
          return promise.reject("HearingLoad", "The speech model isn't loaded")
        }
        let t = Date()
        let text = hearing.hear(clip)
        let heard: [String: Any] = ["text": text, "level": level, "tail": tail, "total": total, "ms": Date().timeIntervalSince(t) * 1000]
        promise.resolve(heard)
      }
    }

    /// Loads the harakat model from its downloaded files, once.
    AsyncFunction("loadVowelHearing") { [weak self] (encoder: String, decoder: String, tokens: String, promise: Promise) in
      guard let self else { return }
      self.vowelQueue.async {
        if self.vowels != nil { return promise.resolve() }
        do {
          self.vowels = try VowelHearing(encoder: RecitationMicModule.path(encoder), decoder: RecitationMicModule.path(decoder), tokens: RecitationMicModule.path(tokens))
          promise.resolve()
        } catch {
          promise.reject("HearingLoad", String(describing: error))
        }
      }
    }

    /// What the audio between two points says, with its harakat: `from` and `to` counted in samples
    /// since start (as `total` is). Only what the ring still holds, and at most its last 28 s, is heard.
    AsyncFunction("hearVowels") { [weak self] (from: Int, to: Int, promise: Promise) in
      guard let self else { return }
      self.vowelQueue.async {
        guard let vowels = self.vowels else {
          return promise.reject("HearingLoad", "The harakat model isn't loaded")
        }
        let clip = self.span(from: from, to: to)
        let t = Date()
        let text = vowels.hear(clip)
        promise.resolve(["text": text, "ms": Date().timeIntervalSince(t) * 1000, "seconds": Double(clip.count) / Self.rate])
      }
    }

    OnDestroy { [weak self] in
      self?.stop(reason: nil)
    }

    View(ListeningOrbView.self)
  }

  private func hold(_ on: Bool) throws {
    let session = AVAudioSession.sharedInstance()
    if on {
      held = true
      if session.category != .playAndRecord {
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
      }
      try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
      try session.setActive(true)
      return
    }
    guard held else { return }
    held = false
    if !running, session.category == .playAndRecord {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
  }

  private func start() throws {
    if running { return }
    let session = AVAudioSession.sharedInstance()
    // Held for a test: already play and record, so the category is left alone (changing it reroutes
    // the sheikh's player); made active again in case another player let it go.
    if !(held && session.category == .playAndRecord) {
      try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
    }
    // iOS mutes haptics while recording unless asked not to: the tap on a mistake needs them.
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    try session.setActive(true)
    generation += 1

    let input = engine.inputNode
    let from = input.outputFormat(forBus: 0)
    guard from.sampleRate > 0, from.channelCount > 0,
          let to = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Self.rate, channels: 1, interleaved: false),
          let converter = AVAudioConverter(from: from, to: to)
    else {
      throw Exception(name: "NoMicrophone", description: "No microphone input is available")
    }
    lock.lock()
    written = 0
    lock.unlock()
    input.installTap(onBus: 0, bufferSize: 4096, format: from) { [weak self] buffer, _ in
      self?.take(buffer, converter: converter, to: to)
    }
    engine.prepare()
    try engine.start()
    running = true

    let center = NotificationCenter.default
    observers = [
      // Stopped on the microphone's own queue, never the main thread: stopping the engine and letting
      // go of the audio session can take a while, and on the main thread the whole screen waited.
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: nil) { [weak self] note in
        let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
        if type == .began { self?.micQueue.async { self?.stop(reason: "interrupted") } }
      },
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
        // The input changed (headphones in or out, or another player took the session): the converter
        // no longer fits, so stop cleanly.
        self?.micQueue.async { self?.stop(reason: "route") }
      },
    ]
  }

  private func cue(_ kind: String) {
    // "start": two round notes rising; "end": the same two falling, as the test or a round ends (in
    // place of a spoken hasbuk). In the session the microphone has open, so they play over the speaker.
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

  private func stop(reason: String?) {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers = []
    guard running else { return }
    running = false
    RecitationMicLevel.current = 0
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    // The session let go of only while it is still the microphone's (its category): once a player has
    // taken it (the test's sheikh), letting go would cut that player off mid-word.
    let mine = generation
    let letGo: () -> Void = { [weak self] in
      // Held for a test: kept active for the sheikh's voice; let go of when the test closes.
      guard let self, !self.running, !self.held, self.generation == mine else { return }
      let session = AVAudioSession.sharedInstance()
      guard session.category == .playAndRecord else { return }
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
    // A cue still sounding (the end chime as the test stops) plays to its end before the audio session
    // goes: later, on this queue, never the main thread.
    if let cue = tone, cue.isPlaying {
      micQueue.asyncAfter(deadline: .now() + max(0, cue.duration - cue.currentTime) + 0.1, execute: letGo)
    } else {
      letGo()
    }
    if let reason { sendEvent("onStop", ["reason": reason]) }
  }

  private func take(_ buffer: AVAudioPCMBuffer, converter: AVAudioConverter, to: AVAudioFormat) {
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
    for k in 0..<n {
      ring[(written + k) % Self.keep] = samples[k]
    }
    written += n
    lock.unlock()
  }

  /// The last `seconds` of samples, and how many have been heard since start.
  private func clip(_ seconds: Double) -> ([Float], Int) {
    lock.lock()
    defer { lock.unlock() }
    let n = min(written, Self.keep, Int(seconds * Self.rate))
    var clip = [Float](repeating: 0, count: n)
    for k in 0..<n {
      clip[k] = ring[(written - n + k) % Self.keep]
    }
    return (clip, written)
  }

  /// The samples between two points counted since start: what the ring still holds of them, at most
  /// the last 28 s (Whisper hears 30 s at a time).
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

  private func recent(_ seconds: Double) -> [String: Any] {
    let (clip, total) = self.clip(seconds)
    let data = clip.withUnsafeBufferPointer { Data(buffer: $0) }
    return ["audio": data.base64EncodedString(), "level": Self.level(clip), "total": total]
  }
}
