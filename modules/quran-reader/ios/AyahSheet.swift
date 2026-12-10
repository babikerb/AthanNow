import SwiftUI
import UIKit

/// An ayah held on the page: its first word held (any word of it), and the page it's on.
struct HeldAyah: Identifiable {
  let word: MushafWord
  let page: Int
  var id: Int { word.ayahKey }
}

/// What a held ayah offers, as the big Quran apps do it (Tarteel, Quran.com): a sheet from the bottom
/// with the ayah in full and its meaning, and a row of actions under them, the ayah staying boxed on
/// the page behind it. Half height, dragged up for a long ayah.
struct AyahSheet: View {
  let word: MushafWord
  let page: Int
  let theme: ReaderTheme
  let title: String
  let bookmarked: Bool
  let canRecite: Bool
  /// An action for the app: "play", "repeat", "meaning", "recite", "bookmark", "unbookmark".
  let act: (String) -> Void
  let close: () -> Void

  @State private var copied = false

  private var arabic: String { MushafStore.shared.ayahText[word.ayahKey] ?? word.text }
  private var meaning: String { MushafStore.shared.translation(word.surah, word.ayah) }

  var body: some View {
    VStack(spacing: 0) {
      header
      ScrollView {
        VStack(alignment: .leading, spacing: Theme.Space.lg) {
          actions
          Text(arabic)
            .font(.custom(MushafFont.name, size: Theme.Arabic.ayahLarge.size))
            .foregroundColor(theme.ink)
            .lineSpacing(Theme.Arabic.ayahLarge.line - Theme.Arabic.ayahLarge.size)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .environment(\.layoutDirection, .rightToLeft)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, Theme.Space.sm)
            .accessibilityLabel("The ayah in Arabic")
          if !meaning.isEmpty {
            Text(meaning)
              .font(.system(size: Theme.Size.body))
              .foregroundColor(theme.ink.opacity(0.78))
              .fixedSize(horizontal: false, vertical: true)
          }
        }
        .padding(.horizontal, Theme.Space.xl)
        .padding(.bottom, Theme.Space.huge)
      }
    }
    .background(theme.background.ignoresSafeArea())
    .environment(\.colorScheme, theme.dark ? .dark : .light)
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .modifier(SheetBackground(color: theme.background))
  }

  /// The surah and ayah at the left, as every sheet in the app has its title, and a round close.
  private var header: some View {
    HStack(alignment: .center, spacing: Theme.Space.sm) {
      VStack(alignment: .leading, spacing: Theme.Space.xxs) {
        Text(title)
          .font(.system(size: Theme.Size.title2, weight: .semibold, design: .serif))
          .foregroundColor(theme.ink)
          .lineLimit(1)
        Text("Ayah \(word.ayah), page \(page)")
          .font(.system(size: Theme.Size.footnote))
          .foregroundColor(theme.quiet)
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 0)
      RoundGlassButton(symbol: "xmark", label: "Close", ink: theme.ink, action: close)
    }
    .padding(.horizontal, Theme.Space.xl)
    .padding(.top, Theme.Space.xl)
    .padding(.bottom, Theme.Space.md)
  }

  /// Play first, in the accent; then the rest, each a round tile and its word.
  private var actions: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(alignment: .top, spacing: Theme.Space.sm) {
        AyahAction(symbol: "play.fill", label: "Play", tint: theme.highlight, ink: theme.ink, primary: true) { act("play") }
        AyahAction(symbol: "repeat", label: "Repeat", tint: theme.highlight, ink: theme.ink) { act("repeat") }
        AyahAction(symbol: "text.book.closed", label: "Meaning", tint: theme.highlight, ink: theme.ink) { act("meaning") }
        if canRecite {
          AyahAction(symbol: "mic", label: "Recite", tint: theme.highlight, ink: theme.ink) { act("recite") }
        }
        AyahAction(symbol: bookmarked ? "bookmark.fill" : "bookmark", label: bookmarked ? "Saved" : "Bookmark", tint: theme.highlight, ink: theme.ink) {
          act(bookmarked ? "unbookmark" : "bookmark")
        }
        AyahAction(symbol: copied ? "checkmark" : "doc.on.doc", label: copied ? "Copied" : "Copy", tint: theme.highlight, ink: theme.ink) {
          UIPasteboard.general.string = AyahShare.text(word, title: title)
          UINotificationFeedbackGenerator().notificationOccurred(.success)
          withAnimation(.easeOut(duration: 0.2)) { copied = true }
        }
        Menu {
          Button {
            if let image = AyahShare.image(word, title: title, theme: theme) { AyahShare.present([image]) }
          } label: { Label("As image", systemImage: "photo") }
          Button {
            AyahShare.present([AyahShare.text(word, title: title)])
          } label: { Label("As text", systemImage: "text.alignleft") }
        } label: {
          AyahActionLabel(symbol: "square.and.arrow.up", label: "Share", tint: theme.highlight, ink: theme.ink, primary: false)
        }
        .accessibilityLabel("Share")
      }
      .padding(.vertical, Theme.Space.xs)
    }
  }
}

/// One action: a round tile with its symbol, the word under it. 64 points wide, all of it to tap.
private struct AyahAction: View {
  let symbol: String
  let label: String
  let tint: Color
  let ink: Color
  var primary = false
  let action: () -> Void

  var body: some View {
    Button {
      UISelectionFeedbackGenerator().selectionChanged()
      action()
    } label: {
      AyahActionLabel(symbol: symbol, label: label, tint: tint, ink: ink, primary: primary)
    }
    .buttonStyle(PressFade())
    .accessibilityLabel(label)
  }
}

private struct AyahActionLabel: View {
  let symbol: String
  let label: String
  let tint: Color
  let ink: Color
  let primary: Bool

  var body: some View {
    VStack(spacing: Theme.Space.xs) {
      Image(systemName: symbol)
        .font(.system(size: Theme.Size.headline, weight: .semibold))
        .foregroundColor(primary ? .white : ink)
        .frame(width: Theme.Space.huge + Theme.Space.xs, height: Theme.Space.huge + Theme.Space.xs)
        .background(Circle().fill(primary ? tint : ink.opacity(0.08)))
      Text(label)
        .font(.system(size: Theme.Size.caption, weight: .medium))
        .foregroundColor(ink.opacity(0.8))
        .lineLimit(1)
    }
    .frame(width: Theme.Space.giant)
    .contentShape(Rectangle())
  }
}

/// A round close, in the system's glass on iOS 26 (as the app's own round buttons), a soft fill before.
private struct RoundGlassButton: View {
  let symbol: String
  let label: String
  let ink: Color
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: symbol)
        .font(.system(size: Theme.Size.headline, weight: .semibold))
        .foregroundColor(ink)
        .frame(width: 44, height: 44)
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
