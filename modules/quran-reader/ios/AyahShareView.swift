import ExpoModulesCore
import SwiftUI

final class AyahShareProps: ExpoSwiftUI.ViewProps {
  @Field var surah: Int = 1
  @Field var ayah: Int = 1
  /// The surah's English name.
  @Field var title: String = ""
  /// The card's colours, as #RRGGBB, and whether they're dark.
  @Field var background: String = "#FFFFFF"
  @Field var ink: String = "#000000"
  @Field var accent: String = "#000000"
  @Field var dark: Bool = false
  /// The buttons' text colour.
  @Field var tintHex: String = "#FFFFFF"
}

/// Share an ayah: two capsules, the ayah as its image card or as text, each SwiftUI's own ShareLink
/// carrying the real thing (the rendered image, the words), so the share sheet always has it.
struct AyahShareView: ExpoSwiftUI.View {
  @ObservedObject var props: AyahShareProps
  @State private var image: UIImage?

  init(props: AyahShareProps) {
    self.props = props
  }

  private var key: String { "\(props.surah):\(props.ayah):\(props.background):\(props.dark)" }

  var body: some View {
    let tint = Color(hexString: props.tintHex)
    HStack(spacing: 8) {
      if let image {
        let picture = Image(uiImage: image)
        ShareLink(item: picture, preview: SharePreview("\(props.title) \(props.surah):\(props.ayah)", image: picture)) {
          Label("Image", systemImage: "photo")
        }
      } else {
        Label("Image", systemImage: "photo").opacity(0.5)
      }
      ShareLink(item: AyahShare.text(surah: props.surah, ayah: props.ayah, title: props.title)) {
        Label("Text", systemImage: "text.quote")
      }
    }
    .buttonStyle(.bordered)
    .buttonBorderShape(.capsule)
    .controlSize(.small)
    .tint(tint)
    .task(id: key) { render() }
  }

  @MainActor private func render() {
    MushafStore.shared.load()
    let theme = ReaderTheme.app(background: props.background, ink: props.ink, accent: props.accent, recited: "", dark: props.dark)
    image = AyahShare.image(surah: props.surah, ayah: props.ayah, title: props.title, theme: theme)
  }
}
