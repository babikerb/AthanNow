import SwiftUI
import UIKit

// MARK: - Colours

extension Color {
  /// "#RRGGBB" or "#RRGGBBAA", as the app sends its colours; clear if it can't be read.
  init(onboardingHex: String?) {
    var text = (onboardingHex ?? "").trimmingCharacters(in: .whitespaces)
    if text.hasPrefix("#") { text.removeFirst() }
    let value = UInt64(text, radix: 16) ?? 0
    if text.count == 8 {
      self.init(.sRGB, red: Double((value >> 24) & 0xFF) / 255, green: Double((value >> 16) & 0xFF) / 255, blue: Double((value >> 8) & 0xFF) / 255, opacity: Double(value & 0xFF) / 255)
    } else if text.count == 6 {
      self.init(.sRGB, red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255, opacity: 1)
    } else {
      self.init(.sRGB, red: 0, green: 0, blue: 0, opacity: 0)
    }
  }
}

/// The setup's colours: the sky's own text tones (the strong ones under Increase Contrast, as the app
/// sends them), the theme's accent for the main button, and the surface a row sits on.
struct OnboardingPalette {
  let text: Color
  let secondary: Color
  let accent: Color
  let onAccent: Color
  let veil: Color

  init(_ c: OnboardingColors?) {
    text = Color(onboardingHex: c?.text)
    secondary = Color(onboardingHex: c?.secondary)
    accent = Color(onboardingHex: c?.accent)
    onAccent = Color(onboardingHex: c?.onAccent)
    veil = Color(onboardingHex: c?.veil)
  }
}

// MARK: - Type

/// The app's display face (Fraunces, registered by the app at launch), found by its family; the
/// system's serif until it is.
enum DisplayFace {
  private static var found: String?

  static var name: String? {
    if let found { return found }
    for family in UIFont.familyNames where family.lowercased().contains("fraunces") {
      let names = UIFont.fontNames(forFamilyName: family)
      if let n = names.first(where: { $0.lowercased().contains("semibold") }) ?? names.first {
        found = n
        return n
      }
    }
    return nil
  }

  static func font(_ size: CGFloat) -> Font {
    if let n = name { return .custom(n, fixedSize: size) }
    return .system(size: size, weight: .semibold, design: .serif)
  }
}

/// A token size that grows with Dynamic Type, as the text style it stands for does.
struct TokenFont: ViewModifier {
  @ScaledMetric private var size: CGFloat
  private let weight: Font.Weight
  private let display: Bool
  private let monospacedDigits: Bool

  init(_ base: CGFloat, relativeTo style: Font.TextStyle, weight: Font.Weight = .regular, display: Bool = false, monospacedDigits: Bool = false) {
    _size = ScaledMetric(wrappedValue: base, relativeTo: style)
    self.weight = weight
    self.display = display
    self.monospacedDigits = monospacedDigits
  }

  func body(content: Content) -> some View {
    let font = display ? DisplayFace.font(size) : Font.system(size: size, weight: weight)
    return content.font(monospacedDigits ? font.monospacedDigit() : font)
  }
}

extension View {
  func tokenFont(_ base: CGFloat, _ style: Font.TextStyle, weight: Font.Weight = .regular, display: Bool = false, digits: Bool = false) -> some View {
    modifier(TokenFont(base, relativeTo: style, weight: weight, display: display, monospacedDigits: digits))
  }
}

// MARK: - The size of a step

private struct OnboardingLargeKey: EnvironmentKey {
  static let defaultValue = false
}

extension EnvironmentValues {
  /// Every step's words and rows set a size up: the room above the sky's band is tall and the text
  /// is at its usual size. Chosen once for the whole flow, so the titles never jump between steps.
  var onboardingLarge: Bool {
    get { self[OnboardingLargeKey.self] }
    set { self[OnboardingLargeKey.self] = newValue }
  }
}

// MARK: - The title block

/// The headline in the display face at the left, one line under it: as Apple's setup screens set them.
struct TitleBlock: View {
  let title: String
  let line: String?
  let palette: OnboardingPalette
  let compact: Bool
  @Environment(\.onboardingLarge) private var large

