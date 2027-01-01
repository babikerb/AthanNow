import ExpoModulesCore
import SwiftUI

final class QuranSearchProps: ExpoSwiftUI.ViewProps {
  /// What to list, as JSON (`SearchContent`): the sections of results, whether more are coming, and
  /// what to say when there's nothing. The app works out the results; this view only shows them.
  @Field var content: String = "{}"
  @Field var placeholder: String = "Search"
  /// Text to put in the search bar (a recent search tapped), each time `queryNonce` changes.
  @Field var query: String = ""
  @Field var queryNonce: Int = 0
  /// The app's colours, as #RRGGBB.
  @Field var backgroundHex: String = "#FFFFFF"
  @Field var inkHex: String = "#000000"
  @Field var secondaryHex: String = "#666666"
  @Field var accentHex: String = "#000000"
  @Field var dark: Bool = false
  /// Only the results, on the system's material in a rounded panel, as a menu is: the field is the
  /// app's own, over the page. Otherwise the whole of search, with its large title and search bar.
  @Field var panel: Bool = false
  /// A round close at the top right. Off where search is a tab of its own (nothing to close).
  @Field var closable: Bool = true
  /// The reader's search over the page: the field grows out of the search button (its frame on screen,
  /// `origin*`), across its row and up to the top, the results under it; all of it SwiftUI, animated
  /// by the system. The host covers the screen and ignores the safe area, so these are its points.
  @Field var overlay: Bool = false
  @Field var originX: Double = 0
  @Field var originY: Double = 0
  @Field var originWidth: Double = 52
  @Field var originHeight: Double = 52
  @Field var topInset: Double = 0
  @Field var bottomInset: Double = 0
  @Field var sideInset: Double = 0
  var onQuery = EventDispatcher()
  var onSelect = EventDispatcher()
  var onClear = EventDispatcher()
  var onClose = EventDispatcher()
}

/// A run of text, marked if it holds what was searched for.
struct SearchRun: Decodable, Hashable {
  let t: String
  let hit: Bool
}

/// One result. `kind`: "jump" (a symbol, a title and a line under it), "surah" (its number, name and
/// line, and its Arabic name and page), "ayah" (where it is, the Arabic, its meaning), "recent".
struct SearchRow: Decodable, Hashable {
  let id: String
  let kind: String
  var title: String?
  var subtitle: String?
  var detail: String?
  var symbol: String?
  var number: Int?
  var arabicName: String?
  var current: Bool?
  var arabic: [SearchRun]?
  var english: [SearchRun]?
}

struct SearchSection: Decodable, Hashable {
  let title: String
  let rows: [SearchRow]
  var clearable: Bool?
}

struct SearchEmpty: Decodable, Hashable {
  let title: String
  let message: String
  let symbol: String
}

struct SearchContent: Decodable {
  var sections: [SearchSection] = []
  var busy: Bool?
  var empty: SearchEmpty?
}

/// Search, as iOS does it: a large title, the system's search bar under it (active, the keyboard up,
/// as soon as it opens), and the results as a plain native list. Close at the top right.
struct QuranSearchView: ExpoSwiftUI.View {
  @ObservedObject var props: QuranSearchProps
  @State private var text = ""

  init(props: QuranSearchProps) {
    self.props = props
  }

  private var content: SearchContent {
    (try? JSONDecoder().decode(SearchContent.self, from: Data(props.content.utf8))) ?? SearchContent()
  }

  var body: some View {
    if props.overlay {
      SearchOverlay(props: props, content: content, colors: colors)
    } else if props.panel {
      panelBody
    } else {
      screenBody
    }
  }

  /// The results alone, on the material a menu is drawn on, rounded as the reader's cards are.
  private var panelBody: some View {
    let c = content
    let shape = RoundedRectangle(cornerRadius: Theme.Radius.feature, style: .continuous)
    return SearchList(content: c, colors: colors, rowBackground: .clear, onSelect: { props.onSelect(["id": $0]) }, onClear: { props.onClear() })
      .overlay {
        if let e = c.empty { SearchEmptyView(empty: e, colors: colors) }
      }
      .background(.regularMaterial, in: shape)
      .clipShape(shape)
      .tint(colors.accent)
      .environment(\.colorScheme, props.dark ? .dark : .light)
  }

