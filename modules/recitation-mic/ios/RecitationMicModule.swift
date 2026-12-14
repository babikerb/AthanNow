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
  // The test's cues: a short tone as it starts, and "hasbuk" spoken as it ends, as a teacher says it.
  private var tone: AVAudioPlayer?
  private let voice = AVSpeechSynthesizer()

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
    }

    AsyncFunction("stop") { [weak self] in
      self?.stop(reason: nil)
    }

    /// A cue for the test: "start", a short soft tone (in the session the microphone has open, so it
    /// plays over the speaker while it listens); "end", حَسْبُك spoken in an Arabic voice.
    AsyncFunction("cue") { [weak self] (kind: String) in
      DispatchQueue.main.async { self?.cue(kind) }
    }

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

    /// What the last `seconds` of audio say, with the loudness (RMS) of its last second, how many
    /// samples have been heard since start, and how long the hearing took in ms.
    AsyncFunction("hear") { [weak self] (seconds: Double, promise: Promise) in
      guard let self else { return }
      self.hearingQueue.async {
        let (clip, total) = self.clip(seconds)
        let level = RecitationMicModule.level(clip)
        guard let hearing = self.hearing else {
          return promise.reject("HearingLoad", "The speech model isn't loaded")
        }
        let t = Date()
        let text = hearing.hear(clip)
        let heard: [String: Any] = ["text": text, "level": level, "total": total, "ms": Date().timeIntervalSince(t) * 1000]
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

  private func start() throws {
    if running { return }
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
    // iOS mutes haptics while recording unless asked not to: the tap on a mistake needs them.
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    try session.setActive(true)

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
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: .main) { [weak self] note in
        let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
        if type == .began { self?.stop(reason: "interrupted") }
      },
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
        // The input changed (headphones in or out): the converter no longer fits, so stop cleanly.
        self?.stop(reason: "route")
      },
    ]
  }

  private func cue(_ kind: String) {
    if kind == "end" {
      let u = AVSpeechUtterance(string: "حَسْبُك")
      u.voice = AVSpeechSynthesisVoice(language: "ar-SA") ?? AVSpeechSynthesisVoice(language: "ar")
      u.rate = AVSpeechUtteranceDefaultSpeechRate * 0.9
      voice.usesApplicationAudioSession = false
      voice.stopSpeaking(at: .immediate)
      voice.speak(u)
      return
    }
    tone = try? AVAudioPlayer(data: RecitationMicModule.toneWav())
    tone?.volume = 0.6
    tone?.play()
  }

  /// 0.16 s of 880 Hz, faded in and out so it doesn't click, as a 16-bit mono WAV.
  private static func toneWav() -> Data {
    let rate = 44_100, count = Int(Double(rate) * 0.16)
    var samples = Data(capacity: count * 2)
    for i in 0..<count {
      let t = Double(i) / Double(rate)
      let edge = min(1, Double(i) / 400, Double(count - i) / 1200)
      let v = Int16(sin(2 * .pi * 880 * t) * edge * 0.5 * Double(Int16.max))
      withUnsafeBytes(of: v.littleEndian) { samples.append(contentsOf: $0) }
    }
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
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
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
  private static func level(_ clip: [Float]) -> Double {
    let last = clip.suffix(Int(rate))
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
