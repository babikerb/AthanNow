import SwiftUI

/// The greeting itself, written out large in the upper third, with the two quiet lines under it.
struct WelcomeStep: View {
  @ObservedObject var model: OnboardingModel
  let size: CGSize
  let palette: OnboardingPalette
  let compact: Bool

  var body: some View {
    VStack(spacing: 0) {
      Color.clear.frame(height: compact ? Theme.Space.lg : Theme.Space.huge)
      Greeting(width: max(0, size.width - 2 * Theme.Space.xxl), color: palette.text)
      VStack(spacing: Theme.Space.sm) {
        Text("Welcome to MyDeen.")
          .tokenFont(compact ? Theme.Size.title1 : Theme.Size.display, .largeTitle, display: true)
          .foregroundColor(palette.text)
          .accessibilityAddTraits(.isHeader)
        Text("Prayer times, the Qibla and the Quran, in one quiet place.")
          .tokenFont(compact ? Theme.Size.subhead : Theme.Size.body, .body)
          .foregroundColor(palette.secondary)
      }
      .multilineTextAlignment(.center)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.top, compact ? Theme.Space.lg : Theme.Space.xxl)
      .accessibilityElement(children: .combine)
    }
    .frame(maxWidth: .infinity)
  }
}