  /// The search sheet: a still header, the title at the left and a round close at the right, the field
  /// under it focused as the sheet opens, and the results below. Nothing moves when the field gains or
  /// loses focus (the system's search bar folds the title away and back, which jumps in a sheet).
  private var screenBody: some View {
    let c = content
    return SearchSheet(props: props, content: c, colors: colors, text: $text)
      .tint(colors.accent)
      .environment(\.colorScheme, props.dark ? .dark : .light)
      .onChange(of: text) { props.onQuery(["text": $0]) }
      .onChange(of: props.queryNonce) { _ in text = props.query }
  }

  private var colors: SearchColors {
    SearchColors(
      background: Color(hexString: props.backgroundHex),
      ink: Color(hexString: props.inkHex),
      secondary: Color(hexString: props.secondaryHex),
      accent: Color(hexString: props.accentHex)
    )
  }
}

struct SearchColors {
  let background: Color
  let ink: Color
  let secondary: Color
  let accent: Color
}

private struct SearchSheet: View {
  @ObservedObject var props: QuranSearchProps
  let content: SearchContent
  let colors: SearchColors
  @Binding var text: String
  @FocusState private var focused: Bool

  /// The least a control is to tap (the app's TOUCH_TARGET), growing with Dynamic Type.
  @ScaledMetric(relativeTo: .body) private var target: CGFloat = Theme.Control.touch
  /// As tall as the app's search fields (control.field), and taller with larger text.
  @ScaledMetric(relativeTo: .body) private var fieldHeight: CGFloat = Theme.Control.field
  /// The title's size (type.title2), scaled as the system's Title 2.
  @ScaledMetric(relativeTo: .title2) private var titleSize: CGFloat = Theme.Size.title2

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .center) {
        Text("Search")
          .font(.system(size: titleSize, weight: .bold))
          .foregroundColor(colors.ink)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Theme.Space.md)
        if props.closable {
          Button { props.onClose() } label: {
            Image(systemName: "xmark")
              .font(.body.weight(.semibold))
              .foregroundColor(colors.ink)
              .frame(width: target, height: target)
              .contentShape(Circle())
          }
          .buttonStyle(.plain)
          .modifier(GlassCapsule(interactive: true))
          .accessibilityLabel("Close")
        }
      }
      .padding(.top, Theme.Space.xl)

      HStack(spacing: Theme.Space.sm) {
        Image(systemName: "magnifyingglass")
          .font(.body.weight(.medium))
          .foregroundColor(colors.secondary)
        TextField("", text: $text, prompt: Text(props.placeholder).foregroundColor(colors.secondary))
          .font(.body)
          .foregroundColor(colors.ink)
          .focused($focused)
          .submitLabel(.search)
          .autocorrectionDisabled()
          .textInputAutocapitalization(.never)
          .accessibilityLabel("Search the Quran")
        if !text.isEmpty {
          Button { text = "" } label: {
            Image(systemName: "xmark.circle.fill")
              .foregroundColor(colors.secondary)
              .frame(width: target, height: target)
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Clear")
        }
      }
      .padding(.leading, Theme.Space.md)
      .padding(.trailing, text.isEmpty ? Theme.Space.md : 0)
      // As tall as the app's search fields (control.field), taller with larger text.
      .frame(minHeight: fieldHeight)
      .modifier(GlassCapsule(interactive: true))
      .contentShape(Capsule())
      .onTapGesture { focused = true }
      .padding(.top, Theme.Space.md)
      .padding(.bottom, Theme.Space.sm)
      }
      // The gutter every sheet's header keeps (SHEET_GUTTER in the app).
      .padding(.horizontal, Theme.Space.xl)

      SearchList(content: content, colors: colors, rowBackground: colors.background, onSelect: { props.onSelect(["id": $0]) }, onClear: { props.onClear() })
        .overlay {
          if let e = content.empty { SearchEmptyView(empty: e, colors: colors) }
        }
    }
    .background(colors.background.ignoresSafeArea())
    // The VoiceOver escape (two fingers, a Z) closes it, as its close button does.
    .accessibilityAction(.escape) { if props.closable { props.onClose() } }
    // The keyboard up as the sheet opens. Focus set before the sheet is in its window can be dropped,
    // so it's asked for once more a moment later, only if it didn't take.
    .task {
      focused = true
      try? await Task.sleep(nanoseconds: 100_000_000)
      if !focused { focused = true }
    }
    .onChange(of: props.queryNonce) { _ in focused = true }
  }
}

private struct SearchList: View {
  let content: SearchContent
  let colors: SearchColors
  let rowBackground: Color
  let onSelect: (String) -> Void
  let onClear: () -> Void

