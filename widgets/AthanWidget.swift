import WidgetKit
import SwiftUI

// MARK: - Shared data (written by the app to the App Group)

private let APP_GROUP = "group.com.bbabiker.AthanNow"
private let DATA_KEY = "athannow_widget"

struct PrayerTime: Codable {
  let name: String
  let time: Double // epoch seconds
}

struct WidgetData: Codable {
  let city: String
  let times: [PrayerTime]
  let use24Hour: Bool?
  /// Where the times are for (rounded): the real sun and moon, as Home draws them. Missing from an
  /// older app, then the sky goes by the prayer.
  let lat: Double?
  let lon: Double?
  /// The weather outside as Home has it (clouds, rain, snow, fog), when it was read. Missing from an
  /// older app, then the sky has the scene's own few clouds, as Home's does without the weather.
  let weather: SkyWeather?
  /// The place's IANA time zone ("Europe/London"), so clock times read as the app shows them. Missing
  /// from an older app, then the device's zone.
  let tz: String?
}

/// The weather to draw at `now`: only while it's fresh (a few hours from when it was read), so a week
/// of baked entries never shows this morning's rain tonight.
func widgetWeather(_ data: WidgetData, now: Date) -> SkyWeather? {
  guard let w = data.weather, let at = w.at, abs(now.timeIntervalSince1970 - at) < 3 * 3600 else { return nil }
  return w
}

func loadWidgetData() -> WidgetData? {
  guard
    let defaults = UserDefaults(suiteName: APP_GROUP),
    let raw = defaults.string(forKey: DATA_KEY),
    let data = raw.data(using: .utf8)
  else { return nil }
  return try? JSONDecoder().decode(WidgetData.self, from: data)
}

func nextPrayer(_ data: WidgetData, now: Date) -> (name: String, date: Date)? {
  let t = now.timeIntervalSince1970
  if let p = data.times.first(where: { $0.time > t }) {
    return (p.name, Date(timeIntervalSince1970: p.time))
  }
  // Every stored time is in the past, the data is stale (app not opened in days).
  // Return nil rather than the first (oldest) entry: a passed time would make the
  // `.timer` countdown count *up*, e.g. "Fajr in 56:00:00". The view shows an
  // "Open AthanNow" prompt instead so it never displays a bogus countdown.
  return nil
}

// MARK: - Sky stage

// The prayer stage we're currently *in*, used to pick the backdrop so the widget
// matches the Athan screen's sky. Based on the most recently passed prayer; before
// the day's first prayer (or after the last) we're in the night (isha) stage.
func currentStage(_ data: WidgetData, now: Date) -> String {
  let t = now.timeIntervalSince1970
  let known: Set<String> = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"]
  var stage = "isha"
  for p in data.times where p.time <= t {
    let s = p.name.lowercased()
    if known.contains(s) { stage = s }
  }
  return stage
}

// The six prayers for the day that `now` falls in. The app bakes a week of times
// (6 per day, ascending, each day starting at Fajr) so the widget keeps working
// while the app is unopened. Without this the list views froze on the day the data
// was written, so a few days later the hero countdown advanced correctly while the
// list kept showing the original day's (now all-past) times.
func dayPrayers(_ data: WidgetData, now: Date) -> ArraySlice<PrayerTime> {
  let t = now.timeIntervalSince1970
  // As Home does, the list turns at midnight: the block whose Fajr (its first entry) falls on today's
  // calendar day, so between midnight and Fajr it's today's list with nothing begun (nothing boxed).
  let cal = Calendar.current
  for i in stride(from: 0, to: data.times.count, by: 6)
  where cal.isDate(Date(timeIntervalSince1970: data.times[i].time), inSameDayAs: now) {
    return data.times[i..<min(i + 6, data.times.count)]
  }
  // No block for today (the data is old or starts tomorrow): the latest block whose Fajr has begun,
  // else the first.
  var start = 0
  for i in stride(from: 0, to: data.times.count, by: 6) where data.times[i].time <= t {
    start = i
  }
  return data.times[start..<min(start + 6, data.times.count)]
}

// Whether `p` is the upcoming prayer. Compared by time, not name: prayer names
// repeat across the week of baked entries, so name-matching would light up an
// already-passed prayer (e.g. today's Fajr once next is tomorrow's Fajr).
func isUpcoming(_ p: PrayerTime, _ next: (name: String, date: Date)?) -> Bool {
  guard let next = next else { return false }
  return abs(p.time - next.date.timeIntervalSince1970) < 1
}

// The prayer whose time we're in, as Home boxes it: the latest of today's that has begun (none before
// the day's Fajr).
func isCurrent(_ p: PrayerTime, _ data: WidgetData, now: Date) -> Bool {
  let t = now.timeIntervalSince1970
  guard let cur = dayPrayers(data, now: now).last(where: { $0.time <= t }) else { return false }
  return abs(p.time - cur.time) < 1
}

// The window the progress rule tracks: from the most recent prayer to the next one.
func prayerWindow(_ data: WidgetData, now: Date) -> ClosedRange<Date>? {
  let t = now.timeIntervalSince1970
  guard
    let next = data.times.first(where: { $0.time > t }),
    let prev = data.times.last(where: { $0.time <= t })
  else { return nil }
  return Date(timeIntervalSince1970: prev.time)...Date(timeIntervalSince1970: next.time)
}

// A prayer's name as shown: Dhuhr is Dhuhr on a Friday too.
func displayName(_ name: String, _ date: Date) -> String {
  name
}

func displayName(_ p: PrayerTime) -> String {
  displayName(p.name, Date(timeIntervalSince1970: p.time))
}

// How far the sky has turned into the next prayer's, in the minutes before it.
func skyFade(_ data: WidgetData, now: Date) -> SkyFade? {
  let t = now.timeIntervalSince1970
  guard let next = data.times.first(where: { $0.time > t }) else { return nil }
  let to = next.name.lowercased()
  let span = (SKY_FADE_MINUTES[to] ?? 5) * 60
  let left = next.time - t
  guard left < span else { return nil }
  return SkyFade(to: to, k: 1 - left / span)
}

