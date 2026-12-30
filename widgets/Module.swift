import ExpoModulesCore
import WidgetKit

// Required by react-native-widget-extension. AthanNow uses a home-screen widget
// (not Live Activities), so these are minimal stubs that compile as the Expo module.
public class ReactNativeWidgetExtensionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReactNativeWidgetExtension")

    Function("areActivitiesEnabled") { () -> Bool in
      false
    }

    Function("startActivity") { () -> String in
      ""
    }

    Function("updateActivity") { () -> Void in
    }

    Function("endActivity") { () -> Void in
    }

    // After the app writes new times to the App Group, so the widgets redraw now rather than at their
    // next scheduled reload.
    Function("reloadWidgets") { () -> Void in
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}
