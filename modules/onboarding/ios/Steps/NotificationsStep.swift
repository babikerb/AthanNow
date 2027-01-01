import SwiftUI

/// Priming for the notifications prompt: what they bring, as real looking banners, one of each kind.
/// The system asks only when Turn on notifications is tapped; allowed, the setup moves straight on.
struct NotificationsStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  private var title: String {
    model.state.notif == "denied" ? "Notifications are off" : "Notifications"
  }

  var body: some View {
    StepScaffold(title: title, line: nil, palette: palette, compact: compact) { room in
      BannerPreview(samples: model.state.samples ?? [], palette: palette, room: room.height)
    }
  }
}
