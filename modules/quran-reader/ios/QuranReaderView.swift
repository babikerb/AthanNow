import ExpoModulesCore
import CoreText
import SwiftUI
import UIKit

final class QuranReaderProps: ExpoSwiftUI.ViewProps {
  /// The page to show; applied whenever `pageNonce` changes (and on first show).
  @Field var page: Int = 1
  @Field var pageNonce: Int = 0
  @Field var dark: Bool = false
  /// While audio plays: words from `from` up to `cur` are recited, `cur` is under the glass.
  @Field var highlighting: Bool = false
  @Field var curSurah: Int = 0
  @Field var curAyah: Int = 0
  @Field var curWord: Int = 0
  /// The surah whose Bismillah is being recited, before its first ayah; 0 otherwise.
  @Field var bismillahSurah: Int = 0
  @Field var fromSurah: Int = 0
  @Field var fromAyah: Int = 0
  @Field var fromWord: Int = 0
  /// Zoomed in, keep the recited word in view.
  @Field var follow: Bool = true
  /// Following a recitation from the microphone: words marked as missed (1), changed (2) or not sure
  /// (3), each as `MushafWord.order * 10 + kind`.
  @Field var marks: [Int] = []
  /// Reciting from memory: words not yet recited (after `cur`, from `from` on) are left blank, each
  /// shown as it's recited; marks still show on the words missed or changed.
  @Field var hideAhead: Bool = false
  /// Following the reader's own recitation: a thread in the margin from where they began, down the
  /// lines they've recited, a notch on it at each mistake.
  @Field var thread: Bool = false
  /// Following has stopped: the place it reached shows as an end marker, not a lozenge.
  @Field var ended: Bool = false
  @Field var topInset: Double = 0
  @Field var bottomInset: Double = 0
  /// The safe area at the sides (the notch and rounded corners in landscape).
  @Field var sideInset: Double = 0
  /// The reader's controls are over the page: its own running head and number step aside for them.
  @Field var chromeShown: Bool = false
  /// English surah names for the menus, Al-Fatihah first.
  @Field var surahTitles: [String] = []
  @Field var bookmarkedPages: [Int] = []
  /// This build can follow a recitation from the microphone: the ayah sheet offers to recite from it.
  @Field var canRecite: Bool = false
  /// Ayahs being explained (the Meaning sheet), from and to as surah * 1000 + ayah: a soft tint.
  @Field var focusFrom: Int = 0
  @Field var focusTo: Int = 0
  /// An ayah to point out (surah * 1000 + ayah): boxed in grey for a few seconds when `flashNonce`
  /// changes, so it's easy to spot on the page it was opened at.
  @Field var flashAyah: Int = 0
  /// Tajweed colouring, in the palette that suits the page colour.
  @Field var tajweed: Bool = false
  @Field var flashNonce: Int = 0
  /// A still snapshot of the page's opening lines (the home screen's Continue card): no gestures or menus.
  @Field var preview: Bool = false
  /// The whole page, small, as a thumbnail (with `preview`): every line fitted into the frame.
  @Field var thumbnail: Bool = false
  /// "mushaf" (the printed page, pinch to zoom), "translation" (each ayah with its meaning under it)
  /// or "words" (each word with its meaning under it).
  @Field var view: String = "mushaf"
  /// "night", "charcoal", "sepia" or "paper"; empty follows `dark`.
  @Field var pageColor: String = ""
  /// "standard", "soft" or "warm".
  @Field var textTone: String = "standard"
  /// The flowing text's size (zoomed in, translation, words), 1 being the page's own.
  @Field var textScale: Double = 1.6
  @Field var showTranslit: Bool = false
  /// The app's own colours, as #RRGGBB: the page follows the app's appearance and its accent.
  /// When set, they take the place of `pageColor`.
  @Field var backgroundHex: String = ""
  @Field var inkHex: String = ""
  @Field var accentHex: String = ""
  /// Recited words; the accent is the highlight on the word being recited.
  @Field var recitedHex: String = ""
  /// The app's sheet colours, for the held ayah's sheet: "bg,surface1,surface2,text,textSecondary,glyphQuiet,hairline".
  @Field var sheetColors: String = ""
  var onTextScale = EventDispatcher()
  var onPageChange = EventDispatcher()
  var onTap = EventDispatcher()
  var onAction = EventDispatcher()
  var onZoomChange = EventDispatcher()
}

struct ReaderTheme {
  let dark: Bool
  let background: Color
  let ink: Color
  let quiet: Color
  let recited: Color
  /// The surah band: its lines, its fill, and its ornament.
  let frame: Color
  let band: Color
  let ornament: Color
  /// The highlight on the word being recited; the recited colour unless set.
  var highlightColor: Color? = nil
  var highlight: Color { highlightColor ?? recited }
  /// Quieter text in the page's ink (page numbers, notes, a meaning under its word): the share of ink
  /// design/tokens.json checks on every page (palette.reader.ink). Full ink with Increase Contrast.
  var secondary: Color { UIAccessibility.isDarkerSystemColorsEnabled ? ink : ink.opacity(Theme.Reader.secondary) }
  var tertiary: Color { UIAccessibility.isDarkerSystemColorsEnabled ? ink : ink.opacity(Theme.Reader.tertiary) }

  static func make(dark: Bool) -> ReaderTheme {
    make(color: dark ? "night" : "paper", tone: "standard")
  }

  /// The app's own colours: its background and text, and its accent for what's recited. The surah band
  /// and quieter text are drawn from the text colour.
  static func app(background: String, ink: String, accent: String, recited: String, dark: Bool) -> ReaderTheme {
    let inkColor = Color(hexString: ink)
    let accentColor = Color(hexString: accent)
    return ReaderTheme(dark: dark, background: Color(hexString: background), ink: inkColor, quiet: inkColor.opacity(0.38),
                       recited: recited.isEmpty ? accentColor : Color(hexString: recited),
                       frame: inkColor.opacity(0.3), band: inkColor.opacity(dark ? 0.07 : 0.05), ornament: inkColor.opacity(0.45),
                       highlightColor: accentColor)
  }

  /// A page colour and a text tone. Night and Charcoal are dark; Sepia and Paper are light. The colours
  /// are palette.reader.pages in design/tokens.json (Theme.Reader).
  static func make(color: String, tone: String) -> ReaderTheme {
    let page: Theme.Reader.ReaderPage
    switch color {
    case "night": page = Theme.Reader.night
    case "charcoal": page = Theme.Reader.charcoal
    case "sepia": page = Theme.Reader.sepia
    default: page = Theme.Reader.paper
    }
    return ReaderTheme(dark: page.dark, background: page.background, ink: page.ink(tone), quiet: page.quiet, recited: page.recited,
                       frame: page.frame, band: page.band, ornament: page.ornament)
  }
}

extension Color {
  /// "#RRGGBB" or "#RRGGBBAA"; clear if it can't be read.
  init(hexString: String) {
    var text = hexString.trimmingCharacters(in: .whitespaces)
    if text.hasPrefix("#") { text.removeFirst() }
    let value = UInt64(text, radix: 16) ?? 0
    if text.count == 8 {
      self.init(.sRGB, red: Double((value >> 24) & 0xFF) / 255, green: Double((value >> 16) & 0xFF) / 255, blue: Double((value >> 8) & 0xFF) / 255, opacity: Double(value & 0xFF) / 255)
    } else {
      self.init(.sRGB, red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255, opacity: text.count == 6 ? 1 : 0)
    }
  }

  init(hex: UInt32) {
    self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
  }
}

/// What every word needs to draw itself and its menu.
struct ReaderContext {
  let theme: ReaderTheme
  let playing: Bool
  let current: Int
  let from: Int
  /// The page the recited ayah is on: only that page shows what's recited and what's to come.
  let currentPage: Int
  /// The recited ayah (`ayahKey`), and whether the recording's timing goes down to the word. Without
  /// it the whole ayah is lit while it's recited.
  let currentAyah: Int
  let wordLevel: Bool
  /// The surah whose Bismillah is being recited (before ayah 1); 0 otherwise.
  let bismillah: Int
  /// Ayahs being explained, as `ayahKey`s; 0 for none.
  let focusFrom: Int
  let focusTo: Int

  func inFocus(_ word: MushafWord) -> Bool {
    focusFrom > 0 && word.ayahKey >= focusFrom && word.ayahKey <= focusTo
  }
  let ns: Namespace.ID
  let titles: [String]
  let bookmarked: Set<Int>
  let interactive: Bool
  let act: (String, MushafWord, Int) -> Void
  /// Tajweed colouring on: the printed page's words in their tajweed colours.
  var tajweed: Bool = false
  /// The ayah being pressed (a grey band shows round it until the menu opens); 0 for none.
  var pressed: Int = 0
  var press: (Int) -> Void = { _ in }
  /// Held long enough: the ayah's sheet opens (its word, and the page it's on).
  var hold: (MushafWord, Int) -> Void = { _, _ in }

  /// Words marked while following a recitation: `MushafWord.order` to 1 missed, 2 changed, 3 not sure.
  var marks: [Int: Int] = [:]
  /// Reciting from memory: the words still to come are blank.
  var hideAhead: Bool = false
  /// Following the reader's own recitation: where it began is marked.
  var thread: Bool = false
  /// Following has stopped: where it reached is marked as its end, and there's no lozenge.
  var ended: Bool = false

