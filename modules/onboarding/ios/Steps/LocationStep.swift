import SwiftUI

/// Where the user prays: their location gives exact times and the Qibla. The system's prompt only
/// shows when they tap Use my location; Choose a city and Not now (Mecca's times) are always there.
/// Once found, the city is the headline and the distance to Mecca stands under it as a figure.
struct LocationStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  private var words: (title: String, line: String?) {
    let loc = model.state.location
    let city = loc?.city ?? ""
    if loc?.located ?? false {
      if loc?.byKaaba ?? false { return ("You're by the Kaaba", city.isEmpty ? nil : city) }
      return (city.isEmpty ? "Location set" : city, nil)
    }
    if loc?.off ?? false { return ("Location is off", nil) }
    if loc?.status == "error" { return ("Couldn't find you", nil) }
    return ("Where do you pray?", "Used for prayer times and the Qibla")
  }

  var body: some View {
    let w = words
    let loc = model.state.location
    let showDistance = (loc?.located ?? false) && !(loc?.byKaaba ?? false)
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
