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

/// The Qibla compass: a rose that turns with the phone, the Kaaba on its rim at the Qibla's bearing,
/// a fixed pointer at the top and the heading in the middle. When the phone faces the Qibla, the
/// pointer, ring, cross and Kaaba take the accent together, with one firm tap.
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

  @ViewBuilder
  private func dial(k: CGFloat) -> some View {
    let size = 300 * k
    let r = size / 2
    let text = Color(hexString: props.textHex)
    let accent = Color(hexString: props.accentHex)
    let fade: Animation = .easeInOut(duration: reduceMotion ? 0.15 : 0.3)

    ZStack {
      // The fixed cross, hairline until facing the Qibla, then the soft accent.
      ZStack {
        Rectangle().frame(width: 1, height: size - 8 * k)
        Rectangle().frame(width: size - 8 * k, height: 1)
      }
      .foregroundStyle(aligned ? Color(hexString: props.accentSoftHex) : Color(hexString: props.hairlineHex))

      rose(k: k, r: r)
        .rotationEffect(.degrees(-heading))
        .animation(reduceMotion ? .linear(duration: 0.08) : .interpolatingSpring(stiffness: 240, damping: 32), value: heading)

      // The rim: a hairline, and the accent ring over it when facing the Qibla.
      Circle().strokeBorder(Color(hexString: props.rimHex), lineWidth: 1)
      Circle().strokeBorder(accent, lineWidth: 2).opacity(aligned ? 1 : 0)

      // The reading fades in with the first heading, and out when it's lost.
      ZStack { readout(k: k) }
        .animation(fade, value: calibrating)
    }
    .frame(width: size, height: size)
    .overlay(alignment: .top) {
      // The fixed pointer above the dial: north-red, the accent when facing the Qibla.
      Pointer()
        .fill(aligned ? accent : Color(hexString: props.northHex))
        .frame(width: 18 * k, height: 16 * k)
        .offset(y: -12 * k)
    }
    .animation(fade, value: aligned)
    .foregroundStyle(text)
  }

  /// Ticks, marks and the Kaaba, drawn north-up; the whole rose turns with the phone.
  @ViewBuilder
  private func rose(k: CGFloat, r: CGFloat) -> some View {
    let mark = Color(hexString: props.markHex)
    let secondary = Color(hexString: props.secondaryHex)
    let rimHairline = Color(hexString: props.rimHex)
    let text = Color(hexString: props.textHex)

    ZStack {
      Canvas { ctx, size in
        let c = CGPoint(x: size.width / 2, y: size.height / 2)
        for i in 0..<72 {
          let deg = Double(i * 5)
          let cardinal = i % 18 == 0
          let major = i % 6 == 0
          let len = (cardinal ? 14 : major ? 10 : 5) * k
          let width = (cardinal ? 2 : 1) * k
          let a = CGFloat(deg - 90) * .pi / 180
          let outer = r - 4 * k
          var p = Path()
          p.move(to: CGPoint(x: c.x + cos(a) * outer, y: c.y + sin(a) * outer))
          p.addLine(to: CGPoint(x: c.x + cos(a) * (outer - len), y: c.y + sin(a) * (outer - len)))
          ctx.stroke(p, with: .color(cardinal ? text : major ? secondary : rimHairline), lineWidth: width)
        }
      }

      ForEach(Self.marks) { (m: Mark) in
        // A mark the Kaaba sits on is left out, so the two never draw over each other.
        if !(props.hasLocation && abs(CompassHeading.turn(from: m.deg, to: props.qiblaBearing)) < 14) {
          Text(m.label)
            .font(.system(size: (m.cardinal ? props.headlineSize : props.captionSize) * k, weight: m.cardinal ? .semibold : .medium))
            .monospacedDigit()
            .foregroundStyle(m.label == "N" ? Color(hexString: props.northHex) : m.cardinal ? text : mark)
            .fixedSize()
            .rotationEffect(.degrees(heading - m.deg)) // stays upright as the rose turns
            .offset(y: -(r - 32 * k))
            .rotationEffect(.degrees(m.deg))
        }
      }

      if props.hasLocation {
        kaaba
          .frame(width: 22 * k, height: 22 * k)
          .foregroundStyle(aligned ? Color(hexString: props.accentHex) : text)
          .rotationEffect(.degrees(heading - props.qiblaBearing))
          .offset(y: -(r - 30 * k))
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

  @ViewBuilder
  private func readout(k: CGFloat) -> some View {
    let hero = Font.system(size: props.heroSize * k, weight: .semibold).monospacedDigit()
    let sub = Font.system(size: props.subheadSize * k, weight: .medium)
    if !compass.available {
      // No compass: the dial stays north-up, so the Kaaba already sits at its bearing. Say it.
      VStack(spacing: 0) {
        Text("\(Int(CompassHeading.wrap(props.qiblaBearing).rounded()) % 360)°").font(hero).tracking(props.heroTracking * k)
        Text(Self.cardinalWord(props.qiblaBearing)).font(sub).foregroundStyle(Color(hexString: props.secondaryHex))
      }
    } else if !calibrating {
      let deg = Int(CompassHeading.wrap(heading).rounded()) % 360
      VStack(spacing: 0) {
        Text("\(deg)°")
          .font(hero)
          .tracking(props.heroTracking * k)
          .foregroundStyle(aligned ? Color(hexString: props.accentHex) : Color(hexString: props.textHex))
          .lineLimit(1)
          .minimumScaleFactor(0.5)
          .frame(width: 190 * k)
        // Said in words as well as colour, so it doesn't rest on colour alone.
        Text(aligned ? "Facing the Qibla" : Self.cardinalWord(heading))
          .font(sub)
          .foregroundStyle(Color(hexString: props.secondaryHex))
      }
      .transition(.opacity)
    }
  }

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

/// The fixed pointer: a triangle pointing down at the rim.
private struct Pointer: Shape {
  func path(in rect: CGRect) -> Path {
    var p = Path()
    p.move(to: CGPoint(x: rect.minX, y: rect.minY))
    p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
    p.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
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
