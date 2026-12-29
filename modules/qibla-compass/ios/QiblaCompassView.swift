import CoreLocation
import ExpoModulesCore
import SwiftUI
import UIKit

final class QiblaCompassProps: ExpoSwiftUI.ViewProps {
  /// Degrees from true north to the Kaaba, and whether it is known (a location is set).
  @Field var qiblaBearing: Double = 0
  @Field var hasLocation: Bool = false
  /// Half-width, in degrees, of the headings counted as facing the Qibla.
  @Field var tolerance: Double = 5
  /// Magnetic declination where the phone is (east positive), so the dial shows true north.
  @Field var declination: Double = 0
  /// The compass runs only while its tab is on screen.
  @Field var active: Bool = true
  /// Bumped by "Try again": starts the compass afresh.
  @Field var restartNonce: Int = 0
  /// The night palette, as #RRGGBB or #RRGGBBAA (from design/tokens.json).
  @Field var textHex: String = "#FFFFFF"
  @Field var secondaryHex: String = "#FFFFFF"
  @Field var markHex: String = "#FFFFFF"
  @Field var hairlineHex: String = "#FFFFFF"
  @Field var rimHex: String = "#FFFFFF"
  @Field var northHex: String = "#FFFFFF"
  @Field var accentHex: String = "#FFFFFF"
  @Field var accentSoftHex: String = "#FFFFFF"
  /// The sky behind the middle of the dial: the disc the arrow sits on, and the Kaaba drawn on the accent.
  @Field var faceHex: String = "#100F22"
  /// Type sizes and tracking (from the type scale), for a 324 point dial; scaled with it.
  @Field var heroSize: Double = 64
  @Field var heroTracking: Double = -2
  @Field var headlineSize: Double = 17
  @Field var captionSize: Double = 12
  @Field var subheadSize: Double = 15
  /// Status for the words under the dial: see QiblaCompassView.report().
  var onStatus = EventDispatcher()
}

/// Core Location's heading, settled and unwrapped for the dial. Lives on the main thread.
final class CompassHeading: NSObject, ObservableObject, CLLocationManagerDelegate {
  /// The heading to show, in degrees from true north, unwrapped (it can run past 360 so the dial
  /// always turns the short way). Kept when the compass stops, so it starts again from where it was.
  @Published private(set) var target: Double?
  /// A reading taken since this start has come in: `target` is where the phone points now.
  @Published private(set) var live = false
  /// The readings have settled: only then can facing the Qibla be called.
  @Published private(set) var steady = false
  /// Calibration, as levels: 3 within 20 degrees, 2 within 35, 1 within 50, 0 worse; -1 before any.
  @Published private(set) var level = -1
  /// No reading arrived a few seconds after starting (the sensor is there but silent).
  @Published private(set) var stalled = false

  let available = CLLocationManager.headingAvailable()
  var declination: Double = 0

  // Each time the compass starts, iOS first hands back its last cached heading (passed over by its
  // time), and the sensor takes a moment to settle after that. The dial follows from the first fresh
  // reading; `steady` waits for this many readings, at least this long, that agree.
  private static let settleReadings = 5
  private static let settleSeconds = 0.6
  private static let settleSpread = 6.0
  /// Readings closer than this to the current target are sensor noise.
  private static let noise = 0.4

  private let manager = CLLocationManager()
  private var running = false
  private var heard = false
  private var recent: [Double] = []
  private var startedAt = Date()
  private var stallTimer: Timer?

  override init() {
    super.init()
    manager.delegate = self
    manager.headingFilter = kCLHeadingFilterNone
    manager.headingOrientation = .portrait
  }

  deinit {
    stallTimer?.invalidate()
    manager.stopUpdatingHeading()
  }

