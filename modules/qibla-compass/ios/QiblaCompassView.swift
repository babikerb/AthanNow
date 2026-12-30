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
  /// The sky's tone, as #RRGGBB or #RRGGBBAA (from the sky palettes): text for the needle, notch, N
  /// and the Kaaba's badge; secondary for the marks and E S W; hairline for the dial's face (a flat
  /// translucent disc inside the ring); rim for the ring.
  @Field var textHex: String = "#FFFFFF"
  @Field var secondaryHex: String = "#FFFFFF"
  @Field var hairlineHex: String = "#FFFFFF"
  @Field var rimHex: String = "#FFFFFF"
  @Field var accentHex: String = "#FFFFFF"
  /// The sky where the Kaaba rides the ring: the Kaaba is cut in it on its solid badge.
  @Field var faceHex: String = "#100F22"
  /// A set badge (the Qibla tab): the circle in `badgeHex` with the Kaaba in `badgeGlyphHex`, the same
  /// facing or not. Empty (the default) keeps the ink's badge with the Kaaba cut in `faceHex`.
  @Field var badgeHex: String = ""
  @Field var badgeGlyphHex: String = ""
  /// The letters' size (from the type scale), for a 324 point dial; scaled with it.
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

/// The Qibla compass: a flat translucent face on the sky that turns with the phone, N E S W kept
/// upright and four short marks on one circle, the Kaaba riding the ring at the Qibla's bearing, and the phone's needle fixed
/// pointing up under a small notch. Facing the Qibla, the ring fills with the accent from the notch
/// both ways at once, the needle and the Kaaba take it too, and there is one firm tap.
struct QiblaCompassView: ExpoSwiftUI.View {
  @ObservedObject var props: QiblaCompassProps
  @StateObject private var compass = CompassHeading()
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var aligned = false
  @State private var lastLock = Date.distantPast
  @State private var lastReport = ""
  /// The heading the dial is drawn at: follows `compass.target`, but is set without a sweep when the
  /// compass picks up again far from where it stopped (coming back to the tab).
  @State private var shown: Double = 0
  @State private var wasLive = false
  private let tap = UIImpactFeedbackGenerator(style: .medium)

  init(props: QiblaCompassProps) {
    self.props = props
  }

  private struct Mark: Identifiable {
    let deg: Double
    let label: String
    var id: Double { deg }
  }

  private static let cardinals: [Mark] = [
    Mark(deg: 0, label: "N"),
    Mark(deg: 90, label: "E"),
    Mark(deg: 180, label: "S"),
    Mark(deg: 270, label: "W"),
  ]

  private var heading: Double { compass.target ?? 0 }
  private var settled: Bool { compass.live }
  private var calibrating: Bool { !settled || (compass.level >= 0 && compass.level <= 1) }

  var body: some View {
    GeometryReader { geo in
      // Laid out for a 324 point square (a 300 point dial and room for the notch), scaled to fit.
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
      follow()
      run()
    }
    .onDisappear { compass.stop() }
    .onChange(of: props.active) { _ in run() }
    .onChange(of: props.restartNonce) { _ in
      compass.stop()
      run()
    }
    .onChange(of: props.declination) { compass.declination = $0 }
    .onChange(of: compass.target) { _ in
      follow()
      update()
    }
    .onChange(of: compass.live) { _ in
      follow()
      update()
    }
    .onChange(of: compass.steady) { _ in update() }
    .onChange(of: compass.level) { _ in update() }
    .onChange(of: compass.stalled) { _ in report() }
    .onChange(of: props.qiblaBearing) { _ in update() }
    .onChange(of: props.hasLocation) { _ in update() }
  }

  // MARK: Drawing

  /// The ring's radius, as a share of the dial's: the notch sits just outside it.
  private static let ring: CGFloat = 0.78