  /// The markers a word carries: 1 where the recitation began, 2 where it ended (once stopped).
  func threadKinds(_ word: MushafWord) -> [Int] {
    guard thread, playing, bismillah == 0, word.order >= from else { return [] }
    var kinds: [Int] = []
    // Where it began, once a word has been said (not while waiting for the first).
    if word.order == from && current >= from { kinds.append(1) }
    if ended && word.place == current && word.order > from { kinds.append(2) }
    return kinds
  }

  /// A word not yet recited, while reciting from memory: kept in its place, but not drawn. A word
  /// marked (missed, changed, peeked at) shows. Only words hide: the ayah end markers stay, as do the
  /// surah headers and the Bismillah, so the page keeps its shape and the reciter their place.
  func isHidden(_ word: MushafWord) -> Bool {
    hideAhead && playing && word.word > 0 && word.place > current && word.order >= from && marks[word.order] == nil
  }

  /// The colour of a word's mark, if it has one.
  func markColor(_ word: MushafWord) -> Color? {
    switch marks[word.order] {
    case 1, 2: return theme.dark ? Theme.Reader.mistakeDark : Theme.Reader.mistakeLight
    case 3: return theme.dark ? Theme.Reader.unsureDark : Theme.Reader.unsureLight
    default: return nil
    }
  }

  /// Whether this word is the one being recited (or, without word timing, in the ayah being recited).
  /// On an ayah's last word, its end marker is lit with it.
  func isCurrent(_ word: MushafWord) -> Bool {
    playing && !ended && bismillah == 0 && wordLevel && word.place == current
  }

  func title(_ surah: Int) -> String {
    surah >= 1 && surah <= titles.count ? titles[surah - 1] : "Surah \(surah)"
  }
}

/// The current word's bubble: Liquid Glass on iOS 26, frosted material before it.
struct GlassBubble: View {
  let dark: Bool

  var body: some View {
    if #available(iOS 26.0, *) {
#if compiler(>=6.2)
      Capsule().fill(Color.white.opacity(0.001)).glassEffect(.regular, in: Capsule())
#else
      fallback
#endif
    } else {
      fallback
    }
  }

  private var fallback: some View {
    Capsule()
      .fill(.ultraThinMaterial)
      .overlay(Capsule().stroke(Color.white.opacity(dark ? 0.18 : 0.7), lineWidth: 0.6))
  }
}

extension View {
  /// Held: the whole ayah is boxed in grey at once, and stays boxed while its sheet is open. On its words,
  /// and on what's under them in the other layouts (a word's meaning, the ayah's translation).
  func holdsAyah(_ word: MushafWord, page: Int, ctx: ReaderContext) -> some View {
    onLongPressGesture(minimumDuration: 0.45, maximumDistance: 12, perform: {
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      ctx.hold(word, page)
    }, onPressingChanged: { pressing in
      // Boxed only once the finger has stayed a moment (a hold), never on a tap.
      if pressing {
        let key = word.ayahKey
        PressTimer.shared.start(after: 0.22) { ctx.press(key) }
      } else {
        PressTimer.shared.cancel()
        ctx.press(0)
      }
    })
  }
}

extension View {
  /// VoiceOver on a printed line: the words' own Arabic text (never the page font's glyphs), then where
  /// they are ("Surah Al-Baqarah, ayah 2"), and the held ayah's options as an action, as a long press.
  func readsAsLine(_ words: [MushafWord], page: Int, ctx: ReaderContext) -> some View {
    let spoken = words.filter { $0.word > 0 }
    let text = spoken.map { $0.text }.joined(separator: " ")
    let held = spoken.first ?? words.first
    var place = ""
    if let first = words.first, let last = words.last {
      let name = MushafStore.shared.name(first.surah)
      place = first.ayahKey == last.ayahKey || first.surah != last.surah
        ? "Surah \(name), ayah \(first.ayah)"
        : "Surah \(name), ayahs \(first.ayah) to \(last.ayah)"
    }
    let label = text.isEmpty ? place : (place.isEmpty ? text : "\(text). \(place)")
    return self
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label)
      .accessibilityAction(named: "Ayah options") {
        if ctx.interactive, let w = held { ctx.hold(w, page) }
      }
  }
}

struct WordView: View {
  let word: MushafWord
  let page: Int
  let size: CGFloat
  let ctx: ReaderContext
  /// The page's QCF V2 font (the word's glyph), or KFGQPC Hafs (the word's text).
  var font: String = MushafFont.name
  var useGlyph: Bool = false
  /// Where this layout has room for a recitation's Start and End tags.
  @Environment(\.markerPlace) private var markerPlace

  var body: some View {
    if ctx.interactive {
      label
        .anchorPreference(key: PressRectsKey.self, value: .bounds) { ctx.pressed == word.ayahKey ? [$0] : [] }
        .holdsAyah(word, page: page, ctx: ctx)
    } else {
      label
    }
  }

  /// The word's font: in tajweed colours where they're on and loaded, else the page font as drawn.
  /// The coloured page font always: with tajweed on in its rule colours, off with the rules in ink and
  /// only the ayah markers in colour. The plain font until it has loaded.
  private var wordFont: Font {
    if useGlyph,
       let colour = PageFonts.shared.tajweedFont(page, size: size, dark: ctx.theme.dark, ink: UIColor(ctx.theme.ink), rulesInInk: !ctx.tajweed) {
      return colour
    }
    return .custom(font, size: size)
  }

  private var label: some View {
    let isCurrent = ctx.isCurrent(word)
    let mark = ctx.markColor(word)
    return Text(useGlyph ? word.glyph : word.text)
      .font(wordFont)
      // VoiceOver reads the word's own Arabic, never the page font's glyph; an end marker, its number.
      .accessibilityLabel(word.word > 0 ? word.text : "Ayah \(word.ayah)")
      // The page stays in its own ink while it's recited, what's to come too: only the highlight moves.
      .foregroundColor(mark ?? ctx.theme.ink)
      .opacity(ctx.isHidden(word) ? 0 : 1)
      .fixedSize()
      // A missed or changed word (or one not sure of) while following: reported to the page, which
      // draws a soft band of its colour, one across words marked alike side by side. It shows in
      // tajweed colours too, where the word keeps its own.
      .anchorPreference(key: MarkKey.self, value: .bounds) { a in
        // Still to come, reciting from memory: a ruled line where it goes.
        if ctx.isHidden(word) { return [MarkSpot(anchor: a, order: word.order, mistake: false, size: size, blank: true)] }
        guard !isCurrent, mark != nil, let m = ctx.marks[word.order] else { return [] }
        return [MarkSpot(anchor: a, order: word.order, mistake: m != 3, size: size)]
      }
      // Being explained in the Meaning sheet: reported to the page, which draws one band per line.
      .anchorPreference(key: FocusRectsKey.self, value: .bounds) { ctx.inFocus(word) ? [$0] : [] }
      // Being recited: reported to the page, which draws one lozenge that glides from word to word (a
      // lozenge per word faded out on one and in on the next). The height of the writing rather than
      // the glyph's whole box, whose marks above and below made a short word a disc.
      .anchorPreference(key: HighlightKey.self, value: .bounds) {
        isCurrent ? [HighlightSpot(anchor: $0, padX: size * 0.18, height: size * 1.15, padY: 0, radius: size * 0.42)] : []
      }
      // Following the reader's own recitation: the word it began on, and the one it ended on.
      .anchorPreference(key: ThreadKey.self, value: .bounds) { a in
        ctx.threadKinds(word).map { ThreadSpot(anchor: a, kind: $0, size: size, place: markerPlace) }
      }
  }
}

/// One glyph of a font as a shape: its outline, scaled to the rect's width and centred in it.
struct GlyphShape: Shape {
  let font: String
  let character: UInt32
  /// Widened by this much: 1 keeps its proportions.
  var stretch: CGFloat = 1

  func path(in rect: CGRect) -> Path {
    let ct = CTFontCreateWithName(font as CFString, 1000, nil)
    var chars = [UniChar](String(UnicodeScalar(character).map(Character.init) ?? " ").utf16)
    var glyphs = [CGGlyph](repeating: 0, count: chars.count)
    guard CTFontGetGlyphsForCharacters(ct, &chars, &glyphs, chars.count), let outline = CTFontCreatePathForGlyph(ct, glyphs[0], nil) else { return Path() }
    let box = outline.boundingBoxOfPath
    guard box.width > 0, box.height > 0 else { return Path() }
    let scale = min(rect.width / (box.width * stretch), rect.height / box.height)
    // Glyph space runs upward; flip it, scale it, and centre it.
    var t = CGAffineTransform(translationX: rect.midX, y: rect.midY)
      .scaledBy(x: scale * stretch, y: -scale)
      .translatedBy(x: -box.midX, y: -box.midY)
    return Path(outline.copy(using: &t) ?? outline)
  }
}

/// A surah's opening header, as the printed mushaf draws it: an arabesque frame with a medallion
/// either side and a cartouche at its middle (the Quranic Universal Library common font's header
/// glyph), drawn in fine line, the surah's name in calligraphy in the cartouche (its surah name font
/// v2), its number in the right medallion and its place in the order of revelation in the left.
struct SurahHeader: View {
  let surah: Int
  let size: CGFloat
  let theme: ReaderTheme
  /// The width it spans, and the most height it may take (a printed page's line).
  let width: CGFloat
  let maxHeight: CGFloat

  /// The frame's width to its height.
  private static let aspect: CGFloat = 8240 / 1016

