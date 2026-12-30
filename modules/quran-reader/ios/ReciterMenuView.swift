import ExpoModulesCore
import UIKit

/// One reciter in the menu: who they are, their picture's address (none while the app has no
/// pictures to show), and whether they're the one chosen.
struct ReciterMenuItem: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var picture: String? = nil
  @Field var chosen: Bool = false
}

/// The reciters as the system's own pull-down menu, the same glass as the contents at the top of the
/// reader: every reciter with their face in a circle beside the name, the chosen one marked "Selected". A clear
/// button laid over the player's reciter; tap and the menu opens from it.
///
/// The faces show together or not at all, as they do everywhere else: until every one is loaded the
/// menu is the names alone. They're kept in memory only (the pictures' terms allow a week at most;
/// the address the app gives changes each week).
final class ReciterMenuView: ExpoView {
  let button = UIButton(type: .custom)
  let onChoose = EventDispatcher()

  var items: [ReciterMenuItem] = [] {
    didSet {
      loadFaces()
      rebuild()
    }
  }

  /// "light", "dark", or empty for the system's own.
  var scheme: String = "" {
    didSet {
      button.overrideUserInterfaceStyle = scheme == "dark" ? .dark : scheme == "light" ? .light : .unspecified
    }
  }

  /// The faces by their address, drawn round at the menu's icon size, shared by every menu.
  private static var faces: [String: UIImage] = [:]
  private static var loading: Set<String> = []
  private static let side: CGFloat = 28

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    button.backgroundColor = .clear
    button.showsMenuAsPrimaryAction = true
    if #available(iOS 16.0, *) {
      // The list reads from the top wherever the menu opens, as the contents do.
      button.preferredMenuElementOrder = .fixed
    }
    button.accessibilityTraits = .button
    addSubview(button)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    button.frame = bounds
  }

  func setLabel(_ label: String) {
    button.accessibilityLabel = label
  }

  func setHint(_ hint: String) {
    button.accessibilityHint = hint
  }

  private func rebuild() {
    let all = !items.isEmpty && items.allSatisfy { item in
      guard let url = item.picture else { return false }
      return ReciterMenuView.faces[url] != nil
    }
    let actions: [UIAction] = items.map { (item: ReciterMenuItem) -> UIAction in
      let face: UIImage? = all ? item.picture.flatMap { ReciterMenuView.faces[$0] } : nil
      let id = item.id
      let chosen = item.chosen
      // No check on the chosen one: it says so in its subtitle instead.
      let action = UIAction(title: item.title, image: face) { [weak self] _ in
        if !chosen { self?.onChoose(["id": id]) }
      }
      if chosen { action.subtitle = "Selected" }
      return action
    }
    button.menu = UIMenu(title: "", children: actions)
  }

  private func loadFaces() {
    let scale = window?.screen.scale ?? UIScreen.main.scale
    for item in items {
      guard let address = item.picture,
            ReciterMenuView.faces[address] == nil,
            !ReciterMenuView.loading.contains(address),
            let url = URL(string: address) else { continue }
      ReciterMenuView.loading.insert(address)
      URLSession.shared.dataTask(with: url) { data, _, _ in
        let face = data.flatMap { UIImage(data: $0) }.map { ReciterMenuView.round($0, scale: scale) }
        DispatchQueue.main.async { [weak self] in
          ReciterMenuView.loading.remove(address)
          if let face { ReciterMenuView.faces[address] = face }
          self?.rebuild()
        }
      }.resume()
    }
  }

  /// The picture filling a circle (centred, as the app's own round pictures are), drawn at the
  /// screen's scale, its own colours kept (a menu would otherwise tint it as a glyph).
  private static func round(_ image: UIImage, scale: CGFloat) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = scale
    format.opaque = false
    let size = CGSize(width: side, height: side)
    let drawn = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).addClip()
      let w = max(image.size.width, 1)
      let h = max(image.size.height, 1)
      let fill = max(side / w, side / h)
      let width = w * fill
      let height = h * fill
      image.draw(in: CGRect(x: (side - width) / 2, y: (side - height) / 2, width: width, height: height))
    }
    return drawn.withRenderingMode(.alwaysOriginal)
  }
}
