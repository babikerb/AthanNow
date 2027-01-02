import SwiftUI

/// The greeting itself, written out large in the upper third, with the app's name under it and the
/// app as the App Store shows it (icon, name, rating) under that, where the room allows.
struct WelcomeStep: View {
  @ObservedObject var model: OnboardingModel
  let size: CGSize
  let palette: OnboardingPalette
  let compact: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.onboardingLarge) private var large

  private var titleSize: CGFloat {
    if compact { return Theme.Size.title1 }
    return large ? Theme.Size.displayLarge : Theme.Size.display
  }

  var body: some View {
    let shown = card
    VStack(spacing: 0) {
      Color.clear.frame(height: compact ? Theme.Space.lg : Theme.Space.huge)
      Greeting(width: max(0, size.width - 2 * Theme.Space.xxl), color: palette.text)
      Text("Welcome to MyDeen")
        .tokenFont(titleSize, .largeTitle, display: true)
        .foregroundColor(palette.text)
        .accessibilityAddTraits(.isHeader)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, compact ? Theme.Space.lg : Theme.Space.xxl)
      // The card only with a rating to show, as large as the room under the greeting takes, and none
      // without room for it. The greeting stays outside the choice, so its writing never restarts as
      // a rating comes in.
      ViewThatFits(in: .vertical) {
        storeCard(shown, large: large, gap: compact ? Theme.Space.xl : Theme.Space.huge)
        storeCard(shown, large: large, gap: Theme.Space.xxl)
        storeCard(shown, large: false, gap: compact ? Theme.Space.xl : Theme.Space.huge)
        storeCard(shown, large: false, gap: Theme.Space.xl)
        Color.clear.frame(height: 0)
      }
      .frame(maxHeight: .infinity, alignment: .top)
    }
    .frame(maxWidth: .infinity)
    .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: shown != nil)
  }

  private var card: (average: Double, averageLabel: String, countLabel: String)? {
    guard let r = model.state.rating, let average = r.average, let a = r.averageLabel, let c = r.countLabel, !a.isEmpty, !c.isEmpty else { return nil }
    return (average, a, c)
  }

  @ViewBuilder private func storeCard(_ shown: (average: Double, averageLabel: String, countLabel: String)?, large: Bool, gap: CGFloat) -> some View {
    if let shown {
      StoreCard(average: shown.average, averageLabel: shown.averageLabel, countLabel: shown.countLabel, iconURI: model.state.appIcon, palette: palette, large: large)
        .padding(.top, gap)
        .transition(.opacity)
    } else {
      Color.clear.frame(height: 0)
    }
  }
}
