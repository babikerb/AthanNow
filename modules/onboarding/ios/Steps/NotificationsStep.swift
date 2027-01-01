import SwiftUI

/// Priming for the notifications prompt: what they bring, as real looking banners, one of each kind. The system asks only when Turn on notifications is tapped.
struct NotificationsStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  private var title: String {
    switch model.state.notif {
    case "granted": return "Notifications are on"
    case "denied": return "Notifications are off"
    default: return "Hear the athan"
    }
  }

  var body: some View {
    StepScaffold(title: title, line: nil, palette: palette, compact: compact) { room in
      BannerPreview(samples: model.state.samples ?? [], palette: palette, room: room.height)
    }
  }
}
