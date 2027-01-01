import SwiftUI

/// Where the user prays: their location gives exact times and the Qibla. The system's prompt only
/// shows when they tap Use my location; Choose a city and Not now (Mecca's times) are always there.
struct LocationStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  private var words: (title: String, line: String) {
    let loc = model.state.location
    let city = loc?.city ?? ""
    if loc?.located ?? false {
      if loc?.byKaaba ?? false { return ("You're by the Kaaba.", "\(city). Every way faces it.") }
      if let d = loc?.distance, !d.isEmpty { return ("Found you.", "\(city). Mecca is \(d) away, and the Qibla tab points the way.") }
      return ("Found you.", city)
    }
    if loc?.off ?? false { return ("Where do you pray?", "Location is off for MyDeen. Choose your city instead.") }
    if loc?.status == "error" { return ("Where do you pray?", "We couldn't find you just now. Try again, or choose your city.") }
    if loc?.status == "loading" { return ("Where do you pray?", "Finding where you are.") }
    return ("Where do you pray?", "Your location gives exact prayer times, and points you to the Qibla.")
  }

  var body: some View {
    let w = words
    StepScaffold(title: w.title, line: w.line, palette: palette, compact: compact) { _ in
      Color.clear
    }
    .animation(.easeInOut(duration: 0.25), value: w.title)
  }
}