  private var titleSize: CGFloat {
    if compact { return Theme.Size.title1 }
    return large ? Theme.Size.displayLarge : Theme.Size.display
  }

  private var lineSize: CGFloat {
    if compact { return Theme.Size.subhead }
    return large ? Theme.Size.title3 : Theme.Size.body
  }

  var body: some View {
    VStack(alignment: .leading, spacing: compact ? Theme.Space.sm : Theme.Space.md) {
      Text(title)
        .tokenFont(titleSize, .largeTitle, display: true)
        .foregroundColor(palette.text)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      if let line, !line.isEmpty {
        Text(line)
          .tokenFont(lineSize, .body)
          .foregroundColor(palette.secondary)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

// MARK: - A figure

/// A value set large, with its unit or label beside it on the same baseline ("8,353" "mi to Mecca").
/// `prominentUnit` sets the unit at the value's size, in the secondary colour ("Fajr" "5:45 AM").
struct FigureLine: View {
  let value: String
  let unit: String?
  let palette: OnboardingPalette
  let compact: Bool
  var prominentUnit = false
  @Environment(\.onboardingLarge) private var large

  private var big: CGFloat {
    if compact { return Theme.Size.title2 }
    return large ? Theme.Size.display : Theme.Size.title1
  }

  private var small: CGFloat {
    if compact { return Theme.Size.subhead }
    return large ? Theme.Size.title3 : Theme.Size.body
  }

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Theme.Space.sm) {
      Text(value)
        .tokenFont(big, .title, display: true, digits: true)
        .foregroundColor(palette.text)
      if let unit, !unit.isEmpty {
        Text(unit)
          .tokenFont(prominentUnit ? big : small, prominentUnit ? .title : .body, digits: true)
          .foregroundColor(palette.secondary)
      }
    }
    .lineLimit(1)
    .minimumScaleFactor(0.7)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

// MARK: - Buttons

/// The system's glass on iOS 26 (tinted for the main action), before it a flat capsule: the accent
/// for the main action, the dark material for the others. Reduce Transparency draws them solid.
private struct GlassCapsule: ViewModifier {
  let tint: Color?
  let fallback: Color
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

  func body(content: Content) -> some View {
    if reduceTransparency {
      content.background(Capsule().fill(fallback))
    } else if #available(iOS 26.0, *) {
#if compiler(>=6.2)
      if let tint {
        content.glassEffect(.regular.tint(tint).interactive(), in: Capsule())
      } else {
        content.glassEffect(.regular.interactive(), in: Capsule())
      }
#else
      legacy(content)
#endif
    } else {
      legacy(content)
    }
  }

  @ViewBuilder private func legacy(_ content: Content) -> some View {
    if let tint {
      content.background(Capsule().fill(tint))
    } else {
      content.background(.regularMaterial, in: Capsule())
    }
  }
}

/// The one main action, pinned at the foot: the words cross-fade in place as they change.
struct PrimaryButton: View {
  let label: String
  var loading = false
  let palette: OnboardingPalette
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      ZStack {
        Text(label)
          .tokenFont(Theme.Size.headline, .headline, weight: .semibold)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .opacity(loading ? 0 : 1)
          .id(label)
          .transition(.opacity)
        if loading {
          ProgressView().tint(palette.onAccent)
        }
      }
      .foregroundColor(palette.onAccent)
      .frame(maxWidth: .infinity, minHeight: Theme.Control.button)
      .padding(.horizontal, Theme.Space.xl)
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .modifier(GlassCapsule(tint: palette.accent, fallback: palette.accent))
    .disabled(loading)
    .accessibilityLabel(label)
  }
}

/// A second action, as clear glass over the sky: the words in the sky's full text colour, a full
/// 44 points tall across the width, so it reads and takes a tap over any sky.
struct SecondaryButton: View {
  let label: String
  let palette: OnboardingPalette
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(label)
        .tokenFont(Theme.Size.body, .body, weight: .semibold)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .foregroundColor(palette.text)
        .frame(maxWidth: .infinity, minHeight: Theme.Control.touch)
        .padding(.horizontal, Theme.Space.xl)
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .modifier(GlassCapsule(tint: nil, fallback: palette.veil))
    .environment(\.colorScheme, .dark)
  }
}

/// Words alone at the top right (Skip, Not now): semibold, in the sky's full text colour, 44 points.
struct TopTextButton: View {
  let label: String
  let hint: String
  let palette: OnboardingPalette
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(label)
        .tokenFont(Theme.Size.body, .body, weight: .semibold)
        .foregroundColor(palette.text)
        .lineLimit(1)
        .padding(.horizontal, Theme.Space.md)
        .frame(minWidth: Theme.Control.touch, minHeight: Theme.Control.touch)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityHint(hint)
  }
}

