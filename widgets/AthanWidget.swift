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
  // Pick the latest day-block whose Fajr (the block's first entry) has begun; before
  // the first Fajr we're still on the first block.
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

// The sky band sits at the top of the widget and the rest is ink, like Home: text lives on the ink,
// never over the illustration (only the small city label sits in the sky's empty upper area).
struct SceneBackground: View {
  let period: String
  let band: CGFloat
  var fade: SkyFade? = nil
  var date: Date = Date()
  var lights: (sun: SkyLight, moon: SkyLight)? = nil
  var body: some View {
    VStack(spacing: 0) {
      SkySceneView(period: period, labelTopLeft: true, fade: fade, date: date, lights: lights).frame(height: band)
      SKY_INK
    }
    .background(SKY_INK)
  }
}

extension View {
  /// Home's sky for this moment behind the widget, its band `band` points tall.
  func skyBackground(_ data: WidgetData, now: Date, band: CGFloat) -> some View {
    let sky = widgetSky(data, now: now)
    return skyLayer(sky.period, band: band, fade: sky.fade, date: now, lights: sky.lights)
  }

  @ViewBuilder
  private func skyLayer(_ period: String, band: CGFloat, fade: SkyFade?, date: Date, lights: (sun: SkyLight, moon: SkyLight)?) -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) { SceneBackground(period: period, band: band, fade: fade, date: date, lights: lights) }
    } else {
      self.padding(16).background(SceneBackground(period: period, band: band, fade: fade, date: date, lights: lights))
    }
  }

  @ViewBuilder
  func sceneBackground(period: String, band: CGFloat, fade: SkyFade? = nil, date: Date = Date()) -> some View {
    if #available(iOS 17.0, *) {
      // iOS 17+ insets content by the system margin; the background stays full-bleed.
      self.containerBackground(for: .widget) { SceneBackground(period: period, band: band, fade: fade, date: date) }
    } else {
      self.padding(16).background(SceneBackground(period: period, band: band, fade: fade, date: date))
    }
  }
}

// MARK: - Timeline

struct AthanEntry: TimelineEntry {
  let date: Date
  let data: WidgetData?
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
    let policy: TimelineReloadPolicy =
      entries.count <= 1 ? .after(now.addingTimeInterval(900)) : data?.lat != nil ? .after(now.addingTimeInterval(12 * 3600)) : .atEnd
    // The real sun and moon move: an entry every 20 minutes for the next 12 hours, so the sky keeps up.
    if data?.lat != nil {
      for m in stride(from: 20.0, through: 720, by: 20) {
        entries.append(AthanEntry(date: now.addingTimeInterval(m * 60), data: data))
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

/// For the Time Left ring: an entry every five minutes for the next six hours (the ring can't animate,
/// so it steps), and one at each prayer within them, so the countdown never runs past a prayer.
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
    let horizon = now.addingTimeInterval(6 * 3600)
    var entries = stride(from: 0.0, through: 6 * 3600, by: 300).map { AthanEntry(date: now.addingTimeInterval($0), data: data) }
    for p in data.times where p.time > now.timeIntervalSince1970 && p.time <= horizon.timeIntervalSince1970 {
      entries.append(AthanEntry(date: Date(timeIntervalSince1970: p.time), data: data))
    }
    entries.sort { $0.date < $1.date }
    completion(Timeline(entries: entries, policy: .atEnd))
  }
}

// MARK: - Views
//
// Home screen: the brand's sky band over ink, the next prayer and its countdown first, the day's six
// prayers as quiet tiles with the one whose time we're in lit, as Home boxes it. Lock screen: the day across two widgets, each
// prayer as a glyph, its name and its time, like the clock above them.
// WidgetKit constraints: no animation, countdowns are Text(date, style: .timer).

/// The SF Symbol for a prayer: the sun's place in the sky at that time.
func prayerSymbol(_ name: String) -> String {
  switch name.lowercased() {
  case "fajr": return "sun.horizon.fill"
  case "sunrise": return "sunrise"
  case "dhuhr": return "sun.max"
  case "asr": return "sun.min"
  case "maghrib": return "sunset"
  default: return "moon.stars"
  }
}

/// Today's Hijri date, Umm al-Qura as in the app: "8 Shaw. 1447 AH".
func hijriString(_ date: Date) -> String {
  let f = DateFormatter()
  f.calendar = Calendar(identifier: .islamicUmmAlQura)
  f.locale = Locale(identifier: "en")
  f.dateFormat = "d MMM y G"
  return f.string(from: date)
}

/// Midnight and the start of the last third of tonight: the night runs from Maghrib to the next Fajr.
func nightMarks(_ data: WidgetData, now: Date) -> (midnight: Date, lastThird: Date)? {
  let day = dayPrayers(data, now: now)
  guard
    let maghrib = day.first(where: { $0.name.lowercased() == "maghrib" }),
    let fajr = data.times.first(where: { $0.name.lowercased() == "fajr" && $0.time > maghrib.time })
  else { return nil }
  let night = fajr.time - maghrib.time
  return (Date(timeIntervalSince1970: maghrib.time + night / 2), Date(timeIntervalSince1970: maghrib.time + night * 2 / 3))
}

/// Sunrise to Maghrib today, in seconds.
func daylight(_ data: WidgetData, now: Date) -> TimeInterval? {
  let day = dayPrayers(data, now: now)
  guard
    let rise = day.first(where: { $0.name.lowercased() == "sunrise" }),
    let set = day.first(where: { $0.name.lowercased() == "maghrib" }),
    set.time > rise.time
  else { return nil }
  return set.time - rise.time
}

/// "12h 59m".
private func hoursMinutes(_ seconds: TimeInterval) -> String {
  let m = Int((seconds / 60).rounded())
  return "\(m / 60)h \(String(format: "%02d", m % 60))m"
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
      OpenAppView()
    }
  }
}

