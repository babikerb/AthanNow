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
///   (the native stack's screen), so its large title collapses as the list scrolls.
public class TabBarScrollView: ExpoView {
  private weak var linked: UIScrollView?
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