struct BackButton: View {
  let palette: OnboardingPalette
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "chevron.left")
        .tokenFont(Theme.Size.title3, .title3, weight: .semibold)
        .foregroundColor(palette.text)
        .frame(width: Theme.Control.touch, height: Theme.Control.touch)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Back")
  }
}

// MARK: - Choices

/// A choice on the sky: a filled surface, and a ring in the text colour round the one chosen.
struct SelectableSurface: ViewModifier {
  let selected: Bool
  let palette: OnboardingPalette
  var shape = RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)

  func body(content: Content) -> some View {
    content
      .background(shape.fill(palette.veil))
      .overlay(shape.strokeBorder(palette.text, lineWidth: selected ? Theme.Space.xxs : 0))
      .contentShape(shape)
  }
}

/// The light tick of a choice made: SwiftUI's on iOS 17, UIKit's before it. Nothing else buzzes.
struct SelectionTick<T: Equatable>: ViewModifier {
  let trigger: T

  func body(content: Content) -> some View {
    if #available(iOS 17.0, *) {
      content.sensoryFeedback(.selection, trigger: trigger)
    } else {
      content.onChange(of: trigger) { _ in
        UISelectionFeedbackGenerator().selectionChanged()
      }
    }
  }
}

extension View {
  func selectionTick<T: Equatable>(_ trigger: T) -> some View {
    modifier(SelectionTick(trigger: trigger))
  }
}

/// A waveform that moves while something plays (iOS 17), still before.
struct PlayingGlyph: View {
  let playing: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let image = Image(systemName: playing ? "waveform" : "play.circle.fill")
    if #available(iOS 17.0, *) {
      if playing && !reduceMotion {
        image.symbolEffect(.variableColor.iterative.dimInactiveLayers.reversing, options: .repeating)
      } else {
        image
      }
    } else {
      image
    }
  }
}

// MARK: - The notification preview

/// The app's icon, as a banner shows it; a symbol if the bundle won't give it up.
enum AppIconImage {
  static let image: UIImage? = {
    guard let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
          let primary = icons["CFBundlePrimaryIcon"] as? [String: Any],
          let files = primary["CFBundleIconFiles"] as? [String],
          let last = files.last else { return nil }
    return UIImage(named: last)
  }()
}