  var body: some View {
    if surah >= 1 && surah <= 114 { header } else {
      // An empty line in the printed grid (under Al-Fatihah's header, where a Bismillah would be).
      Color.clear.frame(width: width, height: maxHeight.isFinite ? maxHeight : 0)
    }
  }

  @ViewBuilder private var header: some View {
    // As the printed v4 mushaf heads a surah (and as the Quranic Universal Library draws it): the
    // classic ornament in the page's ink straight on the page, its rings left empty, the surah's name
    // in the middle.
    let w = width
    let h = w / SurahHeader.aspect
    let ink = theme.ink
    ZStack {
      GlyphShape(font: MushafFont.common, character: 0xE000)
        .fill(ink)
      GlyphShape(font: MushafFont.surahName, character: UInt32(0xE000 + surah), stretch: 1.3)
        .fill(ink)
        .frame(width: w * 0.36, height: h * 0.5)
    }
    .frame(width: w, height: h)
    // A printed line's height on the page; its own height where it flows.
    .frame(width: width, height: maxHeight.isFinite ? maxHeight : h * 1.08)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Surah \(MushafStore.shared.name(surah))")
    .accessibilityAddTraits(.isHeader)
  }
}

/// A surah's Bismillah as the printed page draws it, the long calligraphic line (the Quranic Universal
/// Library common font's U+FDFD), as wide as the line allows within its height. While it's recited it
/// carries the recitation's highlight over the whole line: the soft pill where the timing goes by the
/// word, the recited colour otherwise.
struct BismillahLine: View {
  let surah: Int
  let size: CGFloat
  let ctx: ReaderContext
  /// The width of the line, and the most height the Bismillah may take.
  let width: CGFloat
  let maxHeight: CGFloat

  // The glyph is 6.41 times as wide as its size, and 0.85 times as tall.
  private static let aspect: CGFloat = 6.41
  private static let height: CGFloat = 0.85

  var body: some View {
    let reciting = ctx.playing && ctx.bismillah == surah
    let color = ctx.theme.ink
    let fontSize = min(width * 0.96 / BismillahLine.aspect, maxHeight / BismillahLine.height)
    Text("\u{FDFD}")
      .font(.custom(MushafFont.common, size: fontSize))
      .foregroundColor(color)
      .fixedSize()
      .anchorPreference(key: HighlightKey.self, value: .bounds) {
        reciting && ctx.wordLevel ? [HighlightSpot(anchor: $0, padX: fontSize * 0.25, height: 0, padY: fontSize * 0.05, radius: -1)] : []
      }
      .frame(width: width)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Bismillah")
  }
}

/// One printed page: its 15 lines (8 on the first two). With the page's QCF V2 font it is the
/// printed Madani page; until that font has downloaded, the same lines in KFGQPC Hafs.
struct PageView: View {
  let page: MushafPage
  let size: CGFloat
  let width: CGFloat
  let lineHeight: CGFloat
  let ctx: ReaderContext
  var qcf: PageFonts.Metrics? = nil
  /// This page's tajweed font has loaded (so it redraws in colour when it arrives).
  var tajweedReady = false
  /// The page's font is still on its way: a quiet spinner in the page's place, never the plain face
  /// first and the printed page after.
  var waiting = false
  /// At most this many lines (the preview shows only whole lines).
  var maxLines: Int? = nil
  /// Lines skipped from the top (the preview starts at a surah that begins low on its page).
  var fromLine: Int = 0

  private var shown: ArraySlice<(line: MushafLine, index: Int)> {
    let all = rows.dropFirst(fromLine)
    return all.prefix(maxLines ?? all.count)
  }

  /// A surah's header never shorter than its cartouche, so the line above can't run into it.
  private func rowHeight(_ line: MushafLine) -> CGFloat {
    if case .header(let s) = line, s >= 1 { return max(lineHeight, width / (8240 / 1016) + 6) }
    return lineHeight
  }

  /// Each line, with its index among the page's word lines (-1 for headers and Bismillahs).
  private var rows: [(line: MushafLine, index: Int)] {
    var n = -1
    return page.lines.map { (line: MushafLine) -> (line: MushafLine, index: Int) in
      if case .words = line {
        n += 1
        return (line: line, index: n)
      }
      return (line: line, index: -1)
    }
  }

  /// The QCF size that brings the widest line to the full width, kept within the line's height.
  private var qcfSize: CGFloat {
    guard let q = qcf else { return size }
    // As printed: the text as large as the width allows, the words close together; the line's height
    // only limits it on a screen too short for it.
    return min(width * 0.99 / max(q.widest, 1) * 100, lineHeight * 0.95)
  }

  var body: some View {
    // While the page's own printed font comes, skeleton lines on the page's own lines (never the plain
    // Hafs face first); the printed page fades in over them. Only a font that can't be had (offline, a
    // failed download) leaves the words in the mushaf's Hafs face.
    ZStack {
      if qcf == nil && waiting {
        PageSkeleton(page: page, width: width, rows: shown.map { (line: $0.line, height: rowHeight($0.line)) }, theme: ctx.theme)
          .transition(.opacity)
      } else {
        VStack(spacing: 0) {
          ForEach(Array(shown.enumerated()), id: \.offset) { _, row in
            lineView(row.line, row.index)
              .frame(width: width, height: rowHeight(row.line))
          }
        }
        .id(qcf != nil)
        .transition(.opacity)
      }
    }
    .animation(.easeInOut(duration: 0.25), value: qcf != nil)
    .animation(.easeInOut(duration: 0.25), value: waiting)
  }

  @ViewBuilder
  private func lineView(_ line: MushafLine, _ index: Int) -> some View {
    switch line {
    case .header(let surah):
      SurahHeader(surah: surah, size: size, theme: ctx.theme, width: width, maxHeight: lineHeight)
    case .bismillah(let s):
      BismillahLine(surah: s, size: size, ctx: ctx, width: width, maxHeight: lineHeight * 0.55)
    case .words(let words, let em):
      if let q = qcf, index >= 0, index < q.lines.count {
        // The printed page: the V4 glyphs are cut so a full line's words fill it, with only a hair
        // added between them. A line that falls clearly short (the opening pages, and a surah's last
        // line, as in Al-Falaq and An-Nas) sits in the middle, as printed.
        let qs = qcfSize
        let natural = q.lines[index] * qs / 100
        JustifiedLine(gap: 0, justify: page.number > 2 && natural > width * 0.82) {
          ForEach(words, id: \.order) { word in
            WordView(word: word, page: page.number, size: qs, ctx: ctx, font: q.name, useGlyph: true).id(word.order)
          }
        }
        .frame(width: width)
        .readsAsLine(words, page: page.number, ctx: ctx)
      } else {
        let gap = size * 0.25
        let natural = CGFloat(em) * size + gap * CGFloat(max(0, words.count - 1))
        let squeeze = natural > width ? width / natural : 1
        JustifiedLine(gap: gap, justify: natural > width * 0.72) {
          ForEach(words, id: \.order) { word in
            WordView(word: word, page: page.number, size: size * squeeze, ctx: ctx)
          }
        }
        .frame(width: width)
        .readsAsLine(words, page: page.number, ctx: ctx)
      }
    }
  }
}

extension PageView: Equatable {
  /// The same page drawn the same way: true unless what it shows has changed. The highlight's
  /// position only matters to the page it's on (or was on), so the others skip redrawing as it moves.
  static func == (a: PageView, b: PageView) -> Bool {
    guard a.page.number == b.page.number, a.size == b.size, a.width == b.width, a.lineHeight == b.lineHeight,
          a.qcf?.name == b.qcf?.name, a.ctx.theme.background == b.ctx.theme.background, a.ctx.theme.ink == b.ctx.theme.ink,
          a.ctx.theme.dark == b.ctx.theme.dark, a.ctx.focusFrom == b.ctx.focusFrom, a.ctx.focusTo == b.ctx.focusTo,
          a.ctx.pressed == b.ctx.pressed, a.ctx.interactive == b.ctx.interactive, a.ctx.tajweed == b.ctx.tajweed,
          a.tajweedReady == b.tajweedReady, a.waiting == b.waiting, a.maxLines == b.maxLines, a.fromLine == b.fromLine,
          a.ctx.marks == b.ctx.marks, a.ctx.hideAhead == b.ctx.hideAhead, a.ctx.thread == b.ctx.thread, a.ctx.ended == b.ctx.ended else { return false }
    let n = a.page.number
    // Reciting from memory, every page has words to hide or show (the next page waits blank).
    guard a.ctx.hideAhead || a.ctx.currentPage == n || b.ctx.currentPage == n else { return true }
    return a.ctx.playing == b.ctx.playing && a.ctx.current == b.ctx.current && a.ctx.from == b.ctx.from
      && a.ctx.currentAyah == b.ctx.currentAyah && a.ctx.wordLevel == b.ctx.wordLevel && a.ctx.bismillah == b.ctx.bismillah
  }
}

/// A page zoomed in: its words flowing into centred lines, its headers between them. In the page's
/// own QCF V2 font when it's there, larger; otherwise KFGQPC Hafs.
struct FlowPage: View {
  let page: MushafPage
  let size: CGFloat
  let width: CGFloat
  let ctx: ReaderContext
  var qcf: PageFonts.Metrics? = nil
  /// The QCF size for this zoom (the page's own size, times the zoom).
  var qcfSize: CGFloat = 0

  private enum Block {
    case header(Int)
    case bismillah(Int)
    case words([MushafWord])
  }