private let ARABIC_NAMES: [String: String] = [
  "fajr": "الفجر", "sunrise": "الشروق", "dhuhr": "الظهر",
  "asr": "العصر", "maghrib": "المغرب", "isha": "العشاء",
]

// Which illustrated sky to show: the prayer period we're in, or "night" between midnight and Fajr.
func scenePeriod(_ data: WidgetData, now: Date) -> String {
  let stage = currentStage(data, now: now)
  guard stage == "isha" else { return stage }
  let day = dayPrayers(data, now: now)
  if let first = day.first, now.timeIntervalSince1970 < first.time { return "night" }
  if let isha = day.last(where: { $0.name.lowercased() == "isha" }), isha.time <= now.timeIntervalSince1970,
     !Calendar.current.isDate(Date(timeIntervalSince1970: isha.time), inSameDayAs: now) {
    return "night"
  }
  return "isha"
}

// Home's sky for this moment: from where the sun really is, with the real sun and moon, when the app
// has sent where it is; else by the prayer.
func widgetSky(_ data: WidgetData, now: Date) -> (period: String, fade: SkyFade?, lights: (sun: SkyLight, moon: SkyLight)?) {
  guard let lat = data.lat, let lon = data.lon else { return (scenePeriod(data, now: now), skyFade(data, now: now), nil) }
  let stage = currentStage(data, now: now)
  let toAsr = skyFade(data, now: now).flatMap { $0.to == "asr" ? $0 : nil }
  let afternoon = ["asr", "maghrib", "isha"].contains(stage) && scenePeriod(data, now: now) != "night"
  let beforeMidnight = Calendar.current.component(.hour, from: now) >= 12
  let sky = skyStage(now, lat: lat, lon: lon, afterAsr: afternoon, toAsr: toAsr, beforeMidnight: beforeMidnight)
  return (sky.period, sky.fade, skyLights(now, lat: lat, lon: lon))
}

/// Which way text on this sky is set (light or dark): the sky that's most of the way in.
func skyTone(_ period: String, _ fade: SkyFade?) -> String {
  let p = (fade?.k ?? 0) >= 0.5 ? fade!.to : period
  return SKY_SCENES[p]?.tone ?? "light"
}

private struct SkyInkKey: EnvironmentKey {
  static let defaultValue: SkyInk = SKY_INKS["light"]!
}

extension EnvironmentValues {
  /// The text colours for the sky behind the widget, as Home sets its text on its sky.
  var skyInk: SkyInk {
    get { self[SkyInkKey.self] }
    set { self[SkyInkKey.self] = newValue }
  }
}

/// Sets the widget's text in its sky's tone (the strong tones under Increase Contrast).
private struct SkyInkScope: ViewModifier {
  let tone: String
  @Environment(\.colorSchemeContrast) private var contrast
  func body(content: Content) -> some View {
    let inks = contrast == .increased ? SKY_INKS_STRONG : SKY_INKS
    return content.environment(\.skyInk, inks[tone] ?? SKY_INKS["light"]!)
  }
}

/// The same, and light text where the system takes the sky away (StandBy, a tinted Home Screen).
@available(iOS 17.0, *)
private struct SkyInkScopeRemovable: ViewModifier {
  let tone: String
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.showsWidgetContainerBackground) private var showsBackground
  func body(content: Content) -> some View {
    let inks = contrast == .increased ? SKY_INKS_STRONG : SKY_INKS
    return content.environment(\.skyInk, inks[showsBackground ? tone : "light"] ?? SKY_INKS["light"]!)
  }
}

/// Where the sun or moon may sit in each widget, as shares of its width and height: the open sky
/// clear of the text.
enum SkyZone {
  /// Small: the top right, beside the city.
  static let small = CGRect(x: 0.5, y: 0.05, width: 0.45, height: 0.38)
  /// Medium: the left column, between the city and the next prayer.
  static let medium = CGRect(x: 0.04, y: 0.2, width: 0.4, height: 0.32)
  /// Large: to the right of the next prayer, under the Hijri date.
  static let large = CGRect(x: 0.52, y: 0.11, width: 0.42, height: 0.24)
}

/// Where clouds gather in each widget, and rain and snow fall, as shares of its width and height: the
/// open sky clear of the text. Home's clouds keep to the upper 62% of this, never down on the words.
enum SkyClouds {
  /// Small: across the widget, between the city and the next prayer's name.
  static let small = CGRect(x: 0, y: 0.19, width: 1, height: 0.44)
  /// Medium: the left column, between the city and the next prayer (the list fills the right).
  static let medium = CGRect(x: 0, y: 0.21, width: 0.47, height: 0.5)
  /// Large: across the widget, between the header and the next prayer.
  static let large = CGRect(x: 0, y: 0.1, width: 1, height: 0.27)
  /// The open app prompt: the sky above its line at the bottom.
  static let prompt = CGRect(x: 0, y: 0.06, width: 1, height: 0.7)
}

/// Where stars may show in each widget, as shares of its width and height: only the open sky between
/// the words, so a star never lands on a name or a digit.
enum SkyOpen {
  /// Small: between the city and the next prayer's name, and the top right corner past the city.
  static let small = [CGRect(x: 0.04, y: 0.22, width: 0.92, height: 0.24), CGRect(x: 0.62, y: 0.04, width: 0.34, height: 0.18)]
  /// Medium: the left column between the city and the next prayer (the list fills the right).
  static let medium = [CGRect(x: 0.04, y: 0.22, width: 0.42, height: 0.32)]
  /// Large: between the header and the next prayer, and to the right of the next prayer above the list.
  static let large = [CGRect(x: 0.04, y: 0.12, width: 0.92, height: 0.13), CGRect(x: 0.5, y: 0.12, width: 0.46, height: 0.31)]
  /// Time Left: the four corners outside the ring.
  static let ring = [
    CGRect(x: 0.02, y: 0.02, width: 0.16, height: 0.16), CGRect(x: 0.82, y: 0.02, width: 0.16, height: 0.16),
    CGRect(x: 0.02, y: 0.82, width: 0.16, height: 0.16), CGRect(x: 0.82, y: 0.82, width: 0.16, height: 0.16),
  ]
  /// The open app prompt: the sky above its line at the bottom.
  static let prompt = [CGRect(x: 0.04, y: 0.04, width: 0.92, height: 0.5)]
}

