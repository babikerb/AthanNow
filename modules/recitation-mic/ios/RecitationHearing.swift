import Foundation
#if canImport(SherpaOnnxC)
import SherpaOnnxC
#endif

/// The speech model that hears a recitation: quran-asr-tiny (MIT), a 16M parameter conformer CTC trained
/// on Quran recitation, run by sherpa-onnx on the CPU. It writes the bare Uthmani letters of what was
/// recited. Hearing the last few seconds takes tens of milliseconds, so it can be asked a few times a
/// second and keep up with the voice.
final class RecitationHearing {
  #if canImport(SherpaOnnxC)
  private let recognizer: OpaquePointer

  init(model: String, tokens: String) throws {
    guard FileManager.default.fileExists(atPath: model), FileManager.default.fileExists(atPath: tokens) else {
      throw HearingError.missing
    }
    // The C strings live until the recognizer is made (it copies them).
    let values: [String] = [model, tokens, "cpu", "greedy_search"]
    let strings: [UnsafeMutablePointer<CChar>?] = values.map { strdup($0) }
    defer { strings.forEach { free($0) } }
    var config = SherpaOnnxOfflineRecognizerConfig()
    config.feat_config.sample_rate = 16_000
    config.feat_config.feature_dim = 80
    config.model_config.zipformer_ctc.model = UnsafePointer(strings[0])
    config.model_config.tokens = UnsafePointer(strings[1])
    config.model_config.provider = UnsafePointer(strings[2])
    config.model_config.num_threads = 2
    config.decoding_method = UnsafePointer(strings[3])
    guard let made = SherpaOnnxCreateOfflineRecognizer(&config) else { throw HearingError.load }
    recognizer = made
  }

  deinit {
    SherpaOnnxDestroyOfflineRecognizer(recognizer)
  }

  /// What was recited in these 16 kHz mono samples, as words of bare letters.
  func hear(_ samples: [Float]) -> String {
    guard !samples.isEmpty, let stream = SherpaOnnxCreateOfflineStream(recognizer) else { return "" }
    defer { SherpaOnnxDestroyOfflineStream(stream) }
    samples.withUnsafeBufferPointer { SherpaOnnxAcceptWaveformOffline(stream, 16_000, $0.baseAddress, Int32($0.count)) }
    SherpaOnnxDecodeOfflineStream(recognizer, stream)
    guard let result = SherpaOnnxGetOfflineStreamResult(stream) else { return "" }
    defer { SherpaOnnxDestroyOfflineRecognizerResult(result) }
    // Words are marked with "▁" by the model's tokens; sherpa-onnx may leave them in.
    let text = result.pointee.text.map { String(cString: $0) } ?? ""
    return text.replacingOccurrences(of: "\u{2581}", with: " ")
      .split(whereSeparator: { $0 == " " }).joined(separator: " ")
  }
  #else
  init(model: String, tokens: String) throws {
    throw HearingError.notBuilt
  }

  func hear(_ samples: [Float]) -> String { "" }
  #endif
}

/// The model that hears the harakat: Tarteel's whisper-base-ar-quran (Apache-2.0), converted to
/// sherpa-onnx's Whisper encoder and decoder (poc/recitation/to_sherpa.py), int8. It writes every vowel,
/// which the follower's model doesn't, but takes a second or more for an ayah: it hears each ayah once,
/// after the reciter has finished it, between the follower's hearings (never at once with them).
final class VowelHearing {
  #if canImport(SherpaOnnxC)
  private let recognizer: OpaquePointer

  init(encoder: String, decoder: String, tokens: String) throws {
    for file in [encoder, decoder, tokens] where !FileManager.default.fileExists(atPath: file) {
      throw HearingError.missing
    }
    let values: [String] = [encoder, decoder, tokens, "ar", "transcribe", "cpu", "greedy_search"]
    let strings: [UnsafeMutablePointer<CChar>?] = values.map { strdup($0) }
    defer { strings.forEach { free($0) } }
    var config = SherpaOnnxOfflineRecognizerConfig()
    config.feat_config.sample_rate = 16_000
    config.feat_config.feature_dim = 80
    config.model_config.whisper.encoder = UnsafePointer(strings[0])
    config.model_config.whisper.decoder = UnsafePointer(strings[1])
    config.model_config.tokens = UnsafePointer(strings[2])
    config.model_config.whisper.language = UnsafePointer(strings[3])
    config.model_config.whisper.task = UnsafePointer(strings[4])
    config.model_config.whisper.tail_paddings = -1
    config.model_config.provider = UnsafePointer(strings[5])
    // Both cores: it runs on the module's one model queue, never at once with the follower's model, so
    // the quicker it's done the sooner the follower hears again.
    config.model_config.num_threads = 2
    config.decoding_method = UnsafePointer(strings[6])
    guard let made = SherpaOnnxCreateOfflineRecognizer(&config) else { throw HearingError.load }
    recognizer = made
  }

  deinit {
    SherpaOnnxDestroyOfflineRecognizer(recognizer)
  }

  /// What was recited in these 16 kHz mono samples (at most 30 s), with its harakat.
  func hear(_ samples: [Float]) -> String {
    guard !samples.isEmpty, let stream = SherpaOnnxCreateOfflineStream(recognizer) else { return "" }
    defer { SherpaOnnxDestroyOfflineStream(stream) }
    // Vowelled Arabic takes more tokens a second than sherpa's default allows (6): it would cut the
    // ayah short.
    SherpaOnnxOfflineStreamSetOption(stream, "max_tokens_per_second", "25")
    samples.withUnsafeBufferPointer { SherpaOnnxAcceptWaveformOffline(stream, 16_000, $0.baseAddress, Int32($0.count)) }
    SherpaOnnxDecodeOfflineStream(recognizer, stream)
    guard let result = SherpaOnnxGetOfflineStreamResult(stream) else { return "" }
    defer { SherpaOnnxDestroyOfflineRecognizerResult(result) }
    let text = result.pointee.text.map { String(cString: $0) } ?? ""
    return text.split(whereSeparator: { $0 == " " }).joined(separator: " ")
  }
  #else
  init(encoder: String, decoder: String, tokens: String) throws {
    throw HearingError.notBuilt
  }

  func hear(_ samples: [Float]) -> String { "" }
  #endif
}

enum HearingError: Error, CustomStringConvertible {
  case missing, load, notBuilt

  var description: String {
    switch self {
    case .missing: return "The speech model isn't downloaded"
    case .load: return "The speech model couldn't be loaded"
    case .notBuilt: return "This build doesn't include the speech model's runtime"
    }
  }
}