  var body: some View {
    List {
      ForEach(content.sections, id: \.self) { section in
        Section {
          ForEach(section.rows, id: \.id) { row in
            Button {
              onSelect(row.id)
            } label: {
              SearchRowView(row: row, colors: colors)
            }
            .listRowBackground(row.current == true ? colors.accent.opacity(0.14) : rowBackground)
          }
        } header: {
          // Untitled groups carry on under the one above, with no heading of their own.
          if !section.title.isEmpty {
            HStack {
              Text(section.title)
              Spacer()
              if section.clearable == true {
                Button("Clear", action: onClear)
                  .font(.footnote)
                  .foregroundColor(colors.secondary)
              }
            }
          }
        }
      }
      if content.busy == true {
        // Results on their way: the shape of a few rows, a title over a line of text.
        ForEach(0..<3, id: \.self) { i in
          VStack(alignment: .leading, spacing: Theme.Space.sm) {
            Capsule().fill(colors.secondary.opacity(0.16)).frame(width: 120, height: Theme.Space.md)
            Capsule().fill(colors.secondary.opacity(0.12)).frame(maxWidth: i == 2 ? 200 : .infinity).frame(height: Theme.Space.sm)
          }
          .padding(.vertical, Theme.Space.xs)
          .skeletonPulse()
          .listRowBackground(rowBackground)
          .listRowSeparator(.hidden)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Searching")
      }
    }
    .listStyle(.plain)
    .scrollContentBackground(.hidden)
    .scrollDismissesKeyboard(.interactively)
    // Results come in over their skeleton rows with a short fade, not all at once.
    .animation(.easeOut(duration: 0.2), value: content.busy == true)
  }
}

private struct SearchRowView: View {
  let row: SearchRow
  let colors: SearchColors
  /// The number or symbol column, wider with larger text.
  @ScaledMetric(relativeTo: .subheadline) private var lead: CGFloat = Theme.Space.xxxl

  var body: some View {
    switch row.kind {
    case "ayah": ayah
    case "recent":
      HStack(spacing: Theme.Space.md) {
        Image(systemName: "clock.arrow.circlepath")
          .foregroundColor(colors.secondary)
        Text(row.title ?? "")
          .font(isArabic(row.title) ? .custom(Theme.Arabic.family, size: Theme.Arabic.small.size, relativeTo: .body) : .body)
          .foregroundColor(colors.ink)
          .lineLimit(1)
        Spacer(minLength: 0)
      }
    default: item
    }
  }

  private func isArabic(_ s: String?) -> Bool {
    (s ?? "").unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) }
  }

  /// A jump or a surah: a symbol or its number, its name and a line under it; a surah's Arabic name
  /// and page at the right.
  private var item: some View {
    HStack(spacing: Theme.Space.md) {
      Group {
        if let n = row.number {
          Text("\(n)")
            .font(.subheadline.weight(.semibold).monospacedDigit())
            .foregroundColor(row.current == true ? colors.accent : colors.secondary)
        } else if let symbol = row.symbol {
          Image(systemName: symbol)
            .foregroundColor(colors.accent)
        }
      }
      .frame(width: lead)
      VStack(alignment: .leading, spacing: Theme.Space.xxs) {
        Text(row.title ?? "")
          .font(.headline)
          .foregroundColor(colors.ink)
          .lineLimit(1)
        if let s = row.subtitle {
          Text(s)
            .font(.footnote)
            .foregroundColor(colors.secondary)
            .lineLimit(1)
        }
      }
      Spacer(minLength: Theme.Space.sm)
      if row.arabicName != nil || row.detail != nil {
        VStack(alignment: .trailing, spacing: Theme.Space.xxs) {
          if let a = row.arabicName {
            Text(a)
              .font(.custom(Theme.Arabic.family, size: Theme.Arabic.name.size, relativeTo: .body))
              .foregroundColor(colors.ink)
          }
          if let d = row.detail {
            Text(d)
              .font(.caption.monospacedDigit())
              .foregroundColor(colors.secondary)
          }
        }
      }
    }
    .padding(.vertical, Theme.Space.xxs)
    .accessibilityElement(children: .combine)
  }

  /// An ayah: where it is and its page, the Arabic in full (the words searched for in the accent), and
  /// its meaning with them marked.
  private var ayah: some View {
    VStack(alignment: .leading, spacing: Theme.Space.sm) {
      HStack {
        Text(row.title ?? "")
          .font(.footnote.weight(.semibold))
          .foregroundColor(colors.accent)
          .lineLimit(1)
        Spacer()
        if let d = row.detail {
          Text(d)
            .font(.caption.monospacedDigit())
            .foregroundColor(colors.secondary)
        }
      }
      if let runs = row.arabic, !runs.isEmpty {
        joined(runs, font: .custom(Theme.Arabic.family, size: Theme.Arabic.small.size, relativeTo: .body), ink: colors.ink, hit: colors.accent, bold: false)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: .infinity, alignment: .trailing)
      }
      if let runs = row.english, !runs.isEmpty {
        joined(runs, font: .subheadline, ink: colors.secondary, hit: colors.ink, bold: true)
      }
    }
    .padding(.vertical, Theme.Space.xs)
    .accessibilityElement(children: .combine)
  }

  private func joined(_ runs: [SearchRun], font: Font, ink: Color, hit: Color, bold: Bool) -> Text {
    runs.reduce(Text("")) { out, r in
      var t = Text(r.t).font(font).foregroundColor(r.hit ? hit : ink)
      if r.hit && bold { t = t.fontWeight(.semibold) }
      return out + t
    }
  }
}