extension View {
  /// Home's sky for this moment behind the whole widget, its sun or moon kept to `zone`, its stars to
  /// `open`, and the text set in the sky's tone.
  /// Its clouds (and any rain or snow) keep to `clouds`; nil for none.
  func skyBackground(_ data: WidgetData, now: Date, zone: CGRect?, open: [CGRect], clouds: CGRect? = nil) -> some View {
    let sky = widgetSky(data, now: now)
    return skyLayer(sky.period, zone: zone, open: open, clouds: clouds, weather: widgetWeather(data, now: now), fade: sky.fade, date: now, lights: sky.lights)
  }

  /// A given sky (no prayer times to place it by).
  func sceneBackground(period: String, zone: CGRect? = nil, open: [CGRect] = [], clouds: CGRect? = nil, date: Date = Date()) -> some View {
    skyLayer(period, zone: zone, open: open, clouds: clouds, weather: nil, fade: nil, date: date, lights: nil)
  }

  @ViewBuilder
  private func skyLayer(_ period: String, zone: CGRect?, open: [CGRect], clouds: CGRect?, weather: SkyWeather?, fade: SkyFade?, date: Date, lights: (sun: SkyLight, moon: SkyLight)?) -> some View {
    if #available(iOS 17.0, *) {
      // iOS 17+ insets content by the system margin; the background stays full-bleed.
      self.modifier(SkyInkScopeRemovable(tone: skyTone(period, fade))).containerBackground(for: .widget) {
        SkyFullView(period: period, fade: fade, date: date, lights: lights, zone: zone, open: open, cloudBand: clouds, weather: weather)
      }
    } else {
      self.modifier(SkyInkScope(tone: skyTone(period, fade))).padding(DTSpacing.lg).background(
        SkyFullView(period: period, fade: fade, date: date, lights: lights, zone: zone, open: open, cloudBand: clouds, weather: weather)
      )
    }
  }
}

// MARK: - Timeline

struct AthanEntry: TimelineEntry {
  let date: Date
  let data: WidgetData?
}

/// How far ahead the countdown gets an entry each minute; the timeline reloads after it.
let COUNTDOWN_HORIZON: TimeInterval = 3 * 3600

/// The moments the countdown turns over between `now` and `horizon`: each whole minute before each
/// coming prayer (its time less 1, 2, 3 minutes...), so "in 32m" changes exactly when Home's does
/// rather than up to a minute late.
func countdownDates(_ data: WidgetData, from now: Date, until horizon: Date) -> [Date] {
  let end = horizon.timeIntervalSince1970
  var start = now.timeIntervalSince1970
  var out: [Date] = []
  for p in data.times where p.time > start {
    if start >= end { break }
    var at = p.time - 60
    var marks: [Date] = []
    while at > start {
      if at <= end { marks.append(Date(timeIntervalSince1970: at)) }
      at -= 60
    }
    out.append(contentsOf: marks.reversed())
    start = p.time
  }
  return out
}

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> AthanEntry {
    AthanEntry(date: Date(), data: loadWidgetData())
  }
  func getSnapshot(in context: Context, completion: @escaping (AthanEntry) -> Void) {
    completion(AthanEntry(date: Date(), data: loadWidgetData()))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<AthanEntry>) -> Void) {
    let now = Date()
    let data = loadWidgetData()
    // One entry now, plus one at each upcoming prayer boundary. Each view renders
    // relative to its own entry.date, so the displayed prayer (and the sky stage)
    // advances exactly when each athan passes, without depending on iOS issuing a
    // just-in-time refresh. This is what stops the countdown from flipping to a
    // count-up ("Dhuhr in 1:27" rising) after a prayer's time has passed.
    var entries: [AthanEntry] = [AthanEntry(date: now, data: data)]
    if let data = data {
      let t = now.timeIntervalSince1970
      for (i, p) in data.times.filter({ $0.time > t }).enumerated() {
        // Widgets can't animate, so the next two days get a few skies on the way to each prayer.
        if i < 12 {
          let span = (SKY_FADE_MINUTES[p.name.lowercased()] ?? 5) * 60
          for k in [0.3, 0.55, 0.8] {
            let at = p.time - span * (1 - k)
            if at > t { entries.append(AthanEntry(date: Date(timeIntervalSince1970: at), data: data)) }
          }
        }
        entries.append(AthanEntry(date: Date(timeIntervalSince1970: p.time), data: data))
      }
    }
    // Reload once we run past the last baked entry (a week out), or in 15 min if we
    // had no data yet, so we pick up freshly written times.
    // With the real sun and moon, again in 12 hours, when their entries run out.
    // With times, again once the minute-by-minute countdown runs out (the app also reloads on each write).
    let policy: TimelineReloadPolicy =
      entries.count <= 1 ? .after(now.addingTimeInterval(900)) : .after(now.addingTimeInterval(COUNTDOWN_HORIZON))
    // The real sun and moon move: an entry every 20 minutes for the next 12 hours, so the sky keeps up.
    if data?.lat != nil {
      for m in stride(from: 20.0, through: 720, by: 20) {
        entries.append(AthanEntry(date: now.addingTimeInterval(m * 60), data: data))
      }
    }
    // An entry at each minute the countdown turns over for the next three hours ("6h 13m" keeps time as
    // Home's does); further out the sky's entries keep it close until the reload.
    if let data = data {
      for d in countdownDates(data, from: now, until: now.addingTimeInterval(COUNTDOWN_HORIZON)) {
        entries.append(AthanEntry(date: d, data: data))
      }
    }
    // And each midnight for the coming week, so the Hijri date turns with the day.
    let cal = Calendar.current
    var day = cal.startOfDay(for: now)
    for _ in 0..<7 {
      guard let next = cal.date(byAdding: .day, value: 1, to: day) else { break }
      day = next
      entries.append(AthanEntry(date: day, data: data))
    }
    entries.sort { $0.date < $1.date }
    completion(Timeline(entries: entries, policy: policy))
  }
}