/// The kinds of notification the app sends, as lock screen banners on the sky: each as it would really
/// come today, coming in one after another, as many as fit in `room`. VoiceOver reads one summary.
struct BannerPreview: View {
  let samples: [OnboardingSample]
  let palette: OnboardingPalette
  var room: CGFloat = .infinity
  @State private var shown = 0
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.onboardingLarge) private var large

  private func icon(_ big: Bool) -> CGFloat { big ? Theme.Control.touch : Theme.Space.xxxl + Theme.Space.xs }
  private func inset(_ big: Bool) -> CGFloat { big ? Theme.Space.lg : Theme.Space.md }

  /// A banner's height: its icon and padding, and a line of text more than the icon.
  private func rowHeight(_ big: Bool) -> CGFloat {
    icon(big) + inset(big) * 2 + Theme.Space.lg
  }

  var body: some View {
    let list = samples.isEmpty ? [OnboardingSample(title: "Asr", body: "العصر", when: "now")] : samples
    let gap = Theme.Space.sm
    let wanted = min(4, list.count)
    // The banners a size up only when as many of them fit as at the usual size.
    let bigNeed = CGFloat(wanted) * (rowHeight(true) + gap) - gap
    let big = large && (!room.isFinite || room >= bigNeed)
    let rowH = rowHeight(big)
    let fit = room.isFinite ? max(1, Int((room + gap) / (rowH + gap))) : list.count
    let rows = Array(list.prefix(min(wanted, fit)).enumerated())
    VStack(spacing: gap) {
      ForEach(rows, id: \.offset) { i, s in
        banner(s, big: big)
          .opacity(i < shown ? 1 : 0)
          .offset(y: i < shown || reduceMotion ? 0 : Theme.Space.sm)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Notifications, for example: \(rows.map(\.element.title).joined(separator: ", ")).")
    .task(id: rows.count) {
      for k in 0...rows.count {
        if Task.isCancelled { break }
        await MainActor.run {
          withAnimation(reduceMotion ? nil : .easeOut(duration: 0.4)) { shown = k }
        }
        try? await Task.sleep(nanoseconds: (reduceMotion ? 0 : 350) * 1_000_000)
      }
    }
  }

  private func banner(_ s: OnboardingSample, big: Bool) -> some View {
    let side = icon(big)
    return HStack(alignment: .top, spacing: Theme.Space.md) {
      Group {
        if let image = AppIconImage.image {
          Image(uiImage: image).resizable().scaledToFill()
        } else {
          Image(systemName: "moon.stars.fill")
            .foregroundColor(palette.onAccent)
            .frame(width: side, height: side)
            .background(palette.accent)
        }
      }
      .frame(width: side, height: side)
      .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.sm, style: .continuous))

      VStack(alignment: .leading, spacing: Theme.Space.xxs) {
        HStack(alignment: .firstTextBaseline) {
          Text(s.title)
            .tokenFont(big ? Theme.Size.title3 : Theme.Size.headline, .headline, weight: .semibold)
            .foregroundColor(palette.text)
            .lineLimit(1)
          Spacer(minLength: Theme.Space.sm)
          Text(s.when)
            .tokenFont(big ? Theme.Size.footnote : Theme.Size.caption, .caption)
            .foregroundColor(palette.secondary)
            .lineLimit(1)
        }
        Text(s.body)
          .tokenFont(big ? Theme.Size.body : Theme.Size.subhead, .subheadline)
          .foregroundColor(palette.text)
          .lineLimit(2)
      }
    }
    .padding(inset(big))
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).fill(palette.veil))
  }
}

// MARK: - The greeting

/// Where the pen is along the line (0 left, 1 right) at `p` of the writing: across السلام from the
/// right, a breath at the gap, then across عليكم, each word at the same pace.
func penAt(_ p: CGFloat, wordBreak: CGFloat = 0.55, lift: CGFloat = 0.12) -> CGFloat {
  let first = 1 - wordBreak
  let moving = 1 - lift
  let t1 = first * moving
  if p <= t1 { return 1 - (p / t1) * first }
  if p <= t1 + lift { return wordBreak }
  return max(0, wordBreak * (1 - (p - t1 - lift) / (moving - t1)))
}

/// Reveals its content as filled ink from right to left behind a soft edge, as `progress` goes 0 to 1.
/// The mask's black and clear are alpha only: nothing of them is ever seen.
struct InkReveal: ViewModifier, Animatable {
  var progress: CGFloat
  var animatableData: CGFloat {
    get { progress }
    set { progress = newValue }
  }

  func body(content: Content) -> some View {
    content.mask(
      GeometryReader { g in
        let w = g.size.width
        let feather = w * 0.1
        HStack(spacing: 0) {
          LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
            .frame(width: feather)
          Rectangle().fill(Color.black)
            .frame(width: w + feather)
        }
        .frame(height: g.size.height)
        .offset(x: penAt(progress) * (w + feather) - feather)
      }
    )
  }
}

/// السَّلَامُ عَلَيْكُمْ in the mushaf's KFGQPC Hafs, written out once as the setup opens (about two
/// seconds, a breath between the words); at once under Reduce Motion.
struct Greeting: View {
  let width: CGFloat
  let color: Color
  @State private var progress: CGFloat = 0
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// As large as fills the width: the line is 4.8 ems across by the font's own advances.
  private var size: CGFloat { floor(width * 0.92 / 4.8) }

