import ExpoModulesCore
import Combine
import SwiftUI

final class ListeningOrbProps: ExpoSwiftUI.ViewProps {
  /// What the capsule says ("Listening", "2 words to check").
  @Field var label: String = ""
  /// The page's ink, as #RRGGBB.
  @Field var inkHex: String = "#000000"
  /// Kept so the JS side's props still match; the listening bars are drawn in the ink alone and no
  /// longer read these.
  @Field var orbHex: [String] = []
  @Field var dark: Bool = false
  var onStop = EventDispatcher()
}

/// While following a recitation: a capsule of the same glass as the round buttons beside it, stop at
/// its leading end, the note in the middle, and at the trailing end five short rounded bars in the
/// page's ink that rise with the reciter's voice, the way Voice Memos and dictation show they're
/// hearing you. The level comes straight from the microphone tap.
struct ListeningOrbView: ExpoSwiftUI.View {
  @ObservedObject var props: ListeningOrbProps
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var level: CGFloat = 0
  /// The voice's last few moments, oldest first, newest at the trailing end.
  @State private var history: [CGFloat] = Array(repeating: 0, count: VoiceBars.count)
  /// What the bars show: each eases toward its moment, so nothing jumps.
  @State private var bars: [CGFloat] = Array(repeating: 0, count: VoiceBars.count)
  /// The quiet idle drift, added to each tick (none where motion is reduced).
  @State private var phase: Double = 0
  @State private var tick: Int = 0
  @State private var ticker = Timer.publish(every: 1 / 30, on: .main, in: .common).autoconnect()

  /// As tall as the round glass buttons beside it (52), the stop and the bars each in a 44 point
  /// square inset 4 from the ends, so the note sits in the true middle.
  private static let height: CGFloat = 52
  private static let target: CGFloat = 44
  private static let inset: CGFloat = 4

  init(props: ListeningOrbProps) {
    self.props = props
  }

  var body: some View {
    let ink = Color(hex: props.inkHex)
    HStack(spacing: 0) {
      Button {
        props.onStop()
      } label: {
        Image(systemName: "stop.fill")
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(ink)
          .frame(width: Self.target, height: Self.target)
          .background(Circle().fill(ink.opacity(0.08)))
          .contentShape(Circle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Stop listening")

      Text(props.label)
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(ink)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 8)
        .contentTransition(.opacity)
        .animation(.easeInOut(duration: 0.2), value: props.label)
        .accessibilityAddTraits(.updatesFrequently)

      VoiceBars(ink: ink, values: bars, drift: reduceMotion ? nil : phase)
        .frame(width: Self.target, height: Self.target)
        .accessibilityHidden(true)
    }
    .padding(.horizontal, Self.inset)
    .frame(height: Self.height)
    .modifier(GlassCapsule())
    .environment(\.colorScheme, props.dark ? .dark : .light)
    // Centred in its view, the safe area ignored: hosted near the home indicator, the view's bottom
    // inset pushed the capsule up off the line of the round buttons beside it.
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .ignoresSafeArea()
    .onReceive(ticker) { _ in step() }
  }

  private func step() {
    // Speech sits around 0.01 to 0.1 RMS: brought to 0...1, eased so it rises quickly and settles softly.
    let target = min(1, CGFloat(RecitationMicLevel.current).squareRoot() * 3.2)
    level += (target - level) * (target > level ? 0.42 : 0.12)
    tick += 1
    var moments = history
    if reduceMotion {
      // Nothing travels: the five bars stand as one shape, taller in the middle, that grows and
      // settles with the voice.
      moments = VoiceBars.shape.map { $0 * level }
    } else {
      // Every tenth of a second the bars step one place toward the leading end, the newest moment
      // at the trailing end; between steps the newest follows the voice live.
      if tick % 3 == 0 {
        moments.removeFirst()
        moments.append(level)
      } else {
        moments[moments.count - 1] = level
      }
      phase += 1.2 / 30
    }
    var shown = bars
    for i in shown.indices {
      shown[i] += (moments[i] - shown[i]) * 0.4
    }
    history = moments
    bars = shown
  }
}

/// The sign that the phone is hearing them: five short rounded bars in the page's ink, nothing else.
/// Quiet, they rest as small soft dots; as they recite they rise and darken with the voice. No glow,
/// no blur, no gradient. Where motion is reduced nothing drifts or travels, but the bars still follow
/// the voice, since that is what they say.
private struct VoiceBars: View {
  static let count = 5
  /// The standing shape where motion is reduced, middle tallest.
  static let shape: [CGFloat] = [0.55, 0.8, 1, 0.8, 0.55]

  let ink: Color
  /// 0...1 per bar, oldest first.
  let values: [CGFloat]
  /// The idle drift's phase, or nil where motion is reduced.
  let drift: Double?

  private static let width: CGFloat = 4
  private static let spacing: CGFloat = 3
  /// Shortest (a dot, as wide as the bar) and tallest, in points.
  private static let shortest: CGFloat = 4
  private static let tallest: CGFloat = 26

  var body: some View {
    HStack(alignment: .center, spacing: Self.spacing) {
      ForEach(0..<Self.count, id: \.self) { i in
        let v: CGFloat = i < values.count ? max(0, min(1, values[i])) : 0
        Capsule()
          .fill(ink.opacity(0.4 + 0.6 * Double(v)))
          .frame(width: Self.width, height: height(v, at: i))
      }
    }
  }

  private func height(_ v: CGFloat, at i: Int) -> CGFloat {
    var h: CGFloat = Self.shortest + (Self.tallest - Self.shortest) * v
    if let drift {
      // A slow ripple of a point or two across the dots while they're quiet, so it reads as live
      // even in a pause; it fades out as the voice comes in.
      let wave: CGFloat = CGFloat((sin(drift * 2 - Double(i) * 0.9) + 1) / 2)
      h += 3 * wave * (1 - v)
    }
    return h
  }
}

/// Glass on iOS 26, as the round buttons beside it; the system's material before it.
private struct GlassCapsule: ViewModifier {
  func body(content: Content) -> some View {
    if #available(iOS 26.0, *) {
#if compiler(>=6.2)
      content.glassEffect(.regular, in: Capsule())
#else
      content.background(.regularMaterial, in: Capsule())
#endif
    } else {
      content.background(.regularMaterial, in: Capsule())
    }
  }
}

/// The microphone's loudness (RMS of its last tap buffer), set by RecitationMicModule.
enum RecitationMicLevel {
  static var current: Float = 0
}

private extension Color {
  /// "#RRGGBB" (or "RRGGBB"); clear if it doesn't parse.
  init(hex: String) {
    let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    guard s.count == 6, let v = UInt32(s, radix: 16) else {
      self = .clear
      return
    }
    self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
  }
}