/// For the Time Left ring: an entry at each minute the countdown turns over for the next three hours
/// (the ring can't animate, so it steps), and one at each prayer within them, so the countdown never
/// runs past a prayer.
struct RingProvider: TimelineProvider {
  func placeholder(in context: Context) -> AthanEntry {
    AthanEntry(date: Date(), data: loadWidgetData())
  }
  func getSnapshot(in context: Context, completion: @escaping (AthanEntry) -> Void) {
    completion(AthanEntry(date: Date(), data: loadWidgetData()))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<AthanEntry>) -> Void) {
    let now = Date()
    guard let data = loadWidgetData() else {
      completion(Timeline(entries: [AthanEntry(date: now, data: nil)], policy: .after(now.addingTimeInterval(900))))
      return
    }
    let horizon = now.addingTimeInterval(COUNTDOWN_HORIZON)
    // At each minute the countdown inside turns over, so it reads as Home's does ("6h 12m") and keeps
    // time; the ring steps with it.
    var entries = [AthanEntry(date: now, data: data)]
    entries += countdownDates(data, from: now, until: horizon).map { AthanEntry(date: $0, data: data) }
    for p in data.times where p.time > now.timeIntervalSince1970 && p.time <= horizon.timeIntervalSince1970 {
      entries.append(AthanEntry(date: Date(timeIntervalSince1970: p.time), data: data))
    }
    entries.sort { $0.date < $1.date }
    completion(Timeline(entries: entries, policy: .atEnd))
  }
}

// MARK: - Views
//
// Home screen: Home's sky behind, the next prayer and its countdown first, the day's six prayers listed
// as Home lists them (a name, the Arabic beside it where there's room, the time at the end; no glyphs),
// the one whose time we're in lit, as Home boxes it. Lock screen: the same words, no glyphs: a name and a
// time, the prayer whose time we're in set bolder and brighter; the day across two widgets in one even row.
// WidgetKit constraints: no animation; countdowns step with the timeline's entries.

/// Today's Hijri date, Umm al-Qura as in the app and written as Home writes it: "Rajab 17, 1448 AH".
/// Given the day's Maghrib, it turns then, as the Islamic day does (and as Home's does).
func hijriString(_ date: Date, maghrib: Date? = nil) -> String {
  let f = DateFormatter()
  f.calendar = Calendar(identifier: .islamicUmmAlQura)
  f.locale = Locale(identifier: "en")
  f.dateFormat = "MMMM d, y G"
  let day = maghrib.map { date >= $0 ? date.addingTimeInterval(86_400) : date } ?? date
  return f.string(from: day)
}

/// Today's Maghrib, for the Hijri date's turn.
func maghribToday(_ data: WidgetData, now: Date) -> Date? {
  dayPrayers(data, now: now).first(where: { $0.name.lowercased() == "maghrib" }).map { Date(timeIntervalSince1970: $0.time) }
}

/// How long until a time, as Home counts it: "7h 32m", "32m" (rounded up, so never 0 before the athan).
func countdownText(_ now: Date, _ at: Date) -> String {
  // Less half a second, so an entry set exactly on a minute's turn (countdownDates) never rounds up by one.
  let mins = Int(((at.timeIntervalSince(now) - 0.5) / 60).rounded(.up))
  let h = mins / 60, m = mins % 60
  return h > 0 ? (m > 0 ? "\(h)h \(m)m" : "\(h)h") : "\(max(1, m))m"
}

/// "6h 13m", and in the last ten minutes a live timer, as Home ticks in seconds then.
func countdown(_ now: Date, _ at: Date) -> Text {
  at.timeIntervalSince(now) <= 600 ? Text(at, style: .timer) : Text(countdownText(now, at))
}

/// The night's middle and the start of its last third: the night runs from Maghrib to the next Fajr.
func nightMarks(_ data: WidgetData, now: Date) -> (midnight: Date, lastThird: Date)? {
  let t = now.timeIntervalSince1970
  let isFajr = { (p: PrayerTime) -> Bool in p.name.lowercased() == "fajr" }
  let isMaghrib = { (p: PrayerTime) -> Bool in p.name.lowercased() == "maghrib" }
  // The night in progress (after midnight it began at yesterday's Maghrib, before today's Fajr),
  // else tonight's.
  let lastMaghrib = data.times.last(where: { isMaghrib($0) && $0.time <= t })
  var inProgress = false
  if let m = lastMaghrib, let f = data.times.first(where: { isFajr($0) && $0.time > m.time }) {
    inProgress = f.time > t
  }
  let tonight = dayPrayers(data, now: now).first(where: isMaghrib)
  guard
    let maghrib = inProgress ? lastMaghrib : tonight,
    let fajr = data.times.first(where: { $0.name.lowercased() == "fajr" && $0.time > maghrib.time })
  else { return nil }
  let night = fajr.time - maghrib.time
  return (Date(timeIntervalSince1970: maghrib.time + night / 2), Date(timeIntervalSince1970: maghrib.time + night * 2 / 3))
}

struct AthanWidgetView: View {
  @Environment(\.widgetFamily) var family
  var entry: AthanEntry

