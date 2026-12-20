import ExpoModulesCore
import StoreKit
import UIKit

/// The Quran reader: the Madani mushaf set word by word in KFGQPC Hafs, as a native SwiftUI view.
public class QuranReaderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("QuranReader")

    OnCreate {
      MushafFont.register()
      DispatchQueue.global(qos: .userInitiated).async {
        MushafStore.shared.load()
      }
    }

    /// An ayah's text (KFGQPC Hafs) and its Saheeh International translation.
    Function("ayah") { (surah: Int, ayah: Int) -> [String: String] in
      MushafStore.shared.load()
      return [
        "arabic": MushafStore.shared.ayahText[surah * 1000 + ayah] ?? "",
        "translation": MushafStore.shared.translation(surah, ayah),
      ]
    }

    /// The scrolling layouts draw their own running head and page number (the app drew them before).
    Function("drawsFlowHead") { true }

    /// Puts text on the clipboard (the ayah of the day's Copy).
    Function("copyText") { (text: String) in
      DispatchQueue.main.async { UIPasteboard.general.string = text }
    }

    /// Apple's own "Enjoying the app?" rating prompt, over the window in front. iOS decides whether it
    /// actually shows (at most three times a year, never in TestFlight), so asking is always safe.
    Function("requestReview") {
      Task { @MainActor in
        let scene = UIApplication.shared.connectedScenes
          .first { $0.activationState == .foregroundActive } as? UIWindowScene
        if let scene { AppStore.requestReview(in: scene) }
      }
    }

    /// A whole page as a still picture (PNG in the caches folder), for the Quran home's Continue card.
    AsyncFunction("pageImageFile") { (page: Int, width: Double, height: Double, background: String, ink: String, accent: String, dark: Bool) async -> String? in
      let theme = ReaderTheme.app(background: background, ink: ink, accent: accent, recited: "", dark: dark)
      return await PageSnapshot.png(page: page, width: width, height: height, theme: theme)
    }

    /// The ayah's image card written to a temporary PNG; its file URL, or nil if it can't be drawn.
    /// The app shares it through React Native's share sheet.
    AsyncFunction("ayahImageFile") { (surah: Int, ayah: Int, title: String, background: String, ink: String, accent: String, dark: Bool) async -> String? in
      MushafStore.shared.load()
      let theme = ReaderTheme.app(background: background, ink: ink, accent: accent, recited: "", dark: dark)
      let png: Data? = await MainActor.run { AyahShare.image(surah: surah, ayah: ayah, title: title, theme: theme)?.pngData() }
      guard let data = png else { return nil }
      let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(title) \(surah)-\(ayah).png")
      do {
        try data.write(to: url, options: .atomic)
        return url.absoluteString
      } catch {
        return nil
      }
    }

    /// A passage's image card (ayahs `from` to `to` of a surah) as a temporary PNG; its file URL, or nil.
    AsyncFunction("passageImageFile") { (surah: Int, from: Int, to: Int, title: String, background: String, ink: String, accent: String, dark: Bool) async -> String? in
      MushafStore.shared.load()
      let theme = ReaderTheme.app(background: background, ink: ink, accent: accent, recited: "", dark: dark)
      let png: Data? = await MainActor.run { AyahShare.image(surah: surah, ayah: from, to: to, title: title, theme: theme)?.pngData() }
      guard let data = png else { return nil }
      let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(title) \(surah)-\(from)-\(to).png")
      do {
        try data.write(to: url, options: .atomic)
        return url.absoluteString
      } catch {
        return nil
      }
    }

    /// Shares an ayah through the share sheet: as the image card, or as text. `title` is the surah's
    /// English name; the colours are the app's, as #RRGGBB.
    Function("shareAyah") { (surah: Int, ayah: Int, title: String, asImage: Bool, background: String, ink: String, accent: String, dark: Bool) in
      MushafStore.shared.load()
      DispatchQueue.main.async {
        if asImage {
          let theme = ReaderTheme.app(background: background, ink: ink, accent: accent, recited: "", dark: dark)
          // The card, or the words if the card can't be drawn: a tap always opens the share sheet.
          if let image = AyahShare.image(surah: surah, ayah: ayah, title: title, theme: theme) {
            AyahShare.present([image], delay: 0.1)
          } else {
            AyahShare.present([AyahShare.text(surah: surah, ayah: ayah, title: title)], delay: 0.1)
          }
        } else {
          AyahShare.present([AyahShare.text(surah: surah, ayah: ayah, title: title)], delay: 0.1)
        }
      }
    }

    View(QuranReaderView.self)

    View(AirPlayView.self) {
      ViewName("AirPlayView")
    }

    View(AyahShareView.self) {
      ViewName("AyahShareView")
    }

    View(QuranSearchView.self) {
      ViewName("QuranSearchView")
    }

    View(SearchBarView.self) {
      ViewName("SearchBarView")
      Events("onChangeText", "onSubmit", "onFocusChange")
      Prop("placeholder") { (view: SearchBarView, value: String) in
        view.bar.placeholder = value
      }
      Prop("tint") { (view: SearchBarView, value: UIColor) in
        view.bar.tintColor = value
      }
      Prop("clearNonce") { (view: SearchBarView, value: Int) in
        view.clearNonce = value
      }
    }
  }
}
