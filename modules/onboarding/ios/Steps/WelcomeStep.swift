import SwiftUI

/// The greeting itself, written out large in the upper third, with the app's name under it and the
/// app as the App Store shows it (icon, name, rating) under that, where the room allows.
struct WelcomeStep: View {
  @ObservedObject var model: OnboardingModel
  let size: CGSize
  let palette: OnboardingPalette
  let compact: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    // The card only with a rating to show; the same layout either way, so the greeting's writing
    // never restarts as a rating comes in. Without room for the card, the greeting alone.
    ViewThatFits(in: .vertical) {
      content(withCard: true)
      content(withCard: false)
    }
    .frame(maxWidth: .infinity)
  }

  private var card: (average: Double, averageLabel: String, countLabel: String)? {
    guard let r = model.state.rating, let average = r.average, let a = r.averageLabel, let c = r.countLabel, !a.isEmpty, !c.isEmpty else { return nil }
    return (average, a, c)
  }

  private func content(withCard: Bool) -> some View {
    let shown = withCard ? card : nil
    return VStack(spacing: 0) {
      Color.clear.frame(height: compact ? Theme.Space.lg : Theme.Space.huge)
      Greeting(width: max(0, size.width - 2 * Theme.Space.xxl), color: palette.text)
      Text("Welcome to MyDeen")
        .tokenFont(compact ? Theme.Size.title1 : Theme.Size.display, .largeTitle, display: true)
        .foregroundColor(palette.text)
        .accessibilityAddTraits(.isHeader)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, compact ? Theme.Space.lg : Theme.Space.xxl)
      if let shown {
        StoreCard(average: shown.average, averageLabel: shown.averageLabel, countLabel: shown.countLabel, iconURI: model.state.appIcon, palette: palette)
          .padding(.top, compact ? Theme.Space.xl : Theme.Space.huge)
          .transition(.opacity)
      }
    }
    .frame(maxWidth: .infinity)
    .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: shown != nil)
  }
}