  @ViewBuilder
  private func dial(k: CGFloat) -> some View {
    let size = 300 * k
    let ringR = size / 2 * Self.ring
    let text = Color(hexString: props.textHex)
    let accent = Color(hexString: props.accentHex)
    let track = Color(hexString: props.rimHex)
    let wash = Color(hexString: props.hairlineHex)
    let line = 2 * k
    let fade: Animation = .easeInOut(duration: reduceMotion ? 0.15 : 0.3)
    let sweep: Animation = .easeInOut(duration: reduceMotion ? 0.15 : 0.42)
    // Half the ring each way from the top. Under Reduce Motion the accent ring is whole and fades.
    let filled: CGFloat = (aligned || reduceMotion) ? 0.5 : 0

    ZStack {
      // The dial's face: a flat translucent disc in the sky's veil, so the dial reads on any sky, and one ring.
      Circle()
        .fill(wash)
        .frame(width: ringR * 2, height: ringR * 2)
      Circle()
        .stroke(track, lineWidth: line)
        .frame(width: ringR * 2, height: ringR * 2)

      // Facing the Qibla, the ring fills with the accent out from the notch, both ways at once.
      ZStack {
        Circle()
          .trim(from: 0, to: filled)
          .stroke(accent, lineWidth: line)
          .rotationEffect(.degrees(-90))
        Circle()
          .trim(from: 0, to: filled)
          .stroke(accent, lineWidth: line)
          .rotationEffect(.degrees(-90))
          .scaleEffect(x: -1, y: 1)
      }
      .frame(width: ringR * 2, height: ringR * 2)
      .opacity(reduceMotion ? (aligned ? 1 : 0) : 1)
      .animation(sweep, value: aligned)

      rose(k: k, ringR: ringR)
        .rotationEffect(.degrees(-shown))
        .animation(reduceMotion ? .linear(duration: 0.08) : .interpolatingSpring(stiffness: 240, damping: 32), value: shown)

      // Where the phone points: a small notch outside the ring, and the needle, always up.
      Notch()
        .fill(text)
        .frame(width: 12 * k, height: 9 * k)
        .offset(y: -(ringR + 22 * k))
      // The needle's round base sits on the centre of the dial.
      Needle()
        .fill(aligned ? accent : text)
        .frame(width: 18 * k, height: 78 * k)
        .offset(y: -30 * k)
    }
    .frame(width: size, height: size)
    .animation(fade, value: aligned)
    .animation(fade, value: calibrating)
  }

  /// The radius every mark is centred on, inside the ring: the four short marks and N E S W share it,
  /// so the letters stand where the cardinal marks would, one even circle with nothing beside anything.
  private static let markInset: CGFloat = 16

  /// The turning part, drawn north-up: N E S W kept upright and four short marks between them, all
  /// centred on one circle inside the ring, and the Kaaba on a solid badge riding the ring at the Qibla.
  @ViewBuilder
  private func rose(k: CGFloat, ringR: CGFloat) -> some View {
    let size = 300 * k
    let text = Color(hexString: props.textHex)
    let secondary = Color(hexString: props.secondaryHex)
    let accent = Color(hexString: props.accentHex)
    let markR = ringR - Self.markInset * k
    // The badge is solid in the ink (the accent when facing) with the Kaaba cut in the sky's colour,
    // so it reads on the dial's face and on the sky alike. With no sky colour, the Kaaba alone.
    let solid = Self.alpha(props.faceHex) > 0
    let fixedBadge = Self.alpha(props.badgeHex) > 0
    let badge = fixedBadge ? Color(hexString: props.badgeHex) : solid ? (aligned ? accent : text) : Color.clear
    let glyph = fixedBadge ? Color(hexString: props.badgeGlyphHex) : solid ? Color(hexString: props.faceHex) : (aligned ? accent : text)

    ZStack {
      Canvas { ctx, canvas in
        let c = CGPoint(x: canvas.width / 2, y: canvas.height / 2)
        func at(_ deg: Double, _ rad: CGFloat) -> CGPoint {
          let a = CGFloat(deg - 90) * .pi / 180
          return CGPoint(x: c.x + cos(a) * rad, y: c.y + sin(a) * rad)
        }
        for i in 0..<4 {
          let deg = Double(i * 90 + 45)
          var p = Path()
          p.move(to: at(deg, markR - 3 * k))
          p.addLine(to: at(deg, markR + 3 * k))
          ctx.stroke(p, with: .color(secondary), style: StrokeStyle(lineWidth: 1.5 * k, lineCap: .round))
        }
      }
      .frame(width: size, height: size)

      // Each letter is centred in a fixed square at the rose's centre, pushed out along its own
      // bearing, then turned back upright: its centre always sits on the mark circle at its bearing.
      ForEach(Self.cardinals) { (m: Mark) in
        Text(m.label)
          .font(.system(size: props.subheadSize * k, weight: m.label == "N" ? .bold : .semibold))
          .foregroundStyle(m.label == "N" ? text : secondary)
          .fixedSize()
          .frame(width: 24 * k, height: 24 * k, alignment: .center)
          .rotationEffect(.degrees(shown - m.deg)) // stays upright as the dial turns
          .offset(y: -markR)
          .rotationEffect(.degrees(m.deg))
          .opacity(hidesUnderKaaba(m.deg) ? 0 : 1)
      }

      if props.hasLocation {
        ZStack {
          Circle().fill(badge)
          kaaba
            .frame(width: 15 * k, height: 15 * k)
            .foregroundStyle(glyph)
        }
        .frame(width: 30 * k, height: 30 * k)
        .rotationEffect(.degrees(shown - props.qiblaBearing))
        .offset(y: -ringR)
        .rotationEffect(.degrees(props.qiblaBearing))
      }
    }
    .frame(width: size, height: size)
  }