  private var blocks: [Block] {
    var out: [Block] = []
    var run: [MushafWord] = []
    for line in page.lines {
      switch line {
      case .header(let s):
        if !run.isEmpty { out.append(.words(run)); run = [] }
        out.append(.header(s))
      case .bismillah(let s):
        if !run.isEmpty { out.append(.words(run)); run = [] }
        out.append(.bismillah(s))
      case .words(let words, _):
        run.append(contentsOf: words)
      }
    }
    if !run.isEmpty { out.append(.words(run)) }
    return out
  }

  var body: some View {
    VStack(spacing: size * 0.5) {
      ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
        switch block {
        case .header(let s):
          SurahHeader(surah: s, size: size * 0.8, theme: ctx.theme, width: width, maxHeight: .infinity)
        case .bismillah(let s):
          BismillahLine(surah: s, size: size * 0.8, ctx: ctx, width: width, maxHeight: (qcf != nil && qcfSize > 0 ? qcfSize : size) * 1.1)
        case .words(let words):
          if let q = qcf, qcfSize > 0 {
            FlowingLines(gap: qcfSize * 0.12, lineHeight: qcfSize * 1.75) {
              ForEach(words, id: \.order) { word in
                WordView(word: word, page: page.number, size: qcfSize, ctx: ctx, font: q.name, useGlyph: true).id(word.order)
                  .layoutValue(key: KeepWithPrevious.self, value: word.word == 0)
              }
            }
            .frame(width: width)
            .environment(\.markerPlace, MarkerPlace(pitch: qcfSize * 1.75))
          } else {
            FlowingLines(gap: size * 0.3, lineHeight: size * 2.05) {
              ForEach(words, id: \.order) { word in
                WordView(word: word, page: page.number, size: size, ctx: ctx).id(word.order)
                  .layoutValue(key: KeepWithPrevious.self, value: word.word == 0)
              }
            }
            .frame(width: width)
            .environment(\.markerPlace, MarkerPlace(pitch: size * 2.05))
          }
        }
      }
    }
  }
}

/// Translation: each ayah in large flowing text (the page's own font), its meaning beneath, and a way
/// into its commentary; surah openings between, as on the page.
struct TranslationPage: View {
  let page: MushafPage
  let size: CGFloat
  let width: CGFloat
  let zoom: CGFloat
  let ctx: ReaderContext
  var qcf: PageFonts.Metrics? = nil
  var qcfSize: CGFloat = 0

  var body: some View {
    let meaningSize = min(16 * max(1, zoom * 0.62), 24)
    let blocks = page.blocks
    VStack(spacing: size * 0.6) {
      ForEach(Array(blocks.enumerated()), id: \.offset) { i, block in
        switch block {
        case .header(let s):
          SurahHeader(surah: s, size: size * 0.8, theme: ctx.theme, width: width, maxHeight: .infinity)
        case .bismillah(let s):
          BismillahLine(surah: s, size: size * 0.8, ctx: ctx, width: width, maxHeight: (qcf != nil && qcfSize > 0 ? qcfSize : size) * 1.1)
        case .ayah(let key, let words):
          VStack(spacing: Theme.Space.md) {
            if let q = qcf, qcfSize > 0 {
              FlowingLines(gap: qcfSize * 0.12, lineHeight: qcfSize * 1.75) {
                ForEach(words, id: \.order) { word in
                  WordView(word: word, page: page.number, size: qcfSize, ctx: ctx, font: q.name, useGlyph: true).id(word.order)
                  .layoutValue(key: KeepWithPrevious.self, value: word.word == 0)
                }
              }
              .frame(width: width)
              .environment(\.markerPlace, MarkerPlace(pitch: qcfSize * 1.75))
              .readsAsLine(words, page: page.number, ctx: ctx)
            } else {
              FlowingLines(gap: size * 0.3, lineHeight: size * 2.05) {
                ForEach(words, id: \.order) { word in
                  WordView(word: word, page: page.number, size: size, ctx: ctx).id(word.order)
                  .layoutValue(key: KeepWithPrevious.self, value: word.word == 0)
                }
              }
              .frame(width: width)
              .environment(\.markerPlace, MarkerPlace(pitch: size * 2.05))
            }
            Text(MushafStore.shared.translation(key / 1000, key % 1000))
              .font(.system(size: meaningSize))
              .lineSpacing(Theme.Space.xs)
              .foregroundColor(ctx.theme.secondary)
              .fixedSize(horizontal: false, vertical: true)
              .frame(width: width, alignment: .leading)
              .contentShape(Rectangle())
              .modifier(HoldsFirst(words: words, page: page.number, ctx: ctx))
              // Reciting from memory, the meaning waits for the ayah to be recited.
              .opacity(words.last(where: { $0.word > 0 }).map { ctx.isHidden($0) } == true ? 0 : 1)
            if let first = words.first {
              Button {
                ctx.act("meaning", first, page.number)
              } label: {
                Text("Meaning")
                  .font(.footnote.weight(.semibold))
                  .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                  .foregroundColor(ctx.theme.recited)
                  // Larger to touch than it looks.
                  .contentShape(Rectangle().inset(by: -Theme.Space.lg))
              }
              .buttonStyle(.plain)
              .frame(width: width, alignment: .leading)
            }
            // Between ayahs only: a page ends with its own line.
            if i < blocks.count - 1 {
              Rectangle().fill(ctx.theme.frame.opacity(0.35)).frame(width: width, height: 0.5).padding(.top, Theme.Space.sm)
            }
          }
          .frame(width: width)
        }
      }
    }
  }
}

/// The translation under an ayah is held as its words are.
private struct HoldsFirst: ViewModifier {
  let words: [MushafWord]
  let page: Int
  let ctx: ReaderContext

  func body(content: Content) -> some View {
    if ctx.interactive, let first = words.first {
      content.holdsAyah(first, page: page, ctx: ctx)
    } else {
      content
    }
  }
}

/// Where a page ends in the scrolling layouts: its number between two hairlines. In landscape, where no
/// number stays at the screen's foot, it carries the tajweed key too.
struct PageBreak: View {
  let number: Int
  let width: CGFloat
  let theme: ReaderTheme
  let tajweed: Bool
  let onKey: () -> Void

  private var line: some View {
    Rectangle().fill(theme.frame.opacity(0.35)).frame(height: 0.5)
  }

  var body: some View {
    HStack(spacing: Theme.Space.lg) {
      line
      PageNumber(number: number, theme: theme, tajweed: tajweed, onKey: onKey)
      line
    }
    .frame(width: width)
    .padding(.vertical, Theme.Space.sm)
  }
}

/// Word by word: every word with its English meaning (and, if chosen, its transliteration) beneath it,
/// flowing right to left into centred lines.
struct WordsPage: View {
  let page: MushafPage
  let size: CGFloat
  let width: CGFloat
  let zoom: CGFloat
  let ctx: ReaderContext
  var qcf: PageFonts.Metrics? = nil
  var qcfSize: CGFloat = 0
  var translit: Bool = false

  var body: some View {
    let glyphSize = qcf != nil && qcfSize > 0 ? qcfSize : size
    let gloss = min(12 * max(1, zoom * 0.55), 18)
    VStack(spacing: size * 0.6) {
      ForEach(Array(page.blocks.enumerated()), id: \.offset) { _, block in
        switch block {
        case .header(let s):
          SurahHeader(surah: s, size: size * 0.8, theme: ctx.theme, width: width, maxHeight: .infinity)
        case .bismillah(let s):
          BismillahLine(surah: s, size: size * 0.8, ctx: ctx, width: width, maxHeight: (qcf != nil && qcfSize > 0 ? qcfSize : size) * 1.1)
        case .ayah(_, let words):
          FlowingRows(gap: glyphSize * 0.45, rowSpacing: gloss * 0.9) {
            ForEach(words, id: \.order) { word in
              VStack(spacing: Theme.Space.xxs) {
                if let q = qcf, qcfSize > 0 {
                  WordView(word: word, page: page.number, size: qcfSize, ctx: ctx, font: q.name, useGlyph: true)
                } else {
                  WordView(word: word, page: page.number, size: size, ctx: ctx)
                }
                if word.word > 0 {
                  Text(word.meaning)
                    .font(.system(size: gloss))
                    .foregroundColor(ctx.theme.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: max(glyphSize * 3.2, 90))
                    .fixedSize(horizontal: false, vertical: true)
                    .opacity(ctx.isHidden(word) ? 0 : 1)
                    .modifier(HoldsFirst(words: [word], page: page.number, ctx: ctx))
                  if translit {
                    Text(word.translit)
                      .font(.system(size: gloss * 0.92).italic())
                      .foregroundColor(ctx.theme.tertiary)
                      .lineLimit(1)
                      .opacity(ctx.isHidden(word) ? 0 : 1)
                      .modifier(HoldsFirst(words: [word], page: page.number, ctx: ctx))
                  }
                }
              }
              .id(word.order)
              .layoutValue(key: KeepWithPrevious.self, value: word.word == 0)
            }
          }
          .frame(width: width)
          .environment(\.markerPlace, MarkerPlace(edgeGap: gloss * 0.9))
        }
      }
    }
  }
}

