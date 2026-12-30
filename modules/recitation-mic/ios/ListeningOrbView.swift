import ExpoModulesCore
import Combine
import SwiftUI

final class ListeningOrbProps: ExpoSwiftUI.ViewProps {
  /// What the capsule says ("Listening", "2 words to check").
  @Field var label: String = ""
  /// The page's ink, as #RRGGBB.
  @Field var inkHex: String = "#000000"
  /// Kept so the JS side's props still match; the listening ring is drawn in the ink alone and no
  /// longer reads these.
  @Field var orbHex: [String] = []
  @Field var dark: Bool = false
  var onStop = EventDispatcher()
}

/// While following a recitation: a capsule of the same glass as the round buttons beside it, stop at
/// its leading end, the note in the middle, and at the trailing end a thin ring in the page's ink that
/// opens and thickens with the reciter's voice, so it shows at a glance that the phone is hearing
/// them. The level comes straight from the microphone tap.
struct ListeningOrbView: ExpoSwiftUI.View {
  @ObservedObject var props: ListeningOrbProps
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var level: CGFloat = 0
  /// Where the ring's quiet breath is: added to each tick, so it never jumps.
  @State private var phase: Double = 0
  @State private var ticker = Timer.publish(every: 1 / 30, on: .main, in: .common).autoconnect()

  /// As tall as the round glass buttons beside it (52), the stop and the ring each in a 44 point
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

      ListeningRing(ink: ink, level: level, breath: CGFloat(sin(phase)), side: Self.target)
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
    .onReceive(ticker) { _ in
      // Speech sits around 0.01 to 0.1 RMS: brought to 0...1, eased so it rises quickly and settles softly.
      let target = min(1, CGFloat(RecitationMicLevel.current).squareRoot() * 3.2)
      level += (target - level) * (target > level ? 0.42 : 0.12)
      // A slow breath, about one every four seconds; none where motion is reduced.
      if !reduceMotion { phase += 1.6 / 30 }
    }
  }
}

/// The sign that the phone is hearing them: one thin ring in the page's ink, the same family as the
/// Qibla dial's single ring. Quiet, it rests thin and faint and breathes a little; as they recite it
/// opens, thickens and darkens with the voice. No glow, no blur, no gradient. Where motion is reduced
/// it doesn't breathe, but still follows the voice, since that is what it says.
private struct ListeningRing: View {
  let ink: Color
  let level: CGFloat
  /// -1...1, the quiet breath (0 where motion is reduced).
  let breath: CGFloat
  /// The square it sits in.
  let side: CGFloat

  /// Its diameter quiet and at the loudest, as parts of its square.
  private static let resting: CGFloat = 0.46
  private static let loudest: CGFloat = 0.7
  /// Its line quiet and at the loudest, in points.
  private static let thinnest: CGFloat = 1.5
  private static let thickest: CGFloat = 4

  var body: some View {
    let quiet: CGFloat = 1 - level
    let part: CGFloat = Self.resting + (Self.loudest - Self.resting) * level + 0.03 * breath * quiet
    let diameter: CGFloat = side * part
    let line: CGFloat = Self.thinnest + (Self.thickest - Self.thinnest) * level
    Circle()
      .strokeBorder(ink.opacity(0.45 + 0.55 * Double(level)), lineWidth: line)
      .frame(width: diameter, height: diameter)
      .frame(width: side, height: side)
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
