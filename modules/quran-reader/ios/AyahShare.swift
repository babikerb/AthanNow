import SwiftUI
import UIKit

/// Sharing an ayah: as text (the ayah, its meaning, and where it's from) or as an image card,
/// through the iOS share sheet.
enum AyahShare {
  /// "Ad-Duha 93:3".
  static func reference(surah: Int, ayah: Int, to: Int? = nil, title: String) -> String {
    if let to, to > ayah { return "\(title) \(surah):\(ayah) to \(to)" }
    return "\(title) \(surah):\(ayah)"
  }

  static func text(surah: Int, ayah: Int, title: String) -> String {
    let arabic = MushafStore.shared.ayahText[surah * 1000 + ayah] ?? ""
    let meaning = MushafStore.shared.translation(surah, ayah)
    return "\(reference(surah: surah, ayah: ayah, title: title))\n\n\(arabic)\n\n\u{201C}\(meaning)\u{201D}\n\nShared from MyDeen on the App Store"
  }

  static func text(_ word: MushafWord, title: String) -> String {
    text(surah: word.surah, ayah: word.ayah, title: title)
  }

  @MainActor
  static func image(surah: Int, ayah: Int, to: Int? = nil, title: String, theme: ReaderTheme) -> UIImage? {
    let renderer = ImageRenderer(content: ShareCard(surah: surah, ayah: ayah, to: to ?? ayah, title: title, theme: theme))
    renderer.scale = 3
    return renderer.uiImage
  }

  @MainActor
  static func image(_ word: MushafWord, title: String, theme: ReaderTheme) -> UIImage? {
    image(surah: word.surah, ayah: word.ayah, title: title, theme: theme)
  }

  /// The share sheet, once the menu that asked for it has gone.
  static func present(_ items: [Any], delay: Double = 0.35) {
    DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
      let window = scene?.keyWindow ?? scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first
      guard var top = window?.rootViewController else { return }
      // Above whatever is showing, but never on something on its way out (a menu closing).
      while let presented = top.presentedViewController, !presented.isBeingDismissed { top = presented }
      let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
      sheet.popoverPresentationController?.sourceView = top.view
      top.present(sheet, animated: true)
    }
  }

  /// The app's icon, for the card's foot.
  static let icon: UIImage? = {
    guard let url = MushafResources.url("ShareIcon", "png"), let data = try? Data(contentsOf: url) else { return nil }
    return UIImage(data: data)
  }()
}

/// The card an ayah is shared as: the surah and ayah, the ayah in Arabic, its meaning, and the app at
/// the foot. 360 points wide (1080 pixels as rendered).
struct ShareCard: View {
  let surah: Int
  let ayah: Int
  /// The last ayah of a passage (the ayah of the day can be a few); `ayah` for one.
  var to: Int
  let title: String
  let theme: ReaderTheme

  var body: some View {
    let range = ayah...max(ayah, to)
    let arabic = range.map { MushafStore.shared.ayahText[surah * 1000 + $0] ?? "" }.joined(separator: " ")
    let meaning = range.map { MushafStore.shared.translation(surah, $0) }.joined(separator: " ")
    VStack(spacing: 0) {
      Text(AyahShare.reference(surah: surah, ayah: ayah, to: to, title: title))
        .font(.system(size: Theme.Size.subhead, weight: .semibold))
        .foregroundColor(theme.secondary)

      Text(arabic)
        // Smaller as the passage grows, on the app's Arabic sizes.
        .font(.custom(MushafFont.name, size: arabic.count > 600 ? Theme.Arabic.small.size : arabic.count > 220 ? Theme.Arabic.name.size : arabic.count > 120 ? Theme.Arabic.ayah.size : Theme.Arabic.ayahLarge.size))
        .foregroundColor(theme.ink)
        .multilineTextAlignment(.center)
        .lineSpacing(Theme.Space.sm + Theme.Space.xxs)
        .environment(\.layoutDirection, .rightToLeft)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, Theme.Space.xxl)

      if !meaning.isEmpty {
        Text(meaning)
          .font(.system(size: meaning.count > 900 ? Theme.Size.caption : meaning.count > 400 ? Theme.Size.footnote : Theme.Size.subhead))
          .foregroundColor(theme.secondary)
          .multilineTextAlignment(.center)
          .lineSpacing(Theme.Space.xxs)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.top, Theme.Space.xl)
      }

      // A hairline: one pixel of the card as rendered (at 3x).
      Rectangle().fill(theme.ink.opacity(0.12)).frame(height: 1.0 / 3.0).padding(.top, Theme.Space.xxl)

      HStack(spacing: Theme.Space.md) {
        if let icon = AyahShare.icon {
          Image(uiImage: icon)
            .resizable()
            .frame(width: 34, height: 34)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.sm, style: .continuous))
        }
        VStack(alignment: .leading, spacing: Theme.Space.xxs) {
          Text("MyDeen")
            .font(.system(size: Theme.Size.footnote, weight: .bold))
            .foregroundColor(theme.ink)
          Text("On the App Store")
            .font(.system(size: Theme.Size.caption2))
            .foregroundColor(theme.tertiary)
        }
        Spacer(minLength: 0)
      }
      .padding(.top, Theme.Space.lg)
    }
    .padding(.horizontal, Theme.Space.xxxl)
    .padding(.top, Theme.Space.xxxl)
    .padding(.bottom, Theme.Space.xl)
    .frame(width: 360)
    .background(theme.background)
  }
}