  func start() {
    guard available, !running else { return }
    running = true
    heard = false
    recent = []
    startedAt = Date()
    live = false
    steady = false
    level = -1
    stalled = false
    manager.startUpdatingHeading()
    stallTimer?.invalidate()
    stallTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: false) { [weak self] _ in
      guard let self, self.running, !self.heard else { return }
      self.stalled = true
    }
  }

  func stop() {
    guard running else { return }
    running = false
    stallTimer?.invalidate()
    stallTimer = nil
    manager.stopUpdatingHeading()
  }

  func locationManager(_ manager: CLLocationManager, didUpdateHeading heading: CLHeading) {
    guard running, heading.timestamp >= startedAt else { return }
    heard = true
    if stalled { stalled = false }
    let accuracy = heading.headingAccuracy
    let next = accuracy < 0 ? 0 : accuracy < 20 ? 3 : accuracy < 35 ? 2 : accuracy < 50 ? 1 : 0
    if next != level { level = next }
    guard heading.magneticHeading >= 0 else { return }
    // Always magnetic heading plus the model's declination: iOS's own true heading needs a location
    // fix on this manager, and switching between the two would make the dial jump.
    let raw = Self.wrap(heading.magneticHeading + declination)

    if !steady {
      recent.append(raw)
      if recent.count > Self.settleReadings { recent.removeFirst() }
      if recent.count == Self.settleReadings,
         Date().timeIntervalSince(startedAt) >= Self.settleSeconds,
         next >= 2,
         recent.allSatisfy({ abs(Self.turn(from: raw, to: $0)) <= Self.settleSpread }) {
        steady = true
      }
    }
    guard let current = target else {
      // The short way from north, so the first sweep is never more than half a turn.
      target = raw > 180 ? raw - 360 : raw
      live = true
      return
    }
    if !live { live = true }
    let d = Self.turn(from: current, to: raw)
    if abs(d) < Self.noise { return }
    target = current + d
  }

  func locationManagerShouldDisplayHeadingCalibration(_ manager: CLLocationManager) -> Bool {
    false // the screen says how to calibrate in its own words
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // Heading failures are passing interference; the stall timer covers silence.
  }

  /// 0..<360.
  static func wrap(_ deg: Double) -> Double {
    let r = deg.truncatingRemainder(dividingBy: 360)
    return r < 0 ? r + 360 : r
  }

  /// The signed shortest turn from one heading to another, -180...180.
  static func turn(from a: Double, to b: Double) -> Double {
    wrap(b - a + 180) - 180
  }
}

/// The Qibla compass: a rose that turns with the phone, the Kaaba just outside its ring at the Qibla's
/// bearing with a line out to it, and the phone's arrow fixed in the middle. When the phone faces the
/// Qibla, the rim and the arrow take the accent together, with one firm tap.
struct QiblaCompassView: ExpoSwiftUI.View {
  @ObservedObject var props: QiblaCompassProps
  @StateObject private var compass = CompassHeading()
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var aligned = false
  @State private var lastLock = Date.distantPast
  @State private var lastReport = ""
  private let tap = UIImpactFeedbackGenerator(style: .medium)

  init(props: QiblaCompassProps) {
    self.props = props
  }

  private struct Mark: Identifiable {
    let deg: Double
    let label: String
    let cardinal: Bool
    var id: Double { deg }
  }

  private static let marks: [Mark] = stride(from: 0, to: 360, by: 30).map { (d: Int) -> Mark in
    switch d {
    case 0: return Mark(deg: 0, label: "N", cardinal: true)
    case 90: return Mark(deg: 90, label: "E", cardinal: true)
    case 180: return Mark(deg: 180, label: "S", cardinal: true)
    case 270: return Mark(deg: 270, label: "W", cardinal: true)
    default: return Mark(deg: Double(d), label: String(d), cardinal: false)
    }
  }

  private var heading: Double { compass.target ?? 0 }
  private var settled: Bool { compass.live }
  private var calibrating: Bool { !settled || (compass.level >= 0 && compass.level <= 1) }

