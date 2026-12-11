import ExpoModulesCore
import Combine
import SwiftUI

final class ListeningOrbProps: ExpoSwiftUI.ViewProps {
  /// What the capsule says ("Listening", "2 words to check").
  @Field var label: String = ""
  /// The page's ink and accent, as #RRGGBB (from design/tokens.json).
  @Field var inkHex: String = "#000000"
  @Field var accentHex: String = ""
  @Field var dark: Bool = false
  var onStop = EventDispatcher()
}

/// While following a recitation: a capsule of the same glass as the round buttons beside it, stop at
/// its leading end, the note in the middle, and at the trailing end a small waveform in the page's
/// accent that rises and falls with the reciter's voice, so it shows at a glance that the phone is
/// hearing them. The level comes straight from the microphone tap.
struct ListeningOrbView: ExpoSwiftUI.View {
  @ObservedObject var props: ListeningOrbProps
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var level: CGFloat = 0

  /// As tall as the round glass buttons beside it (52), the stop and the waveform each in a 44 point
  /// square inset 4 from the ends, so the note sits in the true middle.
  private static let height: CGFloat = 52
  private static let target: CGFloat = 44
  private static let inset: CGFloat = 4

  init(props: ListeningOrbProps) {
    self.props = props
  }

  var body: some View {
    let ink = Color(hex: props.inkHex)
    let accent = props.accentHex.isEmpty ? ink : Color(hex: props.accentHex)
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

      TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { timeline in
        Waveform(colour: accent, time: reduceMotion ? 0 : timeline.date.timeIntervalSinceReferenceDate, level: level)
      }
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
    .onReceive(Timer.publish(every: 1 / 20, on: .main, in: .common).autoconnect()) { _ in
      // Speech sits around 0.01 to 0.1 RMS: brought to 0...1, eased so it rises quickly and settles softly.
      let target = min(1, CGFloat(RecitationMicLevel.current).squareRoot() * 3.2)
      level += (target - level) * (target > level ? 0.55 : 0.18)
    }
  }
}

/// Five rounded bars, the middle ones tallest, each moving at its own pace; quiet, they rest as dots.
private struct Waveform: View {
  let colour: Color
  let time: Double
  let level: CGFloat

  private static let shape: [CGFloat] = [0.45, 0.8, 1, 0.8, 0.45]
  private static let bar: CGFloat = 3
  private static let gap: CGFloat = 3
  private static let tallest: CGFloat = 20

  var body: some View {
    HStack(spacing: Self.gap) {
      ForEach(0..<Self.shape.count, id: \.self) { (i: Int) in
        Capsule()
          .fill(colour)
          .frame(width: Self.bar, height: height(of: i))
      }
    }
    .opacity(0.5 + 0.5 * Double(level))
  }

  private func height(of i: Int) -> CGFloat {
    let n = Double(i)
    let wobble: Double = 0.6 + 0.4 * sin(time * (5.2 + n * 1.3) + n * 1.7)
    let rise: CGFloat = (Self.tallest - Self.bar) * level * Self.shape[i] * CGFloat(wobble)
    return max(Self.bar, Self.bar + rise)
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