struct QuranReaderView: ExpoSwiftUI.View {
  @ObservedObject var props: QuranReaderProps
  @Namespace private var ns
  /// Reduce Motion: page jumps, following the recitation and pinching land at once, without a spring.
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var ready = MushafStore.shared.loaded
  @State private var page = 1
  @State private var zoom: CGFloat = 1
  @State private var pinch: CGFloat = 1
  @State private var flowTarget: Int? = nil
  @ObservedObject private var fonts = PageFonts.shared
  /// The pages laid out when zoomed in: a couple before the page being read and more after it, grown
  /// as the reader scrolls on. All 604 at once can't be scrolled to reliably.
  @State private var flowFirst = 1
  @State private var flowLast = 8
  /// Page reports from the zoomed scroll are ignored until it has reached the page being read.
  @State private var flowSettled = false
  /// The recited page has been built in the zoomed scroll (so its words can be scrolled to).
  @State private var recitedBuilt = false
  /// The ayah being held (see ReaderContext.pressed).
  @State private var pressedAyah = 0
  /// The ayah whose sheet is open (held long enough).
  @State private var held: HeldAyah? = nil
  /// An ayah pointed out (from Ayah of the day or search): boxed a while, whatever is tapped meanwhile.
  @State private var flashedAyah = 0
  /// The same ayah, for the scrolling layouts to scroll to; 0 once they have.
  @State private var flashTarget = 0
  /// The tajweed key's card is open over the foot of the page.
  @State private var keyOpen = false
  /// The key has opened by itself once, to show where it is.
  @AppStorage("quranReader.tajweedKeyShown") private var keyIntroduced = false

  private let maxZoom: CGFloat = 3.2
  private var sidePadding: CGFloat { max(8, CGFloat(props.sideInset)) }

  init(props: QuranReaderProps) {
    self.props = props
  }

  var body: some View {
    reader
    // The tajweed key closes as anything under it changes.
    .onChange(of: page) { _ in closeKey() }
    .onChange(of: props.tajweed) { _ in closeKey() }
    .onChange(of: props.hideAhead) { _ in closeKey() }
    .onChange(of: props.chromeShown) { _ in closeKey() }
    .onChange(of: keyIntroDue) { due in if due { introduceKey() } }
  }