/// No times yet, or only stale ones.
struct OpenAppView: View {
  var body: some View {
    Text("Open MyDeen to load prayer times.")
      .font(DTFont.text(12))
      .foregroundColor(DTNight.skyTextSecondary)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
      .sceneBackground(period: "night", band: 70)
  }
}

private func timeString(_ date: Date, _ use24Hour: Bool) -> String {
  let f = DateFormatter()
  f.dateFormat = use24Hour ? "HH:mm" : "h:mm a"
  return f.string(from: date)
}

// Compact time without the AM/PM suffix, for tight multi-column lists.
private func shortTime(_ date: Date, _ use24Hour: Bool) -> String {
  let f = DateFormatter()
  f.dateFormat = use24Hour ? "HH:mm" : "h:mm"
  return f.string(from: date)
}

private struct CityLabel: View {
  let city: String
  var size: CGFloat = 11
  var body: some View {
    Text(city)
      .font(DTFont.text(size, weight: .medium))
      .foregroundColor(DTNight.skyText)
      .lineLimit(1)
  }
}

/// "Fajr in 4:59:12": the name, the countdown live.
private func nextLine(_ n: (name: String, date: Date), size: CGFloat) -> some View {
  (Text(displayName(n.name, n.date)).foregroundColor(DTNight.skyText)
    + Text(" in ").foregroundColor(DTNight.skyTextSecondary)
    + Text(n.date, style: .timer).foregroundColor(DTNight.skyText))
    .font(DTFont.text(size, weight: .semibold))
    .monospacedDigit()
    .lineLimit(1)
    .minimumScaleFactor(0.8)
}

/// One prayer as a tile: its name (and glyph) over its time. The one whose time we're in sits on a
/// brighter wash, as Home boxes it; passed ones are dimmed. Separated from the ink by surface contrast.
private struct PrayerTile: View {
  let p: PrayerTime
  let isNext: Bool
  var current = false
  let isPast: Bool
  let use24Hour: Bool
  let nameSize: CGFloat
  let timeSize: CGFloat
  var symbol = false

  var body: some View {
    VStack(alignment: .leading, spacing: DTSpacing.xxs) {
      HStack(spacing: DTSpacing.xs) {
        Text(displayName(p))
          .font(DTFont.text(nameSize, weight: isNext ? .semibold : .medium))
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Spacer(minLength: 0)
        if symbol {
          Image(systemName: prayerSymbol(p.name)).font(DTFont.text(nameSize, weight: .medium))
        }
      }
      .foregroundColor(current || isNext ? DTNight.skyText : DTNight.skyTextSecondary)
      .widgetAccentable(current)
      Text(shortTime(Date(timeIntervalSince1970: p.time), use24Hour))
        .font(DTFont.display(timeSize))
        .monospacedDigit()
        .foregroundColor(DTNight.skyText)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
    .padding(.horizontal, DTSpacing.sm)
    .padding(.vertical, DTSpacing.xs)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(
      RoundedRectangle(cornerRadius: DTRadius.control, style: .continuous)
        .fill(current ? DTNight.skyHairline : DTNight.skyWash)
    )
    .opacity(isPast && !current ? 0.55 : 1)
  }
}

/// The day's six prayers, three by two.
private struct PrayerGrid: View {
  let data: WidgetData
  let now: Date
  let nameSize: CGFloat
  let timeSize: CGFloat
  let gap: CGFloat
  var symbol = false

