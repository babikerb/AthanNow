import SwiftUI
import UIKit

/// An ayah held on the page: its first word held (any word of it), and the page it's on.
struct HeldAyah: Identifiable {
  let word: MushafWord
  let page: Int
  var id: Int { word.ayahKey }
}

/// The app's own sheet colours, as its other sheets have them (src/components/Sheet.tsx): the sheet,
/// its grouped rows and their pressed state, text, quieter text, glyphs and the hairline between rows.
/// Sent from the app; drawn from the page's colours by a build of the app that doesn't send them.
struct SheetLook {
  let dark: Bool
  let background: Color
  let surface: Color
  let pressed: Color
  let text: Color
  let secondary: Color
  let glyph: Color
  let hairline: Color

  /// "bg,surface1,surface2,text,textSecondary,glyphQuiet,hairline", each #RRGGBB or #RRGGBBAA.
  static func make(_ list: String, page: ReaderTheme) -> SheetLook {
    let parts = list.split(separator: ",").map(String.init)
    let hex = parts.map { Color(hexString: $0) }
    if hex.count == 7 {
      // Dark or light by the app's own sheet colour (the page may have a colour of its own).
      var white: CGFloat = 0
      UIColor(hex[0]).getWhite(&white, alpha: nil)
      return SheetLook(dark: white < 0.5, background: hex[0], surface: hex[1], pressed: hex[2], text: hex[3], secondary: hex[4], glyph: hex[5], hairline: hex[6])
    }
    return SheetLook(dark: page.dark, background: page.background, surface: page.ink.opacity(0.05), pressed: page.ink.opacity(0.1),
                     text: page.ink, secondary: page.ink.opacity(Theme.Reader.secondary), glyph: page.ink.opacity(0.4), hairline: page.ink.opacity(0.12))
  }
}

/// What a held ayah offers, in a sheet made as every other sheet in the app: the title at the left and a
/// round close, then grouped rows (Recitation, the ayah's meaning, Save and share). Half height, dragged
/// up for a long meaning; the ayah stays boxed on the page behind it.
struct AyahSheet: View {
  let word: MushafWord
  let page: Int
  /// The page's colours, for the shared image.
  let theme: ReaderTheme
  let look: SheetLook
  let title: String
  let bookmarked: Bool
  /// An action for the app: "play", "repeat", "bookmark", "unbookmark".
  let act: (String) -> Void
  let close: () -> Void

  @State private var copied = false
  /// The title's size (type.title2), scaled as the system's Title 2.
  @ScaledMetric(relativeTo: .title2) private var titleSize: CGFloat = Theme.Size.title2
  /// The header row at least as tall as the reader's round controls (control.roundLarge).
  @ScaledMetric(relativeTo: .body) private var headerHeight: CGFloat = Theme.Control.roundLarge
  /// The ayah's leading, grown with its text.
  @ScaledMetric(relativeTo: .body) private var ayahLeading: CGFloat = Theme.Arabic.ayah.line - Theme.Arabic.ayah.size

  private var meaning: String { MushafStore.shared.translation(word.surah, word.ayah) }
  private var arabic: String { MushafStore.shared.ayahText[word.surah * 1000 + word.ayah] ?? "" }

  var body: some View {
    VStack(spacing: 0) {
      header
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          SheetSection(title: "Recitation", look: look) {
            SheetRow(title: "Play", symbol: "play.fill", look: look) { act("play") }
            RowDivider(look: look)
            SheetRow(title: "Repeat", symbol: "repeat", look: look) { act("repeat") }
          }
          if !meaning.isEmpty {
            SheetSection(title: "Meaning", look: look) {
              // The ayah itself first, in the mushaf's Hafs, set right; its meaning under it.
              if !arabic.isEmpty {
                Text(arabic)
                  .font(.custom(Theme.Arabic.family, size: Theme.Arabic.ayah.size, relativeTo: .body))
                  .lineSpacing(ayahLeading)
                  .foregroundColor(look.text)
                  .multilineTextAlignment(.trailing)
                  .fixedSize(horizontal: false, vertical: true)
                  .frame(maxWidth: .infinity, alignment: .trailing)
                  .padding(.horizontal, Theme.Space.lg)
                  .padding(.top, Theme.Space.md)
                  .textSelection(.enabled)
              }
              Text(meaning)
                .font(.body)
                .foregroundColor(look.text)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Theme.Space.lg)
                .padding(.vertical, Theme.Space.md)
                .textSelection(.enabled)
            }
          }
          SheetSection(title: "Save and share", look: look) {
            SheetRow(title: bookmarked ? "Remove bookmark" : "Bookmark page", symbol: bookmarked ? "bookmark.fill" : "bookmark", look: look) {
              act(bookmarked ? "unbookmark" : "bookmark")
            }
            RowDivider(look: look)
            SheetRow(title: copied ? "Copied" : "Copy", symbol: copied ? "doc.on.clipboard.fill" : "doc.on.doc.fill", look: look, chevron: false) {
              UIPasteboard.general.string = AyahShare.text(word, title: title)
              UINotificationFeedbackGenerator().notificationOccurred(.success)
              withAnimation(.easeOut(duration: 0.2)) { copied = true }
            }
            RowDivider(look: look)
            SheetRow(title: "Share as image", symbol: "photo.fill", look: look) {
              if let image = AyahShare.image(word, title: title, theme: theme) { AyahShare.present([image]) }
            }
          }
        }
        .padding(.horizontal, Theme.Space.lg)
        .padding(.bottom, Theme.Space.huge)
      }
    }
    .background(look.background.ignoresSafeArea())
    .environment(\.colorScheme, look.dark ? .dark : .light)
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .modifier(SheetBackground(color: look.background))
  }

  /// As every sheet's header: the title in the app's bold system face, a line under it, a round close.
  private var header: some View {
    HStack(alignment: .center, spacing: Theme.Space.sm) {
      VStack(alignment: .leading, spacing: 0) {
        Text("\(title) \(word.surah):\(word.ayah)")
          .font(.system(size: titleSize, weight: .bold))
          .tracking(-0.2)
          .foregroundColor(look.text)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Text("Page \(page)")
          .font(.footnote)
          .foregroundColor(look.secondary)
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 0)
      RoundGlassButton(symbol: "xmark", label: "Close", ink: look.text, action: close)
    }
    .padding(.horizontal, Theme.Space.xl)
    .padding(.top, Theme.Space.xl)
    .padding(.bottom, Theme.Space.md)
    .frame(minHeight: headerHeight)
  }
}