  @ViewBuilder
  private var reader: some View {
    let theme = !props.backgroundHex.isEmpty
      ? ReaderTheme.app(background: props.backgroundHex, ink: props.inkHex, accent: props.accentHex, recited: props.recitedHex, dark: props.dark)
      : props.pageColor.isEmpty ? ReaderTheme.make(dark: props.dark) : ReaderTheme.make(color: props.pageColor, tone: props.textTone)
    let flowing = props.view != "mushaf"
    GeometryReader { geo in
      let area = CGSize(
        width: geo.size.width - sidePadding * 2,
        height: max(200, geo.size.height - CGFloat(props.topInset) - CGFloat(props.bottomInset))
      )
      let base = baseSize(area)
      ZStack {
        theme.background.ignoresSafeArea()
        if !ready {
          FlowSkeleton(width: geo.size.width - sidePadding * 2, lineHeight: area.height / 15, theme: theme, lines: 12)
            .frame(maxHeight: .infinity, alignment: .top)
            .padding(.top, CGFloat(props.topInset))
        } else if props.preview && props.thumbnail {
          thumbnailPage(size: geo.size, theme: theme)
        } else if props.preview {
          previewPage(width: geo.size.width - 28, theme: theme)
        } else if !flowing && zoom <= 1.001 {
          pageMode(area: area, size: base, theme: theme, full: geo.size)
            .scaleEffect(pinch)
            // Swapped at once for the zoomed text (the pinch carries the eye across): never both on
            // screen together, each with its own highlight and tags.
            .transition(.identity)
        } else {
          let z = flowing ? CGFloat(props.textScale) : zoom
          flowMode(area: area, size: base * z, zoom: z, theme: theme, full: geo.size)
            .scaleEffect(pinch)
            .id("flow-\(props.view)")
            .transition(.identity)
        }
        if keyOpen && !props.preview { keyCard(theme: theme) }
      }
      // Landscape sets the page to the width already: no pinching there.
      .simultaneousGesture(magnify, including: geo.size.width > geo.size.height ? .none : .all)
      .onChange(of: geo.size.width > geo.size.height) { landscape in
        if landscape && zoom > 1.001 {
          zoom = 1
          props.onZoomChange(["zoomed": false])
        }
      }
    }
    .ignoresSafeArea()
    .sheet(item: $held, onDismiss: {
      withAnimation(.easeOut(duration: 0.25)) { pressedAyah = 0 }
    }) { h in
      AyahSheet(
        word: h.word,
        page: h.page,
        theme: sheetTheme,
        look: SheetLook.make(props.sheetColors, page: sheetTheme),
        title: context(sheetTheme).title(h.word.surah),
        bookmarked: props.bookmarkedPages.contains(h.page),
        act: { action in
          held = nil
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            props.onAction(["action": action, "surah": h.word.surah, "ayah": h.word.ayah, "page": h.page])
          }
        },
        close: { held = nil }
      )
    }
    .animation(moving(.spring(response: 0.32, dampingFraction: 0.86)), value: currentOrder)
    .onAppear {
      page = clampPage(props.page)
      if props.flashNonce > 0 { flash() }
      introduceKey()
      if ready {
        PageFonts.shared.prepare(around: page)
      } else {
        DispatchQueue.global(qos: .userInitiated).async {
          MushafStore.shared.load()
          DispatchQueue.main.async {
            ready = true
            PageFonts.shared.prepare(around: page)
          }
        }
      }
    }
    .onChange(of: props.view) { newValue in
      if newValue != "mushaf" { openFlow(at: recitedPage ?? page) }
      zoom = 1
    }
    .onChange(of: props.flashNonce) { _ in flash() }
    .onChange(of: props.pageNonce) { _ in
      let target = clampPage(props.page)
      if zoom > 1.001 || props.view != "mushaf" {
        // A page already laid out is scrolled to as it is; only a page outside them rebuilds the
        // scroll around it (rebuilding for every jump made the page strip glitch).
        if target < flowFirst || target > flowLast {
          openFlow(at: target)
        } else {
          flowSettled = false
          if target > flowLast - 2 { flowLast = min(604, target + 6) }
        }
        flowTarget = target
        page = target
      } else if abs(target - page) <= 2 {
        // The next page or so (the recitation moving on): turned gently, like a page.
        withAnimation(moving(.easeInOut(duration: 0.55))) { page = target }
      } else {
        page = target
      }
      if ready { PageFonts.shared.prepare(around: target) }
    }
  }

  /// Boxes `flashAyah` in grey, and lets it go after six seconds.
  private func flash() {
    let key = props.flashAyah
    guard key > 0 else { return }
    if MushafStore.shared.ayahPage[key] == clampPage(props.page) { flashTarget = key }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
      withAnimation(.easeOut(duration: 0.2)) { flashedAyah = key }
      DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
        flashTarget = 0
        if flashedAyah == key { withAnimation(.easeOut(duration: 0.8)) { flashedAyah = 0 } }
      }
    }
  }

  // MARK: Sizing

  /// The first page of each juz.
  static let juzStarts = [1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442, 462, 482, 502, 522, 542, 562, 582]

  static func juz(_ page: Int) -> Int { juzStarts.lastIndex { $0 <= page }.map { $0 + 1 } ?? 1 }

  /// Every surah on a page, as the running head names them: "Al-Isra' and Al-Kahf".
  private func runningHead(_ page: MushafPage, ctx: ReaderContext) -> String {
    var ids: [Int] = []
    for line in page.lines {
      switch line {
      case .header(let s) where s > 0: if !ids.contains(s) { ids.append(s) }
      case .words(let words, _): for w in words where !ids.contains(w.surah) { ids.append(w.surah) }
      default: break
      }
    }
    let names = ids.map { ctx.title($0) }
    guard let last = names.last else { return "" }
    return names.count == 1 ? last : names.dropLast().joined(separator: ", ") + " and " + last
  }

  /// The size a line of text takes up: the page's lines fill the width, and all 15 fit the height.
  private func baseSize(_ area: CGSize) -> CGFloat {
    let byWidth = area.width / CGFloat(MushafStore.shared.ref)
    let byHeight = area.height / 15 / 1.42
    return max(10, min(byWidth, byHeight))
  }

  private func clampPage(_ n: Int) -> Int { min(max(n, 1), 604) }

  /// The page the recited ayah is on, during a recitation.
  private var recitedPage: Int? {
    props.highlighting ? MushafStore.shared.ayahPage[props.curSurah * 1000 + props.curAyah] : nil
  }

  private var currentOrder: Int {
    props.highlighting ? MushafWord.order(props.curSurah, props.curAyah, props.curWord) : -1
  }

  /// The first word of the ayah being recited, during a recitation; -1 otherwise.
  private var recitedAyahStart: Int {
    props.highlighting ? MushafWord.order(props.curSurah, props.curAyah, 1) : -1
  }

  /// A word to scroll to for the recitation: the word being recited, or the first word of the ayah
  /// where the timing goes only by the ayah (or the Bismillah is still being recited).
  private var recitedWord: Int {
    guard props.highlighting else { return -1 }
    return MushafWord.order(props.curSurah, props.curAyah, props.bismillahSurah > 0 ? 1 : max(props.curWord, 1))
  }

  /// The page's colours, for the ayah sheet.
  private var sheetTheme: ReaderTheme {
    !props.backgroundHex.isEmpty
      ? ReaderTheme.app(background: props.backgroundHex, ink: props.inkHex, accent: props.accentHex, recited: props.recitedHex, dark: props.dark)
      : props.pageColor.isEmpty ? ReaderTheme.make(dark: props.dark) : ReaderTheme.make(color: props.pageColor, tone: props.textTone)
  }

  private func context(_ theme: ReaderTheme) -> ReaderContext {
    ReaderContext(
      theme: theme,
      playing: props.highlighting,
      current: currentOrder,
      from: MushafWord.order(props.fromSurah, props.fromAyah, props.fromWord),
      currentPage: props.highlighting ? (MushafStore.shared.ayahPage[props.curSurah * 1000 + props.curAyah] ?? -1) : -1,
      currentAyah: props.curSurah * 1000 + props.curAyah,
      wordLevel: props.curWord > 0,
      bismillah: props.highlighting ? props.bismillahSurah : 0,
      focusFrom: props.focusFrom,
      focusTo: props.focusTo,
      ns: ns,
      titles: props.surahTitles,
      bookmarked: Set(props.bookmarkedPages),
      interactive: !props.preview,
      act: { action, word, page in
        props.onAction(["action": action, "surah": word.surah, "ayah": word.ayah, "page": page])
      },
      tajweed: props.tajweed,
      pressed: held?.word.ayahKey ?? (pressedAyah != 0 ? pressedAyah : flashedAyah),
      press: { key in
        // Let go once the sheet is open: the ayah stays boxed until the sheet closes.
        if key == 0 && held != nil { return }
        withAnimation(.easeOut(duration: key == 0 ? 0.25 : 0.12)) { pressedAyah = key }
      },
      hold: { word, page in held = HeldAyah(word: word, page: page) },
      marks: Dictionary(props.marks.map { ($0 / 10, $0 % 10) }, uniquingKeysWith: { _, last in last }),
      hideAhead: props.hideAhead,
      thread: props.thread,
      ended: props.ended
    )
  }

  // MARK: Preview

  /// The whole page drawn small, as printed: every line fitted to the frame, its own page font.
  private func thumbnailPage(size: CGSize, theme: ReaderTheme) -> some View {
    let pad: CGFloat = 6
    let width = size.width - pad * 2
    return VStack(spacing: 0) {
      if let p = MushafStore.shared.page(clampPage(props.page)) {
        let lineHeight = (size.height - pad * 2) / CGFloat(max(p.lines.count, 15))
        PageView(page: p, size: width / CGFloat(MushafStore.shared.ref), width: width, lineHeight: lineHeight, ctx: context(theme),
                 qcf: fonts.metrics(p.number), waiting: !fonts.failed.contains(p.number))
      }
      Spacer(minLength: 0)
    }
    .padding(pad)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .clipped()
    .allowsHitTesting(false)
    .onAppear { fonts.prepare(around: clampPage(props.page)) }
  }

  /// The page's opening lines at a comfortable size, from the top.
  private func previewPage(width: CGFloat, theme: ReaderTheme) -> some View {
    let size = width / CGFloat(MushafStore.shared.ref)
    return GeometryReader { geo in
      VStack(spacing: 0) {
        if let p = MushafStore.shared.page(clampPage(props.page)) {
          // Lines spaced from the page font's own size at this width, as on the page itself, so its
          // marks never run into the line above or below; as many whole lines as fit, none cut.
          let metrics = fonts.metrics(p.number)
          let glyph = metrics.map { width * 0.97 / max($0.widest, 1) * 100 } ?? size
          let lineHeight = max(size * 1.9, glyph * 1.55)
          let headerHeight = max(lineHeight, width / (8240 / 1016) + 6)
          let hasHeader = p.lines.contains { if case .header(let s) = $0 { return s >= 1 } else { return false } }
          let fit = min(3, max(1, Int((geo.size.height - 10 - (hasHeader ? headerHeight - lineHeight : 0)) / lineHeight)))
          PageView(page: p, size: size, width: width, lineHeight: lineHeight, ctx: context(theme), qcf: metrics,
                   waiting: !fonts.failed.contains(p.number), maxLines: fit)
        }
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity)
    }
    .padding(.top, Theme.Space.sm + Theme.Space.xxs)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .clipped()
    .allowsHitTesting(false)
  }

  /// An animation, or none under Reduce Motion.
  private func moving(_ animation: Animation) -> Animation? { reduceMotion ? nil : animation }

  // MARK: Page by page

  /// The tajweed key at a page's foot: with its colours on and loaded, and never over a test.
  private func showsKey(_ number: Int) -> Bool {
    props.tajweed && !props.hideAhead && fonts.tajweed[number] != nil
  }

  /// The surahs on a page, and its juz, over it: the running head, as printed.
  private func headLine(_ p: MushafPage, ctx: ReaderContext) -> some View {
    HStack {
      Text(runningHead(p, ctx: ctx)).lineLimit(1)
      Spacer(minLength: Theme.Space.md)
      Text("Juz \(QuranReaderView.juz(p.number))")
    }
    .font(.footnote.weight(.medium))
    // Grows with Dynamic Type as far as the running head's band (26 points) holds it.
    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    .foregroundColor(ctx.theme.tertiary)
    .environment(\.layoutDirection, .leftToRight)
    .frame(height: 26)
    .padding(.horizontal, sidePadding)
    .padding(.top, CGFloat(props.topInset) - 30)
  }

  /// A page's number at the screen's foot, the tajweed key in it.
  private func footLine(_ number: Int, theme: ReaderTheme) -> some View {
    PageFoot(number: number, theme: theme, tajweed: showsKey(number), onKey: openKey)
      .frame(height: 34)
      .opacity(keyOpen ? 0 : 1)
      .padding(.horizontal, sidePadding)
      .padding(.bottom, CGFloat(props.bottomInset) - 38)
  }

  private func keyCard(theme: ReaderTheme) -> some View {
    TajweedCard(theme: theme)
      .onTapGesture { closeKey() }
      .padding(.horizontal, max(sidePadding, Theme.Space.lg))
      .padding(.bottom, max(CGFloat(props.bottomInset) - 38, Theme.Space.lg))
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
      .transition(.opacity)
  }

  /// The scrolling layouts' head and foot, with the bars away: the same running head and number as the
  /// printed page, the text fading out under them. The fade is the app's ScrollFade (the Quran tab's,
  /// Settings'): the page's own ground solid over the head and the number, then clearing in a straight
  /// line over Theme.Fade.edge, so it follows every page colour, light and dark.
  @ViewBuilder
  private func flowEdges(ctx: ReaderContext) -> some View {
    let theme = ctx.theme
    let top = CGFloat(props.topInset)
    let bottom = CGFloat(props.bottomInset)
    ZStack {
      VStack(spacing: 0) {
        theme.background.frame(height: top)
        LinearGradient(colors: [theme.background, theme.background.opacity(0)], startPoint: .top, endPoint: .bottom)
          .frame(height: Theme.Fade.edge)
        Spacer(minLength: 0)
        LinearGradient(colors: [theme.background.opacity(0), theme.background], startPoint: .top, endPoint: .bottom)
          .frame(height: Theme.Fade.edge)
        theme.background.frame(height: bottom)
      }
      .allowsHitTesting(false)
      VStack(spacing: 0) {
        if let p = MushafStore.shared.page(page) { headLine(p, ctx: ctx).allowsHitTesting(false) }
        Spacer(minLength: 0)
        footLine(page, theme: theme)
      }
    }
    .environment(\.layoutDirection, .leftToRight)
  }

  /// Time to show the key by itself: the first page seen in tajweed colours, the reader's bars away and
  /// nothing being recited.
  private var keyIntroDue: Bool {
    !keyIntroduced && !props.preview && !props.thumbnail && !props.chromeShown && !props.highlighting && showsKey(page)
  }

  private func introduceKey() {
    guard keyIntroDue else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
      guard keyIntroDue else { return }
      keyIntroduced = true
      withAnimation(.easeInOut(duration: 0.2)) { keyOpen = true }
    }
  }

  private func openKey() {
    keyIntroduced = true
    UISelectionFeedbackGenerator().selectionChanged()
    withAnimation(.easeInOut(duration: 0.2)) { keyOpen = true }
  }

  private func closeKey() {
    guard keyOpen else { return }
    withAnimation(.easeInOut(duration: 0.2)) { keyOpen = false }
  }

  private func pageMode(area: CGSize, size: CGFloat, theme: ReaderTheme, full: CGSize) -> some View {
    let ctx = context(theme)
    // In landscape a page is set to the width, larger than the screen is tall, and scrolls down
    // within itself; pages still turn one at a time, left and right.
    let landscape = full.width > full.height
    let lineHeight = landscape ? area.width / 8.2 : area.height / 15
    let pageSize = landscape ? area.width / CGFloat(MushafStore.shared.ref) : size
    return TabView(selection: $page) {
      ForEach(MushafStore.shared.pages) { p in
        Group {
          if landscape {
            // The running head and the page number are part of the page here, as printed: the head
            // scrolls away as the page is read down, and the number comes at its foot.
            ScrollViewReader { proxy in
            ScrollView(.vertical, showsIndicators: false) {
              VStack(spacing: lineHeight * 0.2) {
                HStack {
                  Text(runningHead(p, ctx: ctx))
                    .lineLimit(1)
                  Spacer(minLength: Theme.Space.md)
                  Text("Juz \(QuranReaderView.juz(p.number))")
                }
                .font(.footnote.weight(.medium))
                .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                .foregroundColor(theme.tertiary)
                .environment(\.layoutDirection, .leftToRight)
                PageView(page: p, size: pageSize, width: area.width, lineHeight: lineHeight, ctx: ctx, qcf: fonts.metrics(p.number),
                         waiting: !fonts.failed.contains(p.number))
                  .focusBands(dark: theme.dark, highlight: theme.highlight.opacity(theme.dark ? 0.26 : 0.16), ink: theme.ink, accent: theme.highlight)
                .environment(\.markerPlace, MarkerPlace(pitch: lineHeight))
                PageFoot(number: p.number, theme: theme, tajweed: showsKey(p.number), onKey: openKey)
              }
              .padding(.top, Theme.Space.lg)
              .padding(.bottom, CGFloat(props.bottomInset))
              .frame(width: area.width)
              .frame(maxWidth: .infinity)
            }
            // As when zoomed in: straight to the word being recited, and on with it.
            .onAppear {
              guard p.number == recitedPage else { return }
              DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { proxy.scrollTo(recitedWord, anchor: .center) }
            }
            .onChange(of: recitedWord) { word in
              guard props.follow, p.number == recitedPage, word > 0 else { return }
              withAnimation(moving(.spring(response: 0.45, dampingFraction: 0.9))) { proxy.scrollTo(word, anchor: .center) }
            }
            }
          } else {
            VStack(spacing: 0) {
              Spacer(minLength: 0)
              PageView(page: p, size: size, width: area.width, lineHeight: lineHeight, ctx: ctx, qcf: fonts.metrics(p.number),
                       tajweedReady: fonts.tajweed[p.number] != nil, waiting: !fonts.failed.contains(p.number))
                .equatable()
                .focusBands(dark: theme.dark, highlight: theme.highlight.opacity(theme.dark ? 0.26 : 0.16), ink: theme.ink, accent: theme.highlight)
                .environment(\.markerPlace, MarkerPlace(pitch: lineHeight))
              Spacer(minLength: 0)
            }
            .padding(.top, CGFloat(props.topInset))
            .padding(.bottom, CGFloat(props.bottomInset))
            // The running head above and the number below are part of the page, as printed: they
            // turn with it instead of changing in place. (The reader's bars cover them when shown.)
            .overlay(alignment: .top) {
              if props.topInset > 30 && !props.chromeShown {
                headLine(p, ctx: ctx)
              }
            }
            .overlay(alignment: .bottom) {
              if props.bottomInset > 38 && !props.chromeShown {
                // In the same room under the text with the key as without it: the lines never move for it.
                footLine(p.number, theme: theme)
              }
            }
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        .onTapGesture {
          // With the key open, a tap on the page only closes it.
          if keyOpen { closeKey() } else { props.onTap() }
        }
        .environment(\.layoutDirection, .leftToRight)
        .ignoresSafeArea()
        .tag(p.number)
      }
    }
    .tabViewStyle(.page(indexDisplayMode: .never))
    .ignoresSafeArea()
    .frame(width: full.width, height: full.height)
    .environment(\.layoutDirection, .rightToLeft)
    .onChange(of: page) { newValue in
      props.onPageChange(["page": newValue])
      PageFonts.shared.prepare(around: newValue)
    }
  }

  /// Lays out the zoomed scroll around a page, from a little before it.
  private func openFlow(at target: Int) {
    flowFirst = max(1, target - 2)
    flowLast = min(604, target + 6)
    flowSettled = false
    recitedBuilt = false
  }

  // MARK: Zoomed in

  private var flowPages: [MushafPage] {
    let all = MushafStore.shared.pages
    guard !all.isEmpty else { return [] }
    let first = max(1, min(flowFirst, all.count))
    let last = max(first, min(flowLast, all.count))
    return Array(all[(first - 1)..<last])
  }

  private func flowMode(area: CGSize, size: CGFloat, zoom: CGFloat, theme: ReaderTheme, full: CGSize) -> some View {
    let ctx = context(theme)
    let lineHeight = area.height / 15
    let landscape = full.width > full.height
    return ScrollViewReader { proxy in
      ScrollView(.vertical, showsIndicators: false) {
        LazyVStack(spacing: size * 0.8) {
          // Each page is scrolled to by its ForEach identity, its number: the only id a lazy stack can
          // reach before the page has been built. (Words use their order, always above 1,000,000.)
          ForEach(flowPages) { p in
            let metrics = fonts.metrics(p.number)
            let qs = metrics.map { min(area.width * 0.99 / max($0.widest, 1) * 100, lineHeight * 0.95) * zoom } ?? 0
            VStack(spacing: size * 0.8) {
              if metrics == nil && !fonts.failed.contains(p.number) {
                // Its font still coming: skeleton lines, never the plain face first.
                FlowSkeleton(width: area.width, lineHeight: lineHeight * zoom, theme: theme)
                  .onAppear { fonts.prepare(around: p.number) }
              } else if props.view == "translation" {
                TranslationPage(page: p, size: size, width: area.width, zoom: zoom, ctx: ctx, qcf: metrics, qcfSize: qs)
              } else if props.view == "words" {
                WordsPage(page: p, size: size, width: area.width, zoom: zoom, ctx: ctx, qcf: metrics, qcfSize: qs, translit: props.showTranslit)
              } else {
                FlowPage(page: p, size: size, width: area.width, ctx: ctx, qcf: metrics, qcfSize: qs)
              }
              PageBreak(number: p.number, width: area.width, theme: theme, tajweed: landscape && showsKey(p.number), onKey: openKey)
            }
              // The page's text fades in over its skeleton as its font arrives.
              .transition(.opacity)
              .animation(.easeInOut(duration: 0.25), value: metrics == nil)
              .focusBands(dark: theme.dark, highlight: theme.highlight.opacity(theme.dark ? 0.26 : 0.16), ink: theme.ink, accent: theme.highlight)
              .onAppear {
                if p.number == recitedPage { recitedBuilt = true }
                // Near the end of what's laid out: lay out more.
                if p.number >= flowLast - 1 && flowLast < 604 { flowLast = min(604, flowLast + 6) }
              }
              .background(
                GeometryReader { g in
                  Color.clear.preference(key: PageOffsetsKey.self, value: [p.number: g.frame(in: .named("flow")).minY])
                }
              )
          }
        }
        .padding(.top, CGFloat(props.topInset) + 8)
        .padding(.bottom, CGFloat(props.bottomInset) + 120)
        .frame(width: full.width)
        .contentShape(Rectangle())
        .onTapGesture {
          // With the key open, a tap on the page only closes it.
          if keyOpen { closeKey() } else { props.onTap() }
        }
      }
      .ignoresSafeArea()
      .frame(width: full.width, height: full.height)
      .coordinateSpace(name: "flow")
      .environment(\.layoutDirection, .leftToRight)
      .overlay {
        if !landscape && props.topInset > 30 && props.bottomInset > 38 {
          flowEdges(ctx: ctx)
            .opacity(props.chromeShown ? 0 : 1)
            .allowsHitTesting(!props.chromeShown)
            .accessibilityHidden(props.chromeShown)
            .animation(.easeInOut(duration: 0.2), value: props.chromeShown)
        }
      }
      // An ayah pointed out, or being explained: to it, not only to its page.
      .onAppear { scrollToAyah(flashTarget, proxy) }
      .onChange(of: flashTarget) { key in scrollToAyah(key, proxy) }
      .onChange(of: props.focusFrom) { key in scrollToAyah(key, proxy) }
      .onPreferenceChange(PageOffsetsKey.self) { offsets in
        guard flowSettled else { return }
        // The page whose top has most recently passed a third of the way down is the one being read;
        // while following a recitation, the recited page whenever it's on screen around the middle.
        let line = full.height * 0.35
        var found = offsets.filter({ $0.value <= line }).max(by: { $0.value < $1.value })?.key
        if props.follow, let recited = recitedPage, let top = offsets[recited], top < full.height * 0.6,
           (offsets[recited + 1] ?? .infinity) > full.height * 0.4 {
          found = recited
        }
        if let reading = found, reading != page {
          page = reading
          props.onPageChange(["page": reading])
          PageFonts.shared.prepare(around: reading)
        }
      }
      .onAppear {
        // Straight to the word being recited, if a recitation is on; otherwise the page's top. The
        // pages are built lazily, so first the recited page (always reachable), which builds its
        // words; then the word itself, again once the pages around it have settled their heights.
        if let recited = recitedPage {
          // Keep reaching for the recited page until it has been built (the first tries can come
          // before the scroll has laid out, or land short while the pages above settle their
          // heights), then centre the word being recited, twice as the heights settle.
          func reach(_ tries: Int) {
            proxy.scrollTo(recited, anchor: .top)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
              if recitedBuilt || tries >= 8 {
                proxy.scrollTo(recitedWord, anchor: .center)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                  proxy.scrollTo(recitedWord, anchor: .center)
                  DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { flowSettled = true }
                }
              } else {
                // Still not built: start the scroll at the recited page, so it's built at once.
                if tries == 3 { flowFirst = recited }
                reach(tries + 1)
              }
            }
          }
          DispatchQueue.main.async { reach(0) }
        } else {
          let target = page
          DispatchQueue.main.async {
            proxy.scrollTo(target, anchor: .top)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
              proxy.scrollTo(target, anchor: .top)
              DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { flowSettled = true }
            }
          }
        }
      }
      .onChange(of: recitedWord) { word in
        // Every view follows the recitation word by word, as the zoomed page does.
        guard props.follow, word > 0 else { return }
        withAnimation(moving(.spring(response: 0.45, dampingFraction: 0.9))) {
          proxy.scrollTo(word, anchor: .center)
        }
      }
      .onChange(of: recitedAyahStart) { word in
        guard props.follow, word > 0, props.view != "mushaf", recitedWord <= 0 else { return }
        // The new ayah near the top, its meaning below it in view.
        withAnimation(moving(.spring(response: 0.5, dampingFraction: 0.9))) {
          proxy.scrollTo(word, anchor: UnitPoint(x: 0.5, y: 0.22))
        }
      }
      .onChange(of: recitedPage) { recited in
        // Onto a page that may not be built yet: reach the page, then the word on it.
        guard props.follow, let recited else { return }
        if recited > flowLast - 1 { flowLast = min(604, recited + 4) }
        if recited < flowFirst { flowFirst = max(1, recited - 2) }
        proxy.scrollTo(recited, anchor: .top)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
          withAnimation(moving(.spring(response: 0.45, dampingFraction: 0.9))) {
            proxy.scrollTo(recitedWord, anchor: .center)
          }
        }
      }
      .onChange(of: flowTarget) { target in
        guard let target else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
          proxy.scrollTo(target, anchor: .top)
          // Brought back to the recitation: on to the word being recited, not the page's top.
          if target == recitedPage {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { proxy.scrollTo(recitedWord, anchor: .center) }
          }
          flowTarget = nil
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { flowSettled = true }
        }
      }
    }
  }

  /// Scrolls to an ayah (`ayahKey`), once the scroll has settled on its page. Never away from a recitation.
  private func scrollToAyah(_ key: Int, _ proxy: ScrollViewProxy) {
    guard key > 0 else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
      flashTarget = 0
      guard recitedPage == nil, let on = MushafStore.shared.ayahPage[key], on >= flowFirst, on <= flowLast else { return }
      withAnimation(moving(.spring(response: 0.5, dampingFraction: 0.9))) {
        proxy.scrollTo(MushafWord.order(key / 1000, key % 1000, 1), anchor: UnitPoint(x: 0.5, y: 0.22))
      }
    }
  }

  // MARK: Pinch

  private var magnify: some Gesture {
    MagnificationGesture()
      .onChanged { value in
        let current = props.view != "mushaf" ? CGFloat(props.textScale) : zoom
        if props.view != "mushaf" {
          pinch = min(max(current * value, 0.9), maxZoom + 0.3) / current
          return
        }
        let next = zoom * value
        // Held a little past the ends, so the limits feel soft rather than stuck.
        let soft = next < 1 ? 1 - (1 - next) * 0.35 : next > maxZoom ? maxZoom + (next - maxZoom) * 0.3 : next
        pinch = soft / zoom
      }
      .onEnded { value in
        if props.view != "mushaf" {
          let scale = min(max(CGFloat(props.textScale) * value, 1), maxZoom)
          withAnimation(moving(.spring(response: 0.35, dampingFraction: 0.9))) { pinch = 1 }
          props.onTextScale(["scale": Double(scale)])
          return
        }
        let next = min(max(zoom * value, 1), maxZoom)
        let wasZoomed = zoom > 1.001
        // Zooming in during a recitation opens on the page being recited.
        if !wasZoomed && next >= 1.12 { openFlow(at: recitedPage ?? page) }
        withAnimation(moving(.spring(response: 0.35, dampingFraction: 0.9))) {
          zoom = next < 1.12 ? 1 : next
          pinch = 1
        }
        let isZoomed = zoom > 1.001
        if isZoomed != wasZoomed {
          UIImpactFeedbackGenerator(style: .light).impactOccurred()
          props.onZoomChange(["zoomed": isZoomed])
        }
      }
  }
}