  var body: some View {
    let next = nextPrayer(data, now: now)
    let rows = Array(dayPrayers(data, now: now))
    VStack(spacing: gap) {
      ForEach(0..<2, id: \.self) { (r: Int) in
        HStack(spacing: gap) {
          ForEach(0..<3, id: \.self) { (c: Int) in
            let i = r * 3 + c
            if i < rows.count {
              let p = rows[i]
              let isNext = isUpcoming(p, next)
              PrayerTile(
                p: p,
                isNext: isNext,
                current: isCurrent(p, data, now: now),
                isPast: p.time <= now.timeIntervalSince1970 && !isNext,
                use24Hour: data.use24Hour ?? false,
                nameSize: nameSize,
                timeSize: timeSize,
                symbol: symbol
              )
            } else {
              Color.clear
            }
          }
        }
      }
    }
  }
}

/// Small: the next prayer, its time large, and how long until it.
struct SmallView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 0) {
      CityLabel(city: data.city, size: 12)
      Spacer(minLength: 0)
      if let n = next {
        Label {
          Text(displayName(n.name, n.date)).font(DTFont.text(15, weight: .semibold))
        } icon: {
          Image(systemName: prayerSymbol(n.name)).font(DTFont.text(13, weight: .semibold)).foregroundColor(DTNight.skyText)
        }
        .foregroundColor(DTNight.skyText)
        Text(timeString(n.date, data.use24Hour ?? false))
          .font(DTFont.display(28))
          .monospacedDigit()
          .foregroundColor(DTNight.skyText)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        (Text("in ").foregroundColor(DTNight.skyTextSecondary) + Text(n.date, style: .timer).foregroundColor(DTNight.skyText))
          .font(DTFont.text(14, weight: .semibold))
          .monospacedDigit()
          .lineLimit(1)
          .widgetAccentable()
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .skyBackground(data, now: now, band: 74)
  }
}

/// Medium: the countdown and the city, then the day's prayers as tiles.
struct MediumView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: DTSpacing.sm) {
        if let n = next { nextLine(n, size: 13) }
        Spacer(minLength: 0)
        Text(data.city)
          .font(DTFont.text(12, weight: .medium))
          .foregroundColor(DTNight.skyTextSecondary)
          .lineLimit(1)
      }
      Spacer(minLength: DTSpacing.sm)
      PrayerGrid(data: data, now: now, nameSize: 11, timeSize: 16, gap: DTSpacing.xs)
        .frame(height: 92)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .skyBackground(data, now: now, band: 44)
  }
}

/// Large: the next prayer and its countdown, the day's prayers, then the night: midnight, the last
/// third, and how the day divides into daylight and night.
struct LargeView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: DTSpacing.sm) {
        CityLabel(city: data.city, size: 13)
        Spacer(minLength: 0)
        Text(hijriString(now))
          .font(DTFont.text(12, weight: .medium))
          .foregroundColor(DTNight.skyText)
          .lineLimit(1)
      }
      Spacer(minLength: DTSpacing.sm)
      if let n = next {
        HStack(alignment: .firstTextBaseline, spacing: DTSpacing.sm) {
          Text(displayName(n.name, n.date))
            .font(DTFont.display(26))
            .foregroundColor(DTNight.skyText)
          (Text("in ").foregroundColor(DTNight.skyTextSecondary) + Text(n.date, style: .timer).foregroundColor(DTNight.skyText))
            .font(DTFont.text(15, weight: .semibold))
            .monospacedDigit()
            .lineLimit(1)
            .widgetAccentable()
        }
      }
      PrayerGrid(data: data, now: now, nameSize: 12, timeSize: 19, gap: DTSpacing.sm, symbol: true)
        .frame(height: 116)
        .padding(.top, DTSpacing.md)
      NightFooter(data: data, now: now)
        .padding(.top, DTSpacing.md)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .skyBackground(data, now: now, band: 96)
  }
}

/// Midnight and the last third at either side, then daylight against night.
private struct NightFooter: View {
  let data: WidgetData
  let now: Date

