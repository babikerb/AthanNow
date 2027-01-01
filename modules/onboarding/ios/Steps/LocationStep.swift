import SwiftUI

/// Where the user prays: their location gives exact times and the Qibla. The system's prompt only
/// shows when they tap Use my location; Choose a city and Not now (Mecca's times) are always there.
/// A place found here moves straight on to its prayer times; come back to it, and the city stands
/// under the question with the distance to Mecca as a figure.
struct LocationStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  private var words: (title: String, line: String?) {
    let loc = model.state.location
    let city = loc?.city ?? ""
    if model.showsPlace { return ("Where do you pray?", city.isEmpty ? nil : city) }
    // Just found: the screen is on its way out, so its words stay as they were.
    if loc?.located ?? false { return ("Where do you pray?", "Used for prayer times and the Qibla") }
    if loc?.off ?? false { return ("Location is off", nil) }
    if loc?.status == "error" { return ("Couldn't find you", nil) }
    return ("Where do you pray?", "Used for prayer times and the Qibla")
  }

  var body: some View {
    let w = words
    let loc = model.state.location
    let showDistance = model.showsPlace && !(loc?.byKaaba ?? false)
    let value = loc?.distanceValue ?? loc?.distance ?? ""
    let unit = [loc?.distanceUnit, "to Mecca"].compactMap { $0 }.joined(separator: " ")
    StepScaffold(title: w.title, line: w.line, palette: palette, compact: compact) { _ in
      if showDistance && !value.isEmpty {
        FigureLine(value: value, unit: unit, palette: palette, compact: compact)
      } else {
        Color.clear
      }
    }
    .animation(.easeInOut(duration: 0.25), value: w.title)
  }
}