/// Nothing to list: a symbol, a line, and what to try.
private struct SearchEmptyView: View {
  let empty: SearchEmpty
  let colors: SearchColors

  var body: some View {
    if #available(iOS 17.0, *) {
      ContentUnavailableView(empty.title, systemImage: empty.symbol, description: Text(empty.message))
    } else {
      VStack(spacing: Theme.Space.sm) {
        Image(systemName: empty.symbol)
          .font(.largeTitle)
          .foregroundColor(colors.secondary)
        Text(empty.title)
          .font(.headline)
          .foregroundColor(colors.ink)
        Text(empty.message)
          .font(.subheadline)
          .foregroundColor(colors.secondary)
          .multilineTextAlignment(.center)
      }
      .padding(.horizontal, Theme.Space.xxl)
    }
  }
}

/// Glass on iOS 26 (interactive, for something to tap), the system's material before it.
private struct GlassCapsule: ViewModifier {
  let interactive: Bool

  func body(content: Content) -> some View {
    if #available(iOS 26.0, *) {
#if compiler(>=6.2)
      content.glassEffect(interactive ? .regular.interactive() : .regular, in: Capsule())
#else
      content.background(.regularMaterial, in: Capsule())
#endif
    } else {
      content.background(.regularMaterial, in: Capsule())
    }
  }
}

/// Search over the reader's page. The round search button stretches into a field across its row, then
/// rises to the top where the title was, the keyboard coming up; a round close joins it there, and the
/// results show under it on a rounded panel of the system's material. Close goes straight back into the
/// button. Every step is a SwiftUI spring.
private struct SearchOverlay: View {
  @ObservedObject var props: QuranSearchProps
  let content: SearchContent
  let colors: SearchColors

  /// 0 on the button, 1 across its row, 2 at the top.
  @State private var stage = 0
  @State private var text = ""
  @State private var keyboard: CGFloat = 0
  @State private var leaving = false
  @FocusState private var focused: Bool
  /// Reduce Motion: the button becomes the field at the top in one step, without the springs.
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// The field, and the round close beside it: the reader's round controls' size (control.roundLarge).
  private let field: CGFloat = Theme.Control.roundLarge
  private let close: CGFloat = Theme.Control.roundLarge
  /// The least a control is to tap (the app's TOUCH_TARGET).
  private let target: CGFloat = Theme.Control.touch

  private var hasResults: Bool {
    !content.sections.isEmpty || content.empty != nil || content.busy == true
  }