  var body: some View {
    let use24 = data.use24Hour ?? false
    VStack(spacing: DTSpacing.sm) {
      if let m = nightMarks(data, now: now) {
        HStack(alignment: .bottom) {
          mark("Midnight", timeString(m.midnight, use24), alignment: .leading)
          Spacer(minLength: DTSpacing.sm)
          mark("Last third", timeString(m.lastThird, use24), alignment: .trailing)
        }
      }
      if let day = daylight(data, now: now) {
        VStack(spacing: DTSpacing.xs) {
          HStack {
            Label("Daylight \(hoursMinutes(day))", systemImage: "sun.max")
            Spacer(minLength: DTSpacing.sm)
            Label("Night \(hoursMinutes(86_400 - day))", systemImage: "moon.fill")
          }
          .font(DTFont.text(11, weight: .medium))
          .foregroundColor(DTNight.skyTextSecondary)
          GeometryReader { g in
            HStack(spacing: DTSpacing.xxs) {
              Capsule().fill(DTNight.skyTextSecondary).frame(width: max(0, (g.size.width - DTSpacing.xxs) * CGFloat(day / 86_400)))
              Capsule().fill(DTNight.info)
            }
          }
          .frame(height: DTSpacing.xs)
        }
      }
    }
  }

  private func mark(_ label: String, _ time: String, alignment: HorizontalAlignment) -> some View {
    VStack(alignment: alignment, spacing: 0) {
      Text(label).font(DTFont.text(11, weight: .medium)).foregroundColor(DTNight.skyTextSecondary)
      Text(time).font(DTFont.text(15, weight: .semibold)).monospacedDigit().foregroundColor(DTNight.skyText)
    }
  }
}

/// Small "Time left": a ring filling from the last prayer to the next, the countdown inside.
struct TimeLeftView: View {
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
      Circle().stroke(DTNight.skyHairline, lineWidth: DTSpacing.sm)
      Circle()
        .trim(from: 0, to: CGFloat(progress))
        .stroke(DTNight.skyText, style: StrokeStyle(lineWidth: DTSpacing.sm, lineCap: .round))
        .rotationEffect(.degrees(-90))
        .widgetAccentable()
      if let n = next {
        VStack(spacing: DTSpacing.xxs) {
          Text(n.date, style: .timer)
            .font(DTFont.display(20))
            .monospacedDigit()
            .foregroundColor(DTNight.skyText)
            .multilineTextAlignment(.center)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Text(displayName(n.name, n.date))
            .font(DTFont.text(12, weight: .semibold))
            .foregroundColor(DTNight.skyText)
          Text(timeString(n.date, data.use24Hour ?? false))
            .font(DTFont.text(11, weight: .medium))
            .monospacedDigit()
            .foregroundColor(DTNight.skyTextSecondary)
        }
        .padding(.horizontal, DTSpacing.lg)
      }
    }
    .padding(DTSpacing.xxs)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .inkBackground()
  }
}

extension View {
  /// Plain ink, for a widget with no sky band.
  @ViewBuilder
  func inkBackground() -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) { SKY_INK }
    } else {
      self.padding(DTSpacing.lg).background(SKY_INK)
    }
  }
}

// MARK: - Lock-screen (accessory) views
//
// Lock-screen widgets render monochrome/vibrant, so gradients and custom colors
// are ignored, the system tints everything. We keep these to crisp text and glyphs,
// and rely on `.widgetAccentable()` for emphasis.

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

struct CircularView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    // Just the glyph and time, no ring behind it, so it sits on the wallpaper like the clock.
    VStack(spacing: 1) {
      Image(systemName: next.map { prayerSymbol($0.name) } ?? "moon.stars")
        .font(.system(size: 14, weight: .semibold))
        .widgetAccentable()
      if let n = next {
        Text(displayName(n.name, n.date))
          .font(.system(size: 11, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.6)
        Text(shortTime(n.date, data.use24Hour ?? false))
          .font(.system(size: 14, weight: .bold))
          .monospacedDigit()
          .lineLimit(1)
          .minimumScaleFactor(0.6)
      }
    }
    .padding(2)
    .accessoryContainer()
  }
}

struct RectangularView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    VStack(alignment: .leading, spacing: 1) {
      HStack(spacing: 3) {
        Image(systemName: next.map { prayerSymbol($0.name) } ?? "moon.stars").font(.system(size: 11, weight: .semibold))
        Text(next.map { displayName($0.name, $0.date) } ?? "Athan").font(.system(size: 13, weight: .bold))
      }
      .widgetAccentable()
      if let n = next {
        Text(n.date, style: .timer)
          .font(.system(size: 22, weight: .semibold))
          .monospacedDigit()
          .lineLimit(1)
        Text("at " + timeString(n.date, data.use24Hour ?? false))
          .font(.system(size: 11))
          .foregroundColor(.secondary)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessoryContainer()
  }
}

