import ExpoModulesCore
import Combine
import SwiftUI

final class ListeningOrbProps: ExpoSwiftUI.ViewProps {
  /// What the capsule says over the orb ("Listening", "2 words to check").
  @Field var label: String = ""
  /// The page's ink and the orb's three colours, as #RRGGBB (from design/tokens.json).
  @Field var inkHex: String = "#000000"
  @Field var orbHex: [String] = []
  @Field var dark: Bool = false
  var onStop = EventDispatcher()
}

/// While following a recitation: a glass capsule with the stop button at its leading end and, behind
/// the words, soft colour that drifts and swells with the reciter's voice, so it shows at a glance that
/// the phone is hearing them. The level comes straight from the microphone tap, about twelve times a
/// second.
struct ListeningOrbView: ExpoSwiftUI.View {
  @ObservedObject var props: ListeningOrbProps
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var level: CGFloat = 0

  init(props: ListeningOrbProps) {
    self.props = props
  }

  var body: some View {
    let ink = Color(hex: props.inkHex)
    let colours = props.orbHex.map { Color(hex: $0) }
    HStack(spacing: 0) {
      Button {
        props.onStop()
      } label: {
        Image(systemName: "stop.fill")
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(ink)
          .frame(width: 44, height: 44)
          .background(Circle().fill(.ultraThinMaterial))
          .contentShape(Circle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Stop listening")
      .padding(.leading, 6) // centres the 44 point button in the 56 point capsule

      Text(props.label)
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(ink)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 12)
        .accessibilityAddTraits(.updatesFrequently)
    }
    .frame(height: 56)
    .background {
      ZStack {
        Capsule().fill(.ultraThinMaterial)
        if colours.count >= 3 {
          TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { timeline in
            Orb(colours: colours, time: timeline.date.timeIntervalSinceReferenceDate, level: level, still: reduceMotion, dark: props.dark)
          }
          .clipShape(Capsule())
        }
      }
    }
    .clipShape(Capsule())
    .onReceive(Timer.publish(every: 1 / 15, on: .main, in: .common).autoconnect()) { _ in
      // Speech sits around 0.01 to 0.1 RMS: brought to 0...1, eased so it swells and settles softly.
      let target = min(1, CGFloat(RecitationMicLevel.current).squareRoot() * 3.2)
      level += (target - level) * (target > level ? 0.5 : 0.15)
    }
  }
}

/// Three blurred lights wandering inside the capsule, larger and brighter as the voice rises.
private struct Orb: View {
  let colours: [Color]
  let time: Double
  let level: CGFloat
  let still: Bool
  let dark: Bool

  var body: some View {
    GeometryReader { geo in
      let w = geo.size.width, h = geo.size.height
      let t = still ? 0 : time
      ZStack {
        ForEach(0..<3, id: \.self) { i in
          let phase = Double(i) * 2.1
          let x = w * (0.35 + 0.3 * sin(t * (0.35 + Double(i) * 0.12) + phase))
          let y = h * (0.5 + 0.35 * cos(t * (0.5 + Double(i) * 0.1) + phase))
          let size = h * (1.1 + 0.5 * level + 0.15 * sin(t * 0.8 + phase))
          Circle()
            .fill(colours[i % colours.count])
            .frame(width: size * 1.6, height: size)
            .position(x: x, y: y)
        }
      }
      .blur(radius: h * 0.42)
      .opacity((dark ? 0.55 : 0.75) * (0.55 + 0.45 * level))
    }
    .allowsHitTesting(false)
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
