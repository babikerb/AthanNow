import SwiftUI

/// The last word: the next prayer and its time where the user is, as a label and a figure, and into
/// the app.
struct BismillahStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  var body: some View {
    let s = model.state
    let prayer = s.readyPrayer ?? ""
    StepScaffold(title: "Bismillah", line: prayer.isEmpty ? s.readyLine : nil, palette: palette, compact: compact) { _ in
      if prayer.isEmpty {
        Color.clear
      } else {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
          if let label = s.readyLabel, !label.isEmpty {
            Text(label)
              .tokenFont(Theme.Size.subhead, .subheadline)
              .foregroundColor(palette.secondary)
          }
          FigureLine(value: prayer, unit: s.readyTime, palette: palette, compact: compact, prominentUnit: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
      }
    }
  }
}
