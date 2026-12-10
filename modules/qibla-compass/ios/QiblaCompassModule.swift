import CoreLocation
import ExpoModulesCore

/// The Qibla compass: a SwiftUI dial fed straight by Core Location's heading, so it turns at the
/// display's own rate with nothing passing through JavaScript on each reading.
public class QiblaCompassModule: Module {
  public func definition() -> ModuleDefinition {
    Name("QiblaCompass")

    /// Whether this device has a magnetometer at all (every iPhone does; Wi-Fi iPads may not).
    Function("headingAvailable") { () -> Bool in
      CLLocationManager.headingAvailable()
    }

    View(QiblaCompassView.self)
  }
}