  /// A letter the Kaaba's badge sits on is left out, so the two never draw over each other.
  private func hidesUnderKaaba(_ deg: Double) -> Bool {
    props.hasLocation && abs(CompassHeading.turn(from: deg, to: props.qiblaBearing)) < 14
  }

  /// The opacity of "#RRGGBB" (1) or "#RRGGBBAA"; 0 if it doesn't parse.
  private static func alpha(_ hex: String) -> Double {
    let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    if s.count == 6, UInt64(s, radix: 16) != nil { return 1 }
    guard s.count == 8, let v = UInt64(s, radix: 16) else { return 0 }
    return Double(v & 0xFF) / 255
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

  /// Moves the dial to the compass's heading. When the compass comes back live (the tab opened again)
  /// far from where it stopped, the dial is set there at once rather than springing the long way round.
  private func follow() {
    let next = compass.target ?? shown
    if compass.live && !wasLive && abs(next - shown) > 30 {
      var t = Transaction()
      t.disablesAnimations = true
      withTransaction(t) { shown = next }
    } else if next != shown {
      shown = next
    }
    wasLive = compass.live
  }

  /// Facing the Qibla: only at the compass's best accuracy. It locks within the tolerance and lets go
  /// only past twice it, so it never chatters at the edge. One firm tap on arriving, at most every
  /// second and a half.
  private func update() {
    let ok = props.active && compass.available && compass.steady && compass.level == 3 && props.hasLocation
    let off = abs(CompassHeading.turn(from: heading, to: props.qiblaBearing))
    let now = ok && off < (aligned ? props.tolerance * 2 : props.tolerance)
    if now != aligned {
      aligned = now
      if now && Date().timeIntervalSince(lastLock) > 1.5 {
        lastLock = Date()
        tap.impactOccurred()
        UIAccessibility.post(notification: .announcement, argument: "Facing the Qibla")
      }
    }
    if !now && ok && off < props.tolerance + 15 { tap.prepare() }
    report()
  }

  /// Tells JavaScript what the words around the dial need, only when something it shows has changed.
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
      return "The Qibla is to the \(Self.cardinalWord(props.qiblaBearing).lowercased())."
    }
    if calibrating { return "Compass is calibrating." }
    if aligned { return "Facing the Qibla." }
    guard props.hasLocation else { return "Heading \(Self.cardinalWord(heading).lowercased())." }
    let turn = CompassHeading.turn(from: heading, to: props.qiblaBearing)
    let side = turn > 0 ? "right" : "left"
    let size = abs(turn)
    if size <= 20 { return "Turn a little \(side) to face the Qibla." }
    if size <= 70 { return "Turn \(side) to face the Qibla." }
    if size <= 135 { return "Turn \(side), a long way, to face the Qibla." }
    return "Turn around, to the \(side), to face the Qibla."
  }

  private static let words = ["North", "North-east", "East", "South-east", "South", "South-west", "West", "North-west"]

  static func cardinalWord(_ deg: Double) -> String {
    words[Int((CompassHeading.wrap(deg) / 45).rounded()) % 8]
  }
}

/// The lubber notch: a small point down at the top of the dial, where the phone points.
private struct Notch: Shape {
  func path(in rect: CGRect) -> Path {
    var p = Path()
    p.move(to: CGPoint(x: rect.minX, y: rect.minY))
    p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
    p.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
    p.closeSubpath()
    return p
  }
}

/// The phone's needle: a soft teardrop, round at the base and tapering to a point at the top.
private struct Needle: Shape {
  func path(in rect: CGRect) -> Path {
    let rad = rect.width / 2
    let cy = rect.maxY - rad
    let shoulder = rect.minY + (cy - rect.minY) * 0.55
    // Control length for a quarter circle drawn as a cubic.
    let kappa: CGFloat = 0.5523
    var p = Path()
    p.move(to: CGPoint(x: rect.midX, y: rect.minY))
    p.addQuadCurve(to: CGPoint(x: rect.maxX, y: cy), control: CGPoint(x: rect.maxX, y: shoulder))
    p.addCurve(
      to: CGPoint(x: rect.midX, y: rect.maxY),
      control1: CGPoint(x: rect.maxX, y: cy + rad * kappa),
      control2: CGPoint(x: rect.midX + rad * kappa, y: rect.maxY)
    )
    p.addCurve(
      to: CGPoint(x: rect.minX, y: cy),
      control1: CGPoint(x: rect.midX - rad * kappa, y: rect.maxY),
      control2: CGPoint(x: rect.minX, y: cy + rad * kappa)
    )
    p.addQuadCurve(to: CGPoint(x: rect.midX, y: rect.minY), control: CGPoint(x: rect.minX, y: shoulder))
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