  var body: some View {
    // Require a real upcoming prayer, not just non-empty data: if every stored time
    // has passed (stale data), fall through to the "Open MyDeen" prompt rather than
    // rendering a count-up from an old time.
    if let data = entry.data, nextPrayer(data, now: entry.date) != nil {
      switch family {
      case .systemLarge: LargeView(data: data, now: entry.date)
      case .systemMedium: MediumView(data: data, now: entry.date)
      case .accessoryInline: InlineView(data: data, now: entry.date)
      case .accessoryCircular: CircularView(data: data, now: entry.date)
      case .accessoryRectangular: RectangularView(data: data, now: entry.date)
      default: SmallView(data: data, now: entry.date)
      }
    } else {
      switch family {
      case .accessoryInline, .accessoryCircular, .accessoryRectangular: AccessoryOpenAppView()
      default: OpenAppView()
      }
    }
  }
}

/// No times yet on the Lock Screen: the short prompt, in words only.
struct AccessoryOpenAppView: View {
  var body: some View {
    Text("Open MyDeen")
      .font(DTFont.text(DTFont.Size.caption, weight: .medium))
      .minimumScaleFactor(0.8)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .accessoryContainer()
  }
}

/// No times yet, or only stale ones.
struct OpenAppView: View {
  @Environment(\.skyInk) private var ink
  var body: some View {
    Text("Open MyDeen to load prayer times.")
      .font(DTFont.text(DTFont.Size.caption))
      .minimumScaleFactor(0.8)
      .foregroundColor(ink.secondary)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
      .sceneBackground(period: "night", zone: SkyZone.small, open: SkyOpen.prompt, clouds: SkyClouds.prompt)
  }
}

/// One formatter per format and time zone, made once: a widget lays out dozens of times per timeline.
private final class ClockFormatters: @unchecked Sendable {
  static let shared = ClockFormatters()
  private let lock = NSLock()
  private var cache: [String: DateFormatter] = [:]

  func formatter(_ format: String, _ tz: String?) -> DateFormatter {
    let key = format + "|" + (tz ?? "")
    lock.lock()
    defer { lock.unlock() }
    if let f = cache[key] { return f }
    let f = DateFormatter()
    f.dateFormat = format
    // In the place's zone, as the app writes its times; the device's when the app sent none.
    if let id = tz, let zone = TimeZone(identifier: id) { f.timeZone = zone }
    cache[key] = f
    return f
  }
}

private func timeString(_ date: Date, _ use24Hour: Bool, _ tz: String?) -> String {
  ClockFormatters.shared.formatter(use24Hour ? "HH:mm" : "h:mm a", tz).string(from: date)
}

/// A prayer's clock time as the widget shows it: the user's format, the place's zone.
private func timeString(_ date: Date, _ data: WidgetData) -> String {
  timeString(date, data.use24Hour ?? false, data.tz)
}

// Compact time without the AM/PM suffix, for tight multi-column lists.
private func shortTime(_ date: Date, _ data: WidgetData) -> String {
  ClockFormatters.shared.formatter((data.use24Hour ?? false) ? "HH:mm" : "h:mm", data.tz).string(from: date)
}

/// How long until a time, said in full for VoiceOver: "1 hour 5 minutes" (counted as `countdownText` does).
func spokenCountdown(_ now: Date, _ at: Date) -> String {
  let mins = max(1, Int(((at.timeIntervalSince(now) - 0.5) / 60).rounded(.up)))
  let h = mins / 60, m = mins % 60
  let hours = h == 1 ? "1 hour" : "\(h) hours"
  let minutes = m == 1 ? "1 minute" : "\(m) minutes"
  if h > 0 { return m > 0 ? "\(hours) \(minutes)" : hours }
  return minutes
}

/// The next prayer as VoiceOver reads it: "Maghrib in 1 hour 5 minutes, at 5:02 PM".
private func heroLabel(_ n: (name: String, date: Date), _ data: WidgetData, now: Date) -> String {
  "\(displayName(n.name, n.date)) in \(spokenCountdown(now, n.date)), at \(timeString(n.date, data))"
}

private struct CityLabel: View {
  @Environment(\.skyInk) private var ink
  let city: String
  var size: CGFloat = DTFont.Size.caption2
  var body: some View {
    Text(city)
      .font(DTFont.text(size, weight: .medium))
      .foregroundColor(ink.text)
      .lineLimit(1)
      .minimumScaleFactor(0.8)
  }
}

/// One prayer as a row, as Home lists them: its name, the Arabic beside it (where there's room), its
/// time at the end; no glyph. The one whose time we're in sits on a brighter wash, as Home boxes it; the
/// next is set bright; passed ones are dimmed.
private struct PrayerRow: View {
  @Environment(\.skyInk) private var ink
  let p: PrayerTime
  let isNext: Bool
  var current = false
  let isPast: Bool
  let data: WidgetData
  let size: CGFloat
  var arabic = false
  var arabicSize: CGFloat = DTFont.Size.caption2

  /// VoiceOver's one line for the row: "Asr, 3:40 PM, next prayer".
  private var spoken: String {
    let base = "\(displayName(p)), \(timeString(Date(timeIntervalSince1970: p.time), data))"
    if current { return base + ", current prayer" }
    if isNext { return base + ", next prayer" }
    if isPast { return base + ", passed" }
    return base
  }

  var body: some View {
    // As Home sets them: the current and coming prayers in full ink, only passed ones step down to the
    // tertiary ink (a colour, not a fade); one weight throughout, the current one marked by its box.
    let passed = isPast && !current
    HStack(alignment: .firstTextBaseline, spacing: DTSpacing.sm) {
      Text(displayName(p))
        .font(DTFont.text(size, weight: .medium))
        .lineLimit(1)
        .minimumScaleFactor(0.85)
      if arabic, let ar = ARABIC_NAMES[p.name.lowercased()] {
        Text(ar)
          .font(DTFont.text(arabicSize))
          .foregroundColor(ink.tertiary)
          .lineLimit(1)
      }
      Spacer(minLength: DTSpacing.xs)
      // The time is never cut short: it keeps its width and the name gives way first.
      Text(timeString(Date(timeIntervalSince1970: p.time), data))
        .font(DTFont.text(size, weight: .medium))
        .monospacedDigit()
        .lineLimit(1)
        .fixedSize()
    }
    .foregroundColor(passed ? ink.tertiary : ink.text)
    .widgetAccentable(current)
    .padding(.horizontal, DTSpacing.sm)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(
      RoundedRectangle(cornerRadius: DTRadius.control, style: .continuous)
        .fill(current ? ink.wash : Color.clear)
    )
    .accessibilityElement(children: .combine)
    .accessibilityLabel(spoken)
  }
}

