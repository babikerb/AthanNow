import ExpoModulesCore
import Combine
import SwiftUI

final class ListeningOrbProps: ExpoSwiftUI.ViewProps {
  /// What the capsule says ("Listening", "2 words to check").
  @Field var label: String = ""
  /// The page's ink, as #RRGGBB.
  @Field var inkHex: String = "#000000"
  /// The orb's colours, as #RRGGBB (palette.voiceOrb in design/tokens.json): its deep glass, the four
  /// lights turning in it, and its core.
  @Field var orbHex: [String] = []
  @Field var dark: Bool = false
  var onStop = EventDispatcher()
}

/// While following a recitation: a capsule of the same glass as the round buttons beside it, stop at
/// its leading end, the note in the middle, and at the trailing end an orb of light that swells, turns
/// faster and brightens with the reciter's voice, so it shows at a glance that the phone is hearing
/// them. The level comes straight from the microphone tap.
struct ListeningOrbView: ExpoSwiftUI.View {
  @ObservedObject var props: ListeningOrbProps
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var level: CGFloat = 0
  /// How far the orb's light has turned: added to each tick, faster with the voice, so it never jumps.
  @State private var phase: Double = 0
  @State private var ticker = Timer.publish(every: 1 / 30, on: .main, in: .common).autoconnect()

  /// As tall as the round glass buttons beside it (52), the stop and the orb each in a 44 point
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

      EnergyOrb(colours: props.orbHex.map { Color(hex: $0) }, ink: ink, phase: phase, level: level)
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
      if !reduceMotion { phase += (0.9 + 3.6 * Double(level)) / 30 }
    }
  }
}

/// A ball of deep glass with light turning in it: four soft lights on paths of their own, drawn over
/// each other as light adds up, round a white core; its edge ripples and it swells with the voice, with
/// a faint light of its own round it. Quiet, it breathes. Still where motion is reduced, but for its size.
private struct EnergyOrb: View {
  let colours: [Color]
  let ink: Color
  let phase: Double
  let level: CGFloat

  /// Its size quiet and at the loudest, as parts of its square.
  private static let resting: CGFloat = 0.34
  private static let loudest: CGFloat = 0.45
  private static let points = 48
  /// Room past its square for its light to fade out in.
  private static let spill: CGFloat = 8

  var body: some View {
    let deep = colours.first ?? ink
    let lights = colours.count > 2 ? Array(colours[1..<(colours.count - 1)]) : [ink]
    let core = colours.last ?? ink
    Canvas { context, size in
      let side = min(size.width, size.height) - Self.spill * 2
      let centre = CGPoint(x: size.width / 2, y: size.height / 2)
      let breath: CGFloat = CGFloat(sin(phase * 1.1)) * 0.012 * (1 - level)
      let swell: CGFloat = (Self.loudest - Self.resting) * level
      let radius: CGFloat = side * (Self.resting + swell + breath)
      let edge = outline(centre: centre, radius: radius)

      // The light round it, stronger as it's spoken to.
      context.drawLayer { halo in
        halo.addFilter(.blur(radius: side * 0.07))
        halo.opacity = 0.25 + 0.4 * Double(level)
        halo.fill(edge, with: .color(lights[0]))
      }
      context.drawLayer { ball in
        ball.clip(to: edge)
        ball.fill(Path(CGRect(origin: .zero, size: size)), with: .color(deep))
        ball.blendMode = .plusLighter
        for (i, light) in lights.enumerated() {
          let n = Double(i)
          // Every other one the other way round.
          let way: Double = i % 2 == 0 ? 1 : -1
          let speed: Double = 0.8 + 0.22 * n
          let turn: Double = phase * speed * way + n * 1.6
          let drift: Double = 0.42 + 0.14 * sin(phase * 0.7 + n * 2.1)
          let reach: CGFloat = radius * CGFloat(drift)
          let dx: CGFloat = CGFloat(cos(turn)) * reach
          let dy: CGFloat = CGFloat(sin(turn * 1.15)) * reach
          let at = CGPoint(x: centre.x + dx, y: centre.y + dy)
          let spread: CGFloat = radius * (0.85 + 0.25 * level)
          let glow = Gradient(colors: [light.opacity(0.85), light.opacity(0.3), light.opacity(0)])
          ball.fill(disc(at, spread), with: .radialGradient(glow, center: at, startRadius: 0, endRadius: spread))
        }
        // The core, a point of white when quiet that opens with the voice.
        let heart = radius * (0.4 + 0.4 * level)
        let white = Gradient(colors: [core.opacity(0.55 + 0.4 * Double(level)), core.opacity(0)])
        ball.fill(disc(centre, heart), with: .radialGradient(white, center: centre, startRadius: 0, endRadius: heart))
      }
      // The glass's edge, lit from above.
      let rim = Gradient(colors: [core.opacity(0.6), core.opacity(0.05)])
      context.stroke(
        edge,
        with: .linearGradient(rim, startPoint: CGPoint(x: centre.x, y: centre.y - radius), endPoint: CGPoint(x: centre.x, y: centre.y + radius)),
        lineWidth: 0.8
      )
    }
    .padding(-Self.spill)
  }

  private func disc(_ at: CGPoint, _ r: CGFloat) -> Path {
    Path(ellipseIn: CGRect(x: at.x - r, y: at.y - r, width: r * 2, height: r * 2))
  }

  /// A circle whose edge ripples with the voice; whole waves round it, so it always closes.
  private func outline(centre: CGPoint, radius: CGFloat) -> Path {
    var path = Path()
    for i in 0..<Self.points {
      let a: Double = Double(i) / Double(Self.points) * 2 * Double.pi
      let slow: Double = sin(a * 3 + phase * 1.7) * 0.6
      let quick: Double = sin(a * 5 - phase * 2.3) * 0.4
      let depth: CGFloat = 0.012 + 0.07 * level
      let r: CGFloat = radius * (1 + CGFloat(slow + quick) * depth)
      let point = CGPoint(x: centre.x + CGFloat(cos(a)) * r, y: centre.y + CGFloat(sin(a)) * r)
      if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
    }
    path.closeSubpath()
    return path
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