  var body: some View {
    Text("السَّلَامُ عَلَيْكُمْ")
      .font(.custom(Theme.Arabic.family, fixedSize: size))
      .foregroundColor(color)
      .lineLimit(1)
      .fixedSize()
      .frame(height: size * 1.9)
      .environment(\.layoutDirection, .rightToLeft)
      .modifier(InkReveal(progress: progress))
      .frame(maxWidth: .infinity)
      .accessibilityLabel("As Salamu Alaykum")
      .onAppear {
        if reduceMotion {
          progress = 1
        } else {
          withAnimation(.timingCurve(0.65, 0, 0.35, 1, duration: 2)) { progress = 1 }
        }
      }
  }
}

// MARK: - The App Store card

/// The app's icon from the file the app sends (assets/icon.png in the bundle), made small once; the
/// bundle's own icon if that can't be read.
enum StoreIcon {
  private static var cache: [String: UIImage] = [:]

  static func image(_ uri: String?, side: CGFloat) -> UIImage? {
    guard let uri, !uri.isEmpty else { return AppIconImage.image }
    // One made for each size asked for, so the larger card's icon is never an enlarged small one.
    let key = "\(uri)@\(Int(side))"
    if let hit = cache[key] { return hit }
    let filePath: String?
    if uri.hasPrefix("file://") {
      filePath = URL(string: uri)?.path
    } else if uri.hasPrefix("/") {
      filePath = uri
    } else {
      filePath = nil
    }
    guard let path = filePath, let full = UIImage(contentsOfFile: path) else { return AppIconImage.image }
    let px = side * UIScreen.main.scale
    let small = full.preparingThumbnail(of: CGSize(width: px, height: px)) ?? full
    cache[key] = small
    return small
  }
}

/// Five stars for a rating out of 5: whole, half or empty, as the App Store draws them.
struct RatingStars: View {
  let average: Double
  let color: Color
  var size: CGFloat = Theme.Size.caption

  var body: some View {
    HStack(spacing: Theme.Space.xxs) {
      ForEach(0..<5, id: \.self) { i in
        Image(systemName: symbol(i))
      }
    }
    .tokenFont(size, .caption)
    .foregroundColor(color)
  }

  private func symbol(_ i: Int) -> String {
    let left = average - Double(i)
    if left >= 0.75 { return "star.fill" }
    if left >= 0.25 { return "star.leadinghalf.filled" }
    return "star"
  }
}

/// The app as the App Store shows it: its icon, its name, and its average rating in stars (the count left out).
struct StoreCard: View {
  let average: Double
  let averageLabel: String
  /// Kept for the call site; not shown.
  let countLabel: String
  let iconURI: String?
  let palette: OnboardingPalette
  /// A size up: a larger icon, name and stars, for a tall screen.
  var large = false

  private var side: CGFloat { large ? Theme.Space.giant : Theme.Space.huge }

  var body: some View {
    HStack(spacing: large ? Theme.Space.lg : Theme.Space.md) {
      Group {
        if let image = StoreIcon.image(iconURI, side: side) {
          Image(uiImage: image).resizable().scaledToFill()
        } else {
          Image(systemName: "moon.stars.fill")
            .foregroundColor(palette.onAccent)
            .frame(width: side, height: side)
            .background(palette.accent)
        }
      }
      .frame(width: side, height: side)
      .clipShape(RoundedRectangle(cornerRadius: large ? Theme.Radius.lg : Theme.Radius.control, style: .continuous))

      VStack(alignment: .leading, spacing: large ? Theme.Space.xs : Theme.Space.xxs) {
        Text("MyDeen")
          .tokenFont(large ? Theme.Size.title3 : Theme.Size.headline, .headline, weight: .semibold)
          .foregroundColor(palette.text)
        HStack(spacing: Theme.Space.xs) {
          Text(averageLabel)
            .tokenFont(large ? Theme.Size.body : Theme.Size.subhead, .subheadline, weight: .semibold, digits: true)
            .foregroundColor(palette.text)
          RatingStars(average: average, color: palette.text, size: large ? Theme.Size.subhead : Theme.Size.caption)
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      }
      Spacer(minLength: 0)
    }
    .padding(large ? Theme.Space.lg : Theme.Space.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).fill(palette.veil))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("MyDeen on the App Store, rated \(averageLabel) out of 5")
  }
}