// MARK: Page foot

/// An eight-pointed star, two squares turned against each other: the frame round a page's number.
struct EightPointStar: Shape {
  func path(in rect: CGRect) -> Path {
    let c = CGPoint(x: rect.midX, y: rect.midY)
    let r = min(rect.width, rect.height) / 2
    var path = Path()
    for turn in [0.0, Double.pi / 4] {
      for i in 0..<4 {
        let a = turn + Double(i) * Double.pi / 2 + Double.pi / 4
        let p = CGPoint(x: c.x + r * CGFloat(cos(a)), y: c.y + r * CGFloat(sin(a)))
        if i == 0 { path.move(to: p) } else { path.addLine(to: p) }
      }
      path.closeSubpath()
    }
    return path
  }
}

/// The tajweed rules the page shows, and the entries of the page font's palette that draw each. The font
/// tells three kinds of letter not said apart (a joining alif, one written only, one merged into the
/// next), and four lengths of madd: one colour each here.
enum TajweedKey {
  struct Rule {
    let name: String
    let meaning: String
    let light: Color
    let dark: Color
    /// The page font's palette entries it colours.
    let entries: [Int]
    init(_ name: String, _ meaning: String, _ colour: (light: Color, dark: Color), _ entries: [Int]) {
      self.name = name
      self.meaning = meaning
      light = colour.light
      dark = colour.dark
      self.entries = entries
    }
  }
  static let rules: [Rule] = [
    Rule("Madd", "Stretch the vowel", Theme.Tajweed.madd, [3, 4, 5, 9]),
    Rule("Qalqalah", "Bounce the letter", Theme.Tajweed.qalqalah, [8]),
    Rule("Ghunnah", "Hum through the nose", Theme.Tajweed.ghunnah, [6]),
    Rule("Tafkheem", "Read it full and deep", Theme.Tajweed.tafkheem, [7]),
    Rule("Silent", "Written, not read", Theme.Tajweed.silent, [1, 2, 15]),
  ]
}