struct InlineView: View {
  let data: WidgetData
  let now: Date
  var body: some View {
    let next = nextPrayer(data, now: now)
    Group {
      if let n = next {
        Label {
          Text("\(displayName(n.name, n.date)) ") + Text(n.date, style: .timer)
        } icon: {
          Image(systemName: prayerSymbol(n.name))
        }
      } else {
        Label("MyDeen", systemImage: "moon.stars.fill")
      }
    }
    .accessoryContainer()
  }
}

/// Above the clock, beside the system's date: the Hijri date.
struct HijriInlineView: View {
  let now: Date
  var body: some View {
    Label(hijriString(now), systemImage: "moon.fill")
      .accessoryContainer()
  }
}

// MARK: - Split lock-screen widgets (a pair, meant to be added side by side)
//
// One widget covers the morning trio (Fajr, Sunrise, Dhuhr), the other the
// afternoon/evening trio (Asr, Maghrib, Isha). Side by side under the clock they
// show the whole day: each prayer a glyph, its name and its time. Next prayer
// The prayer whose time we're in accented and bold, as Home boxes it; passed ones dimmed.

private let MORNING_IDS: Set<String> = ["fajr", "sunrise", "dhuhr"]
private let EVENING_IDS: Set<String> = ["asr", "maghrib", "isha"]

struct PrayerGroupRectangularView: View {
  let data: WidgetData
  let ids: Set<String>
  let now: Date
  var body: some View {
    // Today's prayers (the day-block `now` falls in) that belong to this group.
    let rows = dayPrayers(data, now: now).filter { ids.contains($0.name.lowercased()) }
    HStack(alignment: .top, spacing: 0) {
      ForEach(rows, id: \.name) { p in
        let isNext = isCurrent(p, data, now: now)
        let isPast = p.time <= now.timeIntervalSince1970 && !isNext
        VStack(spacing: 2) {
          Image(systemName: prayerSymbol(p.name))
            .font(.system(size: 14, weight: isNext ? .bold : .medium))
            .frame(height: 17)
          Text(displayName(p))
            .font(.system(size: 10, weight: isNext ? .bold : .medium))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          Text(shortTime(Date(timeIntervalSince1970: p.time), data.use24Hour ?? false))
            .font(.system(size: 13, weight: isNext ? .heavy : .semibold))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .opacity(isPast ? 0.5 : 1)
        .widgetAccentable(isNext)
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
      Label("Open MyDeen", systemImage: "moon.stars.fill").font(.caption2).accessoryContainer()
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
      HijriInlineView(now: entry.date)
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
    .configurationDisplayName("1/2 Prayers")
    .description("Fajr, Sunrise and Dhuhr. Pair with 2/2 Prayers for the full day.")
    .supportedFamilies([.accessoryRectangular])
  }
}

struct AthanEveningWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AthanEveningWidget", provider: Provider()) { entry in
      AthanGroupWidgetView(entry: entry, ids: EVENING_IDS)
    }
    .configurationDisplayName("2/2 Prayers")
    .description("Asr, Maghrib and Isha. Pair with 1/2 Prayers for the full day.")
    .supportedFamilies([.accessoryRectangular])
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
  use24Hour: false
)

struct AthanWidget_Previews: PreviewProvider {
  static var previews: some View {
    Group {
      SmallView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemSmall)).previewDisplayName("Small")
      MediumView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemMedium)).previewDisplayName("Medium")
      LargeView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemLarge)).previewDisplayName("Large")
      CircularView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryCircular)).previewDisplayName("Lock, Circular")
      RectangularView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryRectangular)).previewDisplayName("Lock, Rectangular")
      PrayerGroupRectangularView(data: SAMPLE, ids: MORNING_IDS, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryRectangular)).previewDisplayName("Lock, 1/2 Prayers")
      PrayerGroupRectangularView(data: SAMPLE, ids: EVENING_IDS, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryRectangular)).previewDisplayName("Lock, 2/2 Prayers")
      TimeLeftView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .systemSmall)).previewDisplayName("Time Left")
      HijriInlineView(now: Date()).previewContext(WidgetPreviewContext(family: .accessoryInline)).previewDisplayName("Lock, Hijri")
      InlineView(data: SAMPLE, now: Date()).previewContext(WidgetPreviewContext(family: .accessoryInline)).previewDisplayName("Lock, Inline")
    }
  }
}
#endif
