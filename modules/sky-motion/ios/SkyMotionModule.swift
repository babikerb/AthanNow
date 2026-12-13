import ExpoModulesCore
import UIKit

public class SkyMotionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SkyMotion")

    View(TiltView.self) {
      // How far (points) the view may shift each way as the phone tilts.
      Prop("amount") { (view: TiltView, amount: Double) in
        view.setAmount(CGFloat(amount))
      }
    }
  }
}

/// Holds its React Native children and shifts them with the phone's tilt, as the Home Screen
/// wallpaper does: UIKit's own motion effect, read by the system, nothing sent to JavaScript. The
/// system leaves it still under Reduce Motion.
public class TiltView: ExpoView {
  private var amount: CGFloat = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = false
  }

  func setAmount(_ next: CGFloat) {
    guard next != amount else { return }
    amount = next
    motionEffects.forEach { removeMotionEffect($0) }
    guard amount > 0 else { return }
    let x = UIInterpolatingMotionEffect(keyPath: "center.x", type: .tiltAlongHorizontalAxis)
    x.minimumRelativeValue = -amount
    x.maximumRelativeValue = amount
    let y = UIInterpolatingMotionEffect(keyPath: "center.y", type: .tiltAlongVerticalAxis)
    y.minimumRelativeValue = -amount
    y.maximumRelativeValue = amount
    let group = UIMotionEffectGroup()
    group.motionEffects = [x, y]
    addMotionEffect(group)
  }
}