  var body: some View {
    GeometryReader { geo in
      // Laid out for a 324 point square (a 300 point dial and room for the pointer), scaled to fit.
      let k = min(geo.size.width, geo.size.height) / 324
      ZStack {
        dial(k: k)
      }
      .frame(width: geo.size.width, height: geo.size.height)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Qibla compass")
    .accessibilityValue(spoken)
    .accessibilityAddTraits(.updatesFrequently)
    .onAppear {
      compass.declination = props.declination
      run()
    }
    .onDisappear { compass.stop() }
    .onChange(of: props.active) { _ in run() }
    .onChange(of: props.restartNonce) { _ in
      compass.stop()
      run()
    }
    .onChange(of: props.declination) { compass.declination = $0 }
    .onChange(of: compass.target) { _ in update() }
    .onChange(of: compass.live) { _ in update() }
    .onChange(of: compass.steady) { _ in update() }
    .onChange(of: compass.level) { _ in update() }
    .onChange(of: compass.stalled) { _ in report() }
    .onChange(of: props.qiblaBearing) { _ in update() }
    .onChange(of: props.hasLocation) { _ in update() }
  }

  // MARK: Drawing

  /// The compass ring's radius, as a share of the dial's: the Kaaba rides just outside it.
  private static let ring: CGFloat = 0.75

  @ViewBuilder
  private func dial(k: CGFloat) -> some View {
    let size = 300 * k
    let r = size / 2
    let ring = r * Self.ring
    let text = Color(hexString: props.textHex)
    let accent = Color(hexString: props.accentHex)
    let fade: Animation = .easeInOut(duration: reduceMotion ? 0.15 : 0.3)

    ZStack {
      rose(k: k, r: r)
        .rotationEffect(.degrees(-heading))
        .animation(reduceMotion ? .linear(duration: 0.08) : .interpolatingSpring(stiffness: 240, damping: 32), value: heading)

      // The rim takes the accent when facing the Qibla.
      Circle()
        .stroke(accent, lineWidth: 2 * k)
        .frame(width: ring * 2, height: ring * 2)
        .opacity(aligned ? 1 : 0)

      // The phone: an arrow, always up, on a disc of the sky so it stands clear of the rose. Always
      // drawn, so coming back to the tab nothing blinks while the compass picks up again.
      Circle()
        .fill(Color(hexString: props.faceHex))
        .frame(width: 42 * k, height: 42 * k)
      Arrow()
        .fill(aligned ? accent : text)
        .frame(width: 25 * k, height: 31 * k)
        .offset(y: -3.5 * k)
    }
    .frame(width: size, height: size)
    .animation(fade, value: aligned)
    .animation(fade, value: calibrating)
  }

  /// The rose, drawn north-up and turned with the phone: fine ticks round the ring, longer at the
  /// cardinals, a faint four-point rose inside an inner ring, the four letters, and the line out to
  /// the Kaaba, which rides just outside the ring.
  @ViewBuilder
  private func rose(k: CGFloat, r: CGFloat) -> some View {
    let text = Color(hexString: props.textHex)
    let secondary = Color(hexString: props.secondaryHex)
    let track = Color(hexString: props.rimHex)
    let hairline = Color(hexString: props.hairlineHex)
    let accent = Color(hexString: props.accentHex)
    // The rose is laid out on an 88 unit ring.
    let u = r * Self.ring / 88

    ZStack {
      Canvas { ctx, size in
        let c = CGPoint(x: size.width / 2, y: size.height / 2)
        func at(_ deg: Double, _ rad: CGFloat) -> CGPoint {
          let a = CGFloat(deg - 90) * .pi / 180
          return CGPoint(x: c.x + cos(a) * rad, y: c.y + sin(a) * rad)
        }
        func spoke(_ deg: Double, _ from: CGFloat, _ to: CGFloat, _ color: Color, _ width: CGFloat) {
          var p = Path()
          p.move(to: at(deg, from))
          p.addLine(to: at(deg, to))
          ctx.stroke(p, with: .color(color), lineWidth: width)
        }
        // The ring itself, always there; it takes the accent when facing the Qibla.
        ctx.stroke(Path(ellipseIn: CGRect(x: c.x - 88 * u, y: c.y - 88 * u, width: 176 * u, height: 176 * u)), with: .color(secondary.opacity(0.6)), lineWidth: 1.5 * u)
        for i in 0..<120 {
          let deg = Double(i * 3)
          if i % 30 == 0 { spoke(deg, 74 * u, 88 * u, text, 2.2 * u) }
          else if i % 5 == 0 { spoke(deg, 78 * u, 86 * u, secondary, 1.2 * u) }
          else { spoke(deg, 80 * u, 86 * u, track, 0.8 * u) }
        }
        ctx.stroke(Path(ellipseIn: CGRect(x: c.x - 46 * u, y: c.y - 46 * u, width: 92 * u, height: 92 * u)), with: .color(hairline), lineWidth: max(1, u))
        // Four points, each a lit half and a shaded half.
        for n in 0..<4 {
          let deg = Double(n * 90)
          for (side, shade) in [(-1.0, 0.26), (1.0, 0.12)] {
            var p = Path()
            p.move(to: c)
            p.addLine(to: at(deg, 44 * u))
            p.addLine(to: at(deg + side * 45, 6 * u * 1.414))
            p.closeSubpath()
            ctx.fill(p, with: .color(text.opacity(shade)))
          }
        }
        if props.hasLocation {
          spoke(props.qiblaBearing, 24 * u, 86 * u, accent, (aligned ? 2 : 1.5) * u)
          var tip = Path()
          tip.move(to: at(props.qiblaBearing, 89 * u))
          tip.addLine(to: at(props.qiblaBearing - 3.2, 97 * u))
          tip.addLine(to: at(props.qiblaBearing + 3.2, 97 * u))
          tip.closeSubpath()
          ctx.fill(tip, with: .color(accent))
        }
      }

      ForEach(Self.marks.filter { $0.cardinal }) { (m: Mark) in
        Text(m.label)
          .font(.system(size: props.headlineSize * k, weight: .semibold))
          .foregroundStyle(m.label == "N" ? Color(hexString: props.northHex) : text)
          .fixedSize()
          .rotationEffect(.degrees(heading - m.deg)) // stays upright as the rose turns
          .offset(y: -62 * u)
          .rotationEffect(.degrees(m.deg))
      }

      if props.hasLocation {
        ZStack {
          Circle().fill(accent)
          kaaba
            .frame(width: 13 * u, height: 13 * u)
            .foregroundStyle(Color(hexString: props.faceHex))
        }
        .frame(width: 24 * u, height: 24 * u)
        .rotationEffect(.degrees(heading - props.qiblaBearing))
        .offset(y: -106 * u)
        .rotationEffect(.degrees(props.qiblaBearing))
      }
    }
    .frame(width: 2 * r, height: 2 * r)
  }

  @ViewBuilder
  private var kaaba: some View {
    if let image = Self.kaabaImage {
      Image(uiImage: image).renderingMode(.template).resizable().scaledToFit()
    } else {
      Image(systemName: "cube.fill").resizable().scaledToFit()
    }
  }

  private static let kaabaImage: UIImage? = {
    let candidates = [Bundle(for: CompassHeading.self), Bundle.main]
    for b in candidates {
      if let url = b.url(forResource: "QiblaCompassAssets", withExtension: "bundle"),
         let bundle = Bundle(url: url),
         let image = UIImage(named: "kaaba", in: bundle, compatibleWith: nil) {
        return image.withRenderingMode(.alwaysTemplate)
      }
    }
    return nil
  }()

  // MARK: State

  private func run() {
    if props.active { compass.start() } else {
      compass.stop()
      if aligned { aligned = false }
    }
    report()
  }

  /// Facing the Qibla: only at the compass's best accuracy, with a little give on the way out so it
  /// doesn't flicker at the edge. One firm tap on arriving, at most every second and a half.
  private func update() {
    let ok = props.active && compass.available && compass.steady && compass.level == 3 && props.hasLocation
    let off = abs(CompassHeading.turn(from: heading, to: props.qiblaBearing))
    let now = ok && off < (aligned ? props.tolerance + 1.5 : props.tolerance)
    if now != aligned {
      aligned = now
      if now && Date().timeIntervalSince(lastLock) > 1.5 {
        lastLock = Date()
        tap.impactOccurred()
        UIAccessibility.post(notification: .announcement, argument: "Facing the Qibla")
      } else if ok && off < props.tolerance + 15 {
        tap.prepare()
      }
    }
    report()
  }

  /// Tells JavaScript what the words under the dial need, only when something it shows has changed.
  private func report() {
    let deg = Int(CompassHeading.wrap(heading).rounded()) % 360
    let status: [String: Any] = [
      "available": compass.available,
      "stalled": compass.stalled,
      "settled": settled,
      "accuracy": compass.level,
      "heading": deg,
      "aligned": aligned,
    ]
    let key = "\(compass.available)\(compass.stalled)\(settled)\(compass.level)\(deg)\(aligned)"
    if key == lastReport { return }
    lastReport = key
    props.onStatus(status)
  }

  private var spoken: String {
    if !compass.available {
      return "Qibla is \(Int(props.qiblaBearing.rounded())) degrees from north, \(Self.cardinalWord(props.qiblaBearing).lowercased())."
    }
    if calibrating { return "Compass is calibrating." }
    let deg = Int(CompassHeading.wrap(heading).rounded()) % 360
    let dir = Self.cardinalWord(heading).lowercased()
    if aligned { return "Facing the Qibla. Heading \(deg) degrees, \(dir)." }
    return "Heading \(deg) degrees, \(dir)." + (props.hasLocation ? " Qibla is at \(Int(props.qiblaBearing.rounded())) degrees." : "")
  }

  private static let words = ["North", "North-east", "East", "South-east", "South", "South-west", "West", "North-west"]

  static func cardinalWord(_ deg: Double) -> String {
    words[Int((CompassHeading.wrap(deg) / 45).rounded()) % 8]
  }
}

/// The phone's arrow: a point up, its tail notched.
private struct Arrow: Shape {
  func path(in rect: CGRect) -> Path {
    var p = Path()
    p.move(to: CGPoint(x: rect.midX, y: rect.minY))
    p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
    p.addLine(to: CGPoint(x: rect.midX, y: rect.minY + rect.height * 0.79))
    p.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
    p.closeSubpath()
    return p
  }
}

private extension Color {
  /// "#RRGGBB" or "#RRGGBBAA"; clear if it doesn't parse.
  init(hexString: String) {
    let s = hexString.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    guard s.count == 6 || s.count == 8, let v = UInt64(s, radix: 16) else {
      self = .clear
      return
    }
    let rgba = s.count == 6 ? (v << 8) | 0xFF : v
    self.init(
      .sRGB,
      red: Double((rgba >> 24) & 0xFF) / 255,
      green: Double((rgba >> 16) & 0xFF) / 255,
      blue: Double((rgba >> 8) & 0xFF) / 255,
      opacity: Double(rgba & 0xFF) / 255
    )
  }
}