  var body: some View {
    GeometryReader { g in
      let w = g.size.width
      let pad = max(CGFloat(props.sideInset), Theme.Space.md)
      let top = CGFloat(props.topInset) + Theme.Space.xxs
      let originMid = CGFloat(props.originY + props.originHeight / 2)
      let width: CGFloat = stage == 0 ? CGFloat(props.originWidth) : stage == 1 ? w - pad * 2 : w - pad * 2 - close - Theme.Space.sm
      let minX: CGFloat = stage == 0 ? CGFloat(props.originX) : pad
      let midY: CGFloat = stage == 2 ? top + field / 2 : originMid
      let panelTop = top + field + Theme.Space.sm
      let panelBottom = g.size.height - max(keyboard, CGFloat(props.bottomInset)) - Theme.Space.sm
      let shape = RoundedRectangle(cornerRadius: Theme.Radius.feature, style: .continuous)

      ZStack(alignment: .topLeading) {
        // Anywhere else on the page closes search.
        Color.clear
          .contentShape(Rectangle())
          .onTapGesture { dismiss() }

        if stage == 2 && hasResults {
          SearchList(content: content, colors: colors, rowBackground: .clear, onSelect: { props.onSelect(["id": $0]) }, onClear: { props.onClear() })
            .overlay {
              if let e = content.empty { SearchEmptyView(empty: e, colors: colors) }
            }
            .background(.regularMaterial, in: shape)
            .clipShape(shape)
            .frame(width: w - pad * 2, height: max(0, panelBottom - panelTop))
            .position(x: w / 2, y: (panelTop + panelBottom) / 2)
            .transition(.opacity.combined(with: .offset(y: Theme.Space.lg)))
        }

        fieldView
          .frame(width: max(field, width), height: field)
          .modifier(GlassCapsule(interactive: true))
          .position(x: minX + max(field, width) / 2, y: midY)

        if stage == 2 {
          Button(action: dismiss) {
            Image(systemName: "xmark")
              .font(.system(size: Theme.Size.body, weight: .semibold))
              .foregroundColor(colors.ink)
              .frame(width: close, height: close)
              .contentShape(Circle())
          }
          .buttonStyle(.plain)
          .modifier(GlassCapsule(interactive: true))
          .accessibilityLabel("Close search")
          .position(x: w - pad - close / 2, y: top + field / 2)
          .transition(.scale(scale: 0.6).combined(with: .opacity))
        }
      }
    }
    .ignoresSafeArea()
    .tint(colors.accent)
    .environment(\.colorScheme, props.dark ? .dark : .light)
    // The VoiceOver escape (two fingers, a Z) closes search, as a tap off it does.
    .accessibilityAction(.escape) { dismiss() }
    .onAppear(perform: open)
    .onChange(of: text) { props.onQuery(["text": $0]) }
    .onChange(of: props.queryNonce) { _ in text = props.query }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { n in
      guard let end = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
      withAnimation(.easeOut(duration: 0.25)) { keyboard = max(0, UIScreen.main.bounds.height - end.minY) }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
      withAnimation(.easeOut(duration: 0.25)) { keyboard = 0 }
    }
  }

  private var fieldView: some View {
    HStack(spacing: Theme.Space.sm) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: Theme.Size.body, weight: .semibold))
        .foregroundColor(colors.ink)
      if stage > 0 {
        TextField("", text: $text, prompt: Text(props.placeholder).foregroundColor(colors.secondary))
          .font(.system(size: Theme.Size.body))
          .foregroundColor(colors.ink)
          .focused($focused)
          .submitLabel(.search)
          .autocorrectionDisabled()
          .textInputAutocapitalization(.never)
          .accessibilityLabel("Search the Quran")
          .transition(.opacity)
        if !text.isEmpty {
          Button {
            text = ""
          } label: {
            Image(systemName: "xmark.circle.fill")
              .foregroundColor(colors.secondary)
              .frame(width: target, height: target)
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Clear")
        }
      }
    }
    .padding(.leading, stage == 0 ? 0 : Theme.Space.lg)
    .padding(.trailing, stage == 0 || !text.isEmpty ? 0 : Theme.Space.lg)
    .frame(maxWidth: .infinity, alignment: stage == 0 ? .center : .leading)
  }

  /// Across the row, then up to the top with the keyboard.
  private func open() {
    if reduceMotion {
      withAnimation(.easeOut(duration: 0.15)) { stage = 2 }
      focused = true
      return
    }
    withAnimation(.spring(response: 0.22, dampingFraction: 0.9)) { stage = 1 }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
      guard !leaving else { return }
      withAnimation(.spring(response: 0.36, dampingFraction: 0.86)) { stage = 2 }
      focused = true
    }
  }

  /// Straight back into the button, then gone.
  private func dismiss() {
    guard !leaving else { return }
    leaving = true
    focused = false
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
    withAnimation(reduceMotion ? Animation.easeOut(duration: 0.15) : Animation.spring(response: 0.3, dampingFraction: 0.9)) { stage = 0 }
    DispatchQueue.main.asyncAfter(deadline: .now() + (reduceMotion ? 0.15 : 0.26)) { props.onClose() }
  }
}
