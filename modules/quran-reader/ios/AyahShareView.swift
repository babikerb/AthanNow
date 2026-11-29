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
  /// The button's text colour, and its ground.
  @Field var tintHex: String = "#FFFFFF"
  @Field var buttonHex: String = "#2C2C2E"
}

/// Share an ayah: "Share", a menu of the ayah as its image card or as text, each SwiftUI's own
/// ShareLink carrying the real thing (the rendered image, the words), so the share sheet always has it.
struct AyahShareView: ExpoSwiftUI.View {
  @ObservedObject var props: AyahShareProps
  @State private var image: UIImage?

  init(props: AyahShareProps) {
    self.props = props
  }

  private var key: String { "\(props.surah):\(props.ayah):\(props.background):\(props.dark)" }

  var body: some View {
    // One control, "Share", in the app's accent: a menu of the two ways, each SwiftUI's own
    // ShareLink carrying the real thing (the rendered card, the words).
    let tint = Color(hexString: props.tintHex)
    let text = AyahShare.text(surah: props.surah, ayah: props.ayah, title: props.title)
    Menu {
      if let image {
        let picture = Image(uiImage: image)
        ShareLink(item: picture, preview: SharePreview("\(props.title) \(props.surah):\(props.ayah)", image: picture)) {
          Text("As image")
        }
      }
      ShareLink(item: text) {
        Text("As text")
      }
    } label: {
      // A button as the app's secondary buttons are: its word on a raised, rounded ground.
      Text("Share")
        .font(.subheadline.weight(.semibold))
        .foregroundColor(tint)
        .padding(.horizontal, 18)
        .frame(height: 36)
        .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color(hexString: props.buttonHex)))
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
        .contentShape(Rectangle())
    }
    .task(id: key) { render() }
  }

  @MainActor private func render() {
    MushafStore.shared.load()
    let theme = ReaderTheme.app(background: props.background, ink: props.ink, accent: props.accent, recited: "", dark: props.dark)
    image = AyahShare.image(surah: props.surah, ayah: props.ayah, title: props.title, theme: theme)
  }
}
