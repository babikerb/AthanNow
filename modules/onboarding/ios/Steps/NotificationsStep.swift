import SwiftUI

/// Priming for the notifications prompt: what they bring, as real looking banners, one of each kind. The system asks only when Turn on notifications is tapped.
struct NotificationsStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  private var words: (title: String, line: String) {
    switch model.state.notif {
    case "granted": return ("Notifications are on.", "Next, choose your athan.")
    case "denied": return ("Hear the athan.", "Notifications are off for now. You can turn them on in Settings.")
    default: return ("Hear the athan.", "The athan at each prayer, right on time, and only the reminders you want.")
    }
  }

  var body: some View {
    let w = words
    StepScaffold(title: w.title, line: w.line, palette: palette, compact: compact) { room in
      BannerPreview(samples: model.state.samples ?? [], palette: palette, room: room.height)
    }
  }
}