/// The day's six prayers, one under another.
private struct PrayerList: View {
  let data: WidgetData
  let now: Date
  let size: CGFloat
  var arabic = false
  var arabicSize: CGFloat = DTFont.Size.caption2

  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(spacing: 0) {
      ForEach(Array(dayPrayers(data, now: now).enumerated()), id: \.offset) { _, p in
        let isNext = isUpcoming(p, next)
        PrayerRow(
          p: p,
          isNext: isNext,
          current: isCurrent(p, data, now: now),
          isPast: p.time <= now.timeIntervalSince1970 && !isNext,
          data: data,
          size: size,
          arabic: arabic,
          arabicSize: arabicSize
        )
      }
    }
  }
}

/// Small: the next prayer, how long until it, and its time.
struct SmallView: View {
  @Environment(\.skyInk) private var ink
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 0) {
      CityLabel(city: data.city, size: DTFont.Size.caption)
      Spacer(minLength: 0)
      if let n = next {
        // As Home leads: the prayer's name large, how long until it, then its time.
        VStack(alignment: .leading, spacing: 0) {
          Text(displayName(n.name, n.date))
            .font(DTFont.display(DTFont.Size.title2))
            .foregroundColor(ink.text)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          (Text("in ").foregroundColor(ink.secondary) + countdown(now, n.date).foregroundColor(ink.text))
            .font(DTFont.text(DTFont.Size.subhead, weight: .semibold))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .widgetAccentable()
          Text(timeString(n.date, data))
            .font(DTFont.text(DTFont.Size.footnote, weight: .medium))
            .monospacedDigit()
            .foregroundColor(ink.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.top, DTSpacing.xxs)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(heroLabel(n, data, now: now))
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .skyBackground(data, now: now, zone: SkyZone.small, open: SkyOpen.small, clouds: SkyClouds.small)
  }
}

/// Medium: the next prayer as Home leads with it (the city over it, its name large, how long), and the
/// day's prayers listed beside it. Two even halves: the list used to take every point and squeeze the
/// left column out of sight, leaving only a wide empty inset.
struct MediumView: View {
  @Environment(\.skyInk) private var ink
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    HStack(alignment: .top, spacing: DTSpacing.lg) {
      VStack(alignment: .leading, spacing: DTSpacing.xxs) {
        CityLabel(city: data.city, size: DTFont.Size.caption)
        Spacer(minLength: 0)
        if let n = next {
          VStack(alignment: .leading, spacing: DTSpacing.xxs) {
            Text(displayName(n.name, n.date))
              .font(DTFont.display(DTFont.Size.title2))
              .foregroundColor(ink.text)
              .lineLimit(1)
              .minimumScaleFactor(0.7)
            (Text("in ").foregroundColor(ink.secondary) + countdown(now, n.date).foregroundColor(ink.text))
              .font(DTFont.text(DTFont.Size.subhead, weight: .semibold))
              .monospacedDigit()
              .lineLimit(1)
              .minimumScaleFactor(0.8)
              .widgetAccentable()
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(heroLabel(n, data, now: now))
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      // The rows' wash reaches past the text, as Home's box does, so the names line up with the margin.
      PrayerList(data: data, now: now, size: DTFont.Size.caption)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.horizontal, -DTSpacing.sm)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .skyBackground(data, now: now, zone: SkyZone.medium, open: SkyOpen.medium, clouds: SkyClouds.medium)
  }
}

/// Large: as Home is laid out: the city and the Hijri date over the sky, the next prayer and how long
/// until it, the day's prayers listed, then when the last third of the night begins.
struct LargeView: View {
  @Environment(\.skyInk) private var ink
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: DTSpacing.sm) {
        CityLabel(city: data.city, size: DTFont.Size.footnote)
        Spacer(minLength: 0)
        Text(hijriString(now, maghrib: maghribToday(data, now: now)))
          .font(DTFont.text(DTFont.Size.caption, weight: .medium))
          .foregroundColor(ink.text)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
      Spacer(minLength: DTSpacing.sm)
      if let n = next {
        VStack(alignment: .leading, spacing: 0) {
          Text(displayName(n.name, n.date))
            .font(DTFont.display(DTFont.Size.title1))
            .foregroundColor(ink.text)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          (Text("in ").foregroundColor(ink.secondary) + countdown(now, n.date).foregroundColor(ink.text))
            .font(DTFont.text(DTFont.Size.subhead, weight: .semibold))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .widgetAccentable()
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(heroLabel(n, data, now: now))
      }
      // As Home lists them: the English name, the Arabic beside it, the time; no glyphs.
      PrayerList(data: data, now: now, size: DTFont.Size.subhead, arabic: true, arabicSize: DTFont.Size.footnote)
        .frame(height: 150)
        .padding(.top, DTSpacing.md)
        .padding(.horizontal, -DTSpacing.sm)
      NightFooter(data: data, now: now)
        .padding(.top, DTSpacing.sm)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .skyBackground(data, now: now, zone: SkyZone.large, open: SkyOpen.large, clouds: SkyClouds.large)
  }
}

/// When tonight's last third begins, as Home shows it under Isha.
private struct NightFooter: View {
  @Environment(\.skyInk) private var ink
  let data: WidgetData
  let now: Date

  var body: some View {
    if let m = nightMarks(data, now: now) {
      HStack(alignment: .firstTextBaseline) {
        Text("Last third of the night")
          .font(DTFont.text(DTFont.Size.subhead, weight: .medium))
          .foregroundColor(ink.secondary)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Spacer(minLength: DTSpacing.sm)
        Text(timeString(m.lastThird, data))
          .font(DTFont.text(DTFont.Size.subhead, weight: .medium))
          .monospacedDigit()
          .foregroundColor(ink.text)
          .lineLimit(1)
          .fixedSize()
      }
      .accessibilityElement(children: .combine)
    }
  }
}

/// Small "Time left": a ring filling from the last prayer to the next, the countdown inside.
struct TimeLeftView: View {
  @Environment(\.skyInk) private var ink
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    let progress: Double = {
      guard let w = prayerWindow(data, now: now) else { return 0 }
      let span = w.upperBound.timeIntervalSince(w.lowerBound)
      return span > 0 ? min(1, max(0, now.timeIntervalSince(w.lowerBound) / span)) : 0
    }()
    ZStack {
      Circle().stroke(ink.track, lineWidth: DTSpacing.sm)
      Circle()
        .trim(from: 0, to: CGFloat(progress))
        .stroke(ink.text, style: StrokeStyle(lineWidth: DTSpacing.sm, lineCap: .round))
        .rotationEffect(.degrees(-90))
        .widgetAccentable()
      if let n = next {
        VStack(spacing: DTSpacing.xxs) {
          countdown(now, n.date)
            .font(DTFont.display(DTFont.Size.title3))
            .monospacedDigit()
            .foregroundColor(ink.text)
            .multilineTextAlignment(.center)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Text(displayName(n.name, n.date))
            .font(DTFont.text(DTFont.Size.caption, weight: .semibold))
            .foregroundColor(ink.text)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
          Text(timeString(n.date, data))
            .font(DTFont.text(DTFont.Size.caption2, weight: .medium))
            .monospacedDigit()
            .foregroundColor(ink.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
        .padding(.horizontal, DTSpacing.lg)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(heroLabel(n, data, now: now))
      }
    }
    .padding(DTSpacing.xxs)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .skyBackground(data, now: now, zone: nil, open: SkyOpen.ring)
  }
}

// MARK: - Lock-screen (accessory) views
//
// Lock-screen widgets render vibrant (or tinted), so gradients and custom colours are ignored and the
// system tints everything. They read as Home does, in words only: a prayer's name and its time, no
// glyphs. Emphasis is by weight and brightness alone: the prayer that leads (or whose time we're in)
// is set bolder in the primary tone, the rest in the secondary tone; `.widgetAccentable()` marks it
// where the system tints.

// Lock-screen widgets must still declare a container background on iOS 17+.
extension View {
  @ViewBuilder
  func accessoryContainer() -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) { Color.clear }
    } else {
      self
    }
  }
}

/// The next prayer's name and its time, centred, as the clock's complications sit.
struct CircularView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(spacing: 0) {
      if let n = next {
        Text(displayName(n.name, n.date))
          .font(DTFont.text(DTFont.Size.caption, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.7)
          .widgetAccentable()
        Text(shortTime(n.date, data))
          .font(DTFont.text(DTFont.Size.headline, weight: .semibold))
          .monospacedDigit()
          .lineLimit(1)
          .minimumScaleFactor(0.7)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(next.map { "\(displayName($0.name, $0.date)), at \(timeString($0.date, data))" } ?? "")
    .padding(DTSpacing.xxs)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .accessoryContainer()
  }
}

/// As Home leads: the next prayer's name, how long until it, then its time.
struct RectangularView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 0) {
      if let n = next {
        Text(displayName(n.name, n.date))
          .font(DTFont.text(DTFont.Size.headline, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .widgetAccentable()
        (Text("in ") + countdown(now, n.date))
          .font(DTFont.text(DTFont.Size.subhead, weight: .semibold))
          .monospacedDigit()
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Text(timeString(n.date, data))
          .font(DTFont.text(DTFont.Size.footnote, weight: .medium))
          .monospacedDigit()
          .foregroundStyle(.secondary)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(next.map { heroLabel($0, data, now: now) } ?? "")
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .accessoryContainer()
  }
}

/// One line above the clock, as Home says it: "Fajr in 7h 54m".
struct InlineView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    Group {
      if let n = next {
        Text("\(displayName(n.name, n.date)) in ") + countdown(now, n.date)
      } else {
        Text("MyDeen")
      }
    }
    .accessoryContainer()
  }
}

/// Above the clock, beside the system's date: the Hijri date, in words only.
struct HijriInlineView: View {
  let now: Date
  /// The times, for the day's Maghrib: the Hijri date turns then, as Home's and the Large widget's do.
  var data: WidgetData? = nil
  var body: some View {
    Text(hijriString(now, maghrib: data.flatMap { maghribToday($0, now: now) }))
      .accessoryContainer()
  }
}

// MARK: - Split lock-screen widgets (a pair, meant to be added side by side)
//
// One widget covers the morning trio (Fajr, Sunrise, Dhuhr), the other the afternoon and evening trio
// (Asr, Maghrib, Isha). Side by side under the clock they show the whole day as one row: each prayer
// its name over its time, no glyph. The prayer whose time we're in is bolder and brighter, as Home
// lights it; the rest sit in the secondary tone.
//
// One even row: each widget fills its whole width (content margins off, see `fullWidth()`), its three
// columns `DTSpacing.md` apart, about the gap the system leaves between two lock screen widgets. So
// Dhuhr to Asr is the same step as every other pair (it was wider: both margins plus the system's gap).

private let MORNING_IDS: Set<String> = ["fajr", "sunrise", "dhuhr"]
private let EVENING_IDS: Set<String> = ["asr", "maghrib", "isha"]

struct PrayerGroupRectangularView: View {
  let data: WidgetData
  let ids: Set<String>
  let now: Date
  var body: some View {
    // Today's prayers (the day-block `now` falls in) that belong to this group.
    let rows = dayPrayers(data, now: now).filter { ids.contains($0.name.lowercased()) }
    HStack(alignment: .center, spacing: DTSpacing.md) {
      ForEach(rows, id: \.name) { p in
        let lit = isCurrent(p, data, now: now)
        VStack(spacing: DTSpacing.xxs) {
          Text(displayName(p))
            .font(DTFont.text(DTFont.Size.caption2, weight: lit ? .semibold : .medium))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
          Text(shortTime(Date(timeIntervalSince1970: p.time), data))
            .font(DTFont.text(DTFont.Size.footnote, weight: lit ? .bold : .medium))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity)
        .foregroundStyle(lit ? HierarchicalShapeStyle.primary : HierarchicalShapeStyle.secondary)
        .widgetAccentable(lit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(displayName(p)), \(timeString(Date(timeIntervalSince1970: p.time), data))" + (lit ? ", current prayer" : ""))
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .accessoryContainer()
  }
}

struct AthanGroupWidgetView: View {
  var entry: AthanEntry
  let ids: Set<String>
  var body: some View {
    if let data = entry.data, nextPrayer(data, now: entry.date) != nil {
      PrayerGroupRectangularView(data: data, ids: ids, now: entry.date)
    } else {
      AccessoryOpenAppView()
    }
  }
}

struct TimeLeftWidgetView: View {
  var entry: AthanEntry
  var body: some View {
    if let data = entry.data, nextPrayer(data, now: entry.date) != nil {
      TimeLeftView(data: data, now: entry.date)
    } else {
      OpenAppView()
    }
  }
}

// MARK: - Widgets

extension WidgetConfiguration {
  /// The lock screen pair fill their whole width (no content margins, iOS 17+), so the step between
  /// their columns matches the gap the system leaves between the two widgets.
  func fullWidth() -> some WidgetConfiguration {
    if #available(iOS 17.0, *) {
      return self.contentMarginsDisabled()
    } else {
      return self
    }
  }
}

struct AthanWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AthanWidget", provider: Provider()) { entry in
      AthanWidgetView(entry: entry)
    }
    .configurationDisplayName("Prayer Times")
    .description("Your next prayer at a glance.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge,
      .accessoryCircular, .accessoryRectangular, .accessoryInline,
    ])
  }
}

