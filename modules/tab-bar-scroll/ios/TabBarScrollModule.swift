import ExpoModulesCore
import UIKit

public class TabBarScrollModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TabBarScroll")
    View(TabBarScrollView.self) {
      // Links the scroll view to the navigation bar (its top edge) instead of the tab bar.
      Prop("navigationBar") { (view: TabBarScrollView, on: Bool) in
        view.navigationBar = on
      }
    }
  }
}

/// Holds a tab's scrolling content and tells the bars it's the tab's own. UIKit follows a view
/// controller's content scroll view for the tab bar's minimize (iOS 26, bottom edge) and for the
/// navigation bar's large title collapse and scroll edge effect (top edge), but it can't find it on
/// its own through React Native's views (each tab sits in a SwiftUI wrapper). So the first scroll view
/// inside this one is set as it, explicitly.
///
/// - `navigationBar` false (the default): the bottom edge, on each view controller from here up to
///   the tab bar controller (Explore's feed).
/// - `navigationBar` true: the top edge, on the nearest view controller in a navigation controller
///   (the native stack's screen), so its large title collapses as the list scrolls. The list is also
///   kept from resting above its top (see `settle`), and the bar's search field glyph follows the system.
public class TabBarScrollView: ExpoView {
  private weak var linked: UIScrollView?
  private var settlePending = false
  var navigationBar = false {
    didSet {
      if navigationBar != oldValue {
        linked = nil
        link()
      }
    }
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    link()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    link()
    settleSoon()
  }

  public override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    settleSoon()
  }

  private func settleSoon() {
    guard navigationBar, !settlePending else { return }
    settlePending = true
    DispatchQueue.main.async { [weak self] in
      self?.settlePending = false
      self?.settle()
    }
  }

  /// The large title rides the list down when it's pulled past its top. If the list's top inset shrinks
  /// while nothing holds it (the insets settle after the first layout inside the tab's SwiftUI wrapper,
  /// the search bar is added), UIScrollView leaves the offset where it was: the list rests pulled
  /// down, and the title sits low with an empty band over it until the first scroll. Put it back at its
  /// top, where UIKit draws the large title, unless a finger, a fling, the bounce or a refresh has it.
  private func settle() {
    guard let scroll = linked, scroll.window != nil else { return }
    systemSearchGlyph()
    if scroll.isTracking || scroll.isDragging || scroll.isDecelerating || scroll.refreshControl?.isRefreshing == true { return }
    let top = -scroll.adjustedContentInset.top
    if scroll.contentOffset.y < top - 0.5 {
      scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: top), animated: false)
    }
  }

  /// The stacked search field's magnifier in the system's secondary label colour (light on dark, dark on
  /// light), as in the Settings app: react-native-screens offers no colour for it on iOS, and on a field
  /// given the app's own fill the glyph otherwise stayed black in dark mode.
  private func systemSearchGlyph() {
    guard let vc = stackScreen() else { return }
    let field = vc.navigationItem.searchController?.searchBar.searchTextField
    if let glyph = field?.leftView, glyph.tintColor != .secondaryLabel {
      glyph.tintColor = .secondaryLabel
    }
    // Its placeholder too: UIKit's own is a dim tertiary grey on the app's fill, too faint to read.
    if let f = field, let text = f.placeholder, !text.isEmpty {
      let now = f.attributedPlaceholder?.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? UIColor
      if now != .secondaryLabel {
        f.attributedPlaceholder = NSAttributedString(string: text, attributes: [.foregroundColor: UIColor.secondaryLabel])
      }
    }
  }

  /// The native stack's screen this view is in, if it is in one.
  private func stackScreen() -> UIViewController? {
    var responder: UIResponder? = self
    while let r = responder {
      if var vc = r as? UIViewController {
        while vc.parent != nil, !(vc.parent is UINavigationController) {
          vc = vc.parent!
        }
        return vc.parent is UINavigationController ? vc : nil
      }
      responder = r.next
    }
    return nil
  }

  private func link() {
    guard window != nil, let scroll = firstScroll(in: self) else { return }
    var responder: UIResponder? = self
    var controller: UIViewController?
    while let r = responder {
      if let c = r as? UIViewController {
        controller = c
        break
      }
      responder = r.next
    }
    guard var vc = controller else { return }
    if navigationBar {
      // The navigation bar reads its top view controller's scroll view: the stack's own screen.
      while vc.parent != nil, !(vc.parent is UINavigationController) {
        vc = vc.parent!
      }
      guard vc.parent is UINavigationController else { return }
      if linked === scroll, vc.contentScrollView(for: .top) === scroll { return }
      linked = scroll
      vc.setContentScrollView(scroll, for: .top)
      vc.navigationController?.navigationBar.setNeedsLayout()
      return
    }
    if linked === scroll, vc.contentScrollView(for: .bottom) === scroll { return }
    linked = scroll
    while true {
      vc.setContentScrollView(scroll, for: .bottom)
      guard let parent = vc.parent, !(parent is UITabBarController) else { break }
      vc = parent
    }
  }

  /// The outermost scroll view inside, nearest first.
  private func firstScroll(in root: UIView) -> UIScrollView? {
    var queue = root.subviews
    while !queue.isEmpty {
      let v = queue.removeFirst()
      if let s = v as? UIScrollView { return s }
      queue.append(contentsOf: v.subviews)
    }
    return nil
  }
}
