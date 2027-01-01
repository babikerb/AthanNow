import SwiftUI

/// The last word: the next prayer, at its time where the user is, and into the app.
struct BismillahStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  var body: some View {
    StepScaffold(title: "Bismillah.", line: model.state.readyLine, palette: palette, compact: compact) { _ in
      Color.clear
    }
  }
}