struct AthanTimeLeftWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AthanTimeLeftWidget", provider: RingProvider()) { entry in
      TimeLeftWidgetView(entry: entry)
    }
    .configurationDisplayName("Time Left")
    .description("How far through the time to the next prayer.")
    .supportedFamilies([.systemSmall])
  }
}

struct AthanHijriWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AthanHijriWidget", provider: Provider()) { entry in
      HijriInlineView(now: entry.date, data: entry.data)
    }
    .configurationDisplayName("Hijri Date")
    .description("Today's Hijri date beside the date on your Lock Screen.")
    .supportedFamilies([.accessoryInline])
  }
}

struct AthanMorningWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AthanMorningWidget", provider: Provider()) { entry in
      AthanGroupWidgetView(entry: entry, ids: MORNING_IDS)
    }
    .configurationDisplayName("Morning prayers")
    .description("Fajr, Sunrise and Dhuhr. Add Evening prayers beside it for the whole day.")
    .supportedFamilies([.accessoryRectangular])
    .fullWidth()
  }
}

struct AthanEveningWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AthanEveningWidget", provider: Provider()) { entry in
      AthanGroupWidgetView(entry: entry, ids: EVENING_IDS)
    }
    .configurationDisplayName("Evening prayers")
    .description("Asr, Maghrib and Isha. Add Morning prayers beside it for the whole day.")
    .supportedFamilies([.accessoryRectangular])
    .fullWidth()
  }
}