/// A page's number. With tajweed colours on, a line of the five colours runs under it, no wider than it
/// is, and touching it opens the key's card: the key takes no room of its own.
struct PageNumber: View {
  let number: Int
  let theme: ReaderTheme
  let tajweed: Bool
  var onKey: () -> Void = {}

  private var mark: some View {
    Text("\(number)")
      .font(.footnote.weight(.semibold).monospacedDigit())
      // Grows with Dynamic Type as far as the foot (34 points) holds it.
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .foregroundColor(theme.secondary)
      .lineLimit(1)
      .fixedSize()
      .accessibilityLabel("Page \(number)")
  }

  private var keyMark: some View {
    Button(action: onKey) {
      mark
        // Wide enough for its five colours on the first pages too. Hung under the number, which stays put.
        .frame(minWidth: Theme.Space.xl)
        .overlay(alignment: .bottom) {
          HStack(spacing: 0) {
            ForEach(TajweedKey.rules, id: \.name) { rule in
              Rectangle().fill(theme.dark ? rule.dark : rule.light)
            }
          }
          .frame(height: Theme.Space.xxs)
          .clipShape(Capsule())
          .offset(y: Theme.Space.xs)
          .accessibilityHidden(true)
        }
        // Larger to touch than it looks.
        .contentShape(Rectangle().inset(by: -Theme.Space.lg))
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Page \(number), tajweed colours")
    .accessibilityHint("What each colour means")
  }

  var body: some View {
    if tajweed { keyMark } else { mark }
  }
}

/// The foot of a page: its number, on the right of odd pages and the left of even ones as printed.
struct PageFoot: View {
  let number: Int
  let theme: ReaderTheme
  let tajweed: Bool
  var onKey: () -> Void = {}

  var body: some View {
    HStack(spacing: 0) {
      if number % 2 == 1 { Spacer(minLength: 0) }
      PageNumber(number: number, theme: theme, tajweed: tajweed, onKey: onKey)
      if number % 2 == 0 { Spacer(minLength: 0) }
    }
    .environment(\.layoutDirection, .leftToRight)
  }
}

/// The tajweed key opened: each colour, its rule's name, and how it's read in a few words.
struct TajweedCard: View {
  let theme: ReaderTheme

  var body: some View {
    VStack(alignment: .leading, spacing: Theme.Space.md) {
      ForEach(TajweedKey.rules, id: \.name) { rule in
        HStack(spacing: Theme.Space.md) {
          Circle()
            .fill(theme.dark ? rule.dark : rule.light)
            .frame(width: Theme.Space.md, height: Theme.Space.md)
          Text(rule.name)
            .font(.system(size: Theme.Size.subhead, weight: .semibold))
            .foregroundColor(theme.ink)
            .frame(width: 76, alignment: .leading)
          Text(rule.meaning)
            .font(.system(size: Theme.Size.footnote))
            .foregroundColor(theme.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        // One size for every row: each meaning is short enough for the narrowest screen.
        .lineLimit(1)
        .accessibilityElement(children: .combine)
      }
    }
    .padding(Theme.Space.lg)
    .frame(maxWidth: 420)
    .background(
      RoundedRectangle(cornerRadius: Theme.Radius.lg, style: .continuous)
        .fill(theme.background)
        .overlay(RoundedRectangle(cornerRadius: Theme.Radius.lg, style: .continuous).fill(theme.ink.opacity(0.08)))
    )
    .environment(\.layoutDirection, .leftToRight)
  }
}

/// The short wait before a held ayah is boxed: a tap lifts before it ends, so nothing is boxed.
final class PressTimer {
  static let shared = PressTimer()
  private var work: DispatchWorkItem?

  func start(after delay: Double, _ action: @escaping () -> Void) {
    work?.cancel()
    let item = DispatchWorkItem(block: action)
    work = item
    DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
  }

  func cancel() {
    work?.cancel()
    work = nil
  }
}
