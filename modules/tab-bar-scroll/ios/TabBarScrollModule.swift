import ExpoModulesCore
import UIKit

public class TabBarScrollModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TabBarScroll")
    View(TabBarScrollView.self) {}
  }
}

/// Holds a tab's scrolling content and tells the tab bar it's the tab's own. The tab bar's minimize
/// (iOS 26) follows the content scroll view of the tab's view controller, which UIKit can't find on
/// its own through React Native's views (each tab sits in a SwiftUI wrapper). So the first scroll view
/// inside this one is set as it, on each view controller from here up to the tab bar controller.
public class TabBarScrollView: ExpoView {
  private weak var linked: UIScrollView?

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