/// A section as the app's lists have it: a quiet footnote label, then its rows grouped on the surface
/// with 12 point corners (a RowDivider between rows).
private struct SheetSection<Content: View>: View {
  let title: String
  let look: SheetLook
  @ViewBuilder let content: () -> Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(title)
        .font(.footnote)
        .foregroundColor(look.secondary)
        .accessibilityAddTraits(.isHeader)
        .padding(.horizontal, Theme.Space.lg)
        .padding(.top, Theme.Space.lg)
        .padding(.bottom, Theme.Space.sm)
      VStack(spacing: 0) { content() }
        .background(look.surface)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
    }
  }
}

/// The hairline between two rows of a section, inset as the app's.
private struct RowDivider: View {
  let look: SheetLook

  var body: some View {
    Rectangle()
      .fill(look.hairline)
      .frame(height: 1 / UIScreen.main.scale)
      .padding(.leading, Theme.Space.lg)
      .accessibilityHidden(true)
  }
}

/// A row as the app's ListRow: its symbol in the quieter colour, the title, a chevron; 44 points and
/// up, the whole row to tap, a step darker while pressed.
private struct SheetRow: View {
  let title: String
  let symbol: String
  let look: SheetLook
  var chevron = true
  let action: () -> Void
  /// The symbol's box, and the least a row is to tap (the app's TOUCH_TARGET), both growing with the text.
  @ScaledMetric(relativeTo: .body) private var symbolBox: CGFloat = Theme.Space.xxl
  @ScaledMetric(relativeTo: .body) private var rowHeight: CGFloat = Theme.Control.touch

  var body: some View {
    // No haptic on a plain tap: only a finished copy gives one (with its own success feedback).
    Button(action: action) {
      HStack(spacing: Theme.Space.md) {
        Image(systemName: symbol)
          .symbolRenderingMode(.hierarchical)
          .font(.body)
          .foregroundColor(look.secondary)
          .frame(width: symbolBox, height: symbolBox)
        Text(title)
          .font(.body)
          .foregroundColor(look.text)
          .frame(maxWidth: .infinity, alignment: .leading)
        if chevron {
          Image(systemName: "chevron.right")
            .font(.footnote.weight(.semibold))
            .foregroundColor(look.glyph)
        }
      }
      .padding(.horizontal, Theme.Space.lg)
      .padding(.vertical, Theme.Space.md)
      .frame(minHeight: rowHeight)
      .contentShape(Rectangle())
    }
    .buttonStyle(RowPress(color: look.pressed))
    .accessibilityLabel(title)
  }
}

/// Pressed: the row a step darker, as the app's list rows.
private struct RowPress: ButtonStyle {
  let color: Color

  func makeBody(configuration: Configuration) -> some View {
    configuration.label.background(configuration.isPressed ? color : Color.clear)
  }
}

/// A round close, in the system's glass on iOS 26 (as the app's own round buttons), a soft fill before.
private struct RoundGlassButton: View {
  let symbol: String
  let label: String
  let ink: Color
  let action: () -> Void
  /// The app's TOUCH_TARGET, growing with the text.
  @ScaledMetric(relativeTo: .body) private var size: CGFloat = Theme.Control.touch

  var body: some View {
    Button(action: action) {
      Image(systemName: symbol)
        .font(.headline)
        .foregroundColor(ink)
        .frame(width: size, height: size)
        .modifier(RoundGlass(ink: ink))
    }
    .buttonStyle(PressFade())
    .accessibilityLabel(label)
  }
}

private struct RoundGlass: ViewModifier {
  let ink: Color

  func body(content: Content) -> some View {
    if #available(iOS 26.0, *) {
#if compiler(>=6.2)
      content.glassEffect(.regular.interactive(), in: Circle())
#else
      content.background(Circle().fill(ink.opacity(0.08)))
#endif
    } else {
      content.background(Circle().fill(ink.opacity(0.08)))
    }
  }
}

/// The sheet in the page's own colour (iOS 16.4 on; before it, the view's own background shows).
private struct SheetBackground: ViewModifier {
  let color: Color

  func body(content: Content) -> some View {
    if #available(iOS 16.4, *) {
      content.presentationBackground(color)
    } else {
      content
    }
  }
}

/// Pressed: a little fainter, as the app's own buttons.
private struct PressFade: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.opacity(configuration.isPressed ? 0.6 : 1)
  }
}