@main
struct AthanWidgetBundle: WidgetBundle {
  var body: some Widget {
    AthanWidget()
    AthanTimeLeftWidget()
    AthanMorningWidget()
    AthanEveningWidget()
    AthanHijriWidget()
  }
}

// MARK: - Xcode canvas previews (DEBUG only, stripped from release builds)
//
// Open this file in Xcode (after `npx expo prebuild`) and use the canvas (⌥⌘↵)
// to see every size, including the lock-screen accessory widgets, with sample
// data, without an EAS build or a device.

#if DEBUG
private let SAMPLE = WidgetData(
  city: "San Francisco",
  times: [
    PrayerTime(name: "Fajr", time: Date().addingTimeInterval(-7200).timeIntervalSince1970),
    PrayerTime(name: "Sunrise", time: Date().addingTimeInterval(-5400).timeIntervalSince1970),
    PrayerTime(name: "Dhuhr", time: Date().addingTimeInterval(1500).timeIntervalSince1970),
    PrayerTime(name: "Asr", time: Date().addingTimeInterval(9000).timeIntervalSince1970),
    PrayerTime(name: "Maghrib", time: Date().addingTimeInterval(18000).timeIntervalSince1970),
    PrayerTime(name: "Isha", time: Date().addingTimeInterval(25200).timeIntervalSince1970),
  ],
  use24Hour: false,
  lat: nil,
  lon: nil,
  weather: nil,
  tz: nil
)

struct AthanWidget_Previews: PreviewProvider {
  static var previews: some View {
    Group {
      SmallView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemSmall)).previewDisplayName("Small")
      MediumView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemMedium)).previewDisplayName("Medium")
      LargeView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemLarge)).previewDisplayName("Large")
      CircularView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryCircular)).previewDisplayName("Lock, Circular")
      RectangularView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryRectangular)).previewDisplayName("Lock, Rectangular")
      PrayerGroupRectangularView(data: SAMPLE, ids: MORNING_IDS, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryRectangular)).previewDisplayName("Lock, Morning prayers")
      PrayerGroupRectangularView(data: SAMPLE, ids: EVENING_IDS, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryRectangular)).previewDisplayName("Lock, Evening prayers")
      TimeLeftView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemSmall)).previewDisplayName("Time Left")
      HijriInlineView(now: Date()).previewContext(WidgetPreviewContext(family: .accessoryInline)).previewDisplayName("Lock, Hijri")
      InlineView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryInline)).previewDisplayName("Lock, Inline")
    }
  }
}
#endif
