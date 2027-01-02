import SwiftUI

/// Which notifications the user wants, once they're allowed: one switch for each kind the app sends,
/// its value beside it ("Before each prayer", "10 min"). Each switch goes to the app's settings as it's
/// turned, and shows its new place at once, before the app answers.
struct KindsStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool
  /// Switches turned here that the app hasn't answered yet.
  @State private var pending: [String: Bool] = [:]
  @Environment(\.onboardingLarge) private var large

  var body: some View {
    let kinds = model.state.kinds ?? []
    let states = kinds.map { $0.on }
    StepScaffold(title: "Choose notifications", line: nil, palette: palette, compact: compact) { room in
      let gap = Theme.Space.sm
      let shortest = Theme.Control.touch + Theme.Space.md
      // On a tall screen the rows share the room down to the buttons, up to a taller row.
      let share = kinds.isEmpty ? shortest : (room.height - gap * CGFloat(kinds.count - 1)) / CGFloat(kinds.count)
      let rowH = large ? min(Theme.Space.giant + Theme.Space.sm, max(shortest, share)) : shortest
      VStack(spacing: gap) {
        ForEach(kinds) { k in
          row(k, height: rowH)
        }
      }
      .selectionTick(states)
    }
    .onChange(of: states) { _ in pending = [:] }
  }

  private func row(_ k: OnboardingKind, height: CGFloat) -> some View {
    let on = Binding<Bool>(
      get: { pending[k.id] ?? k.on },
      set: { value in
        pending[k.id] = value
        model.send("notify", "\(k.id):\(value ? "on" : "off")")
      }
    )
    return Toggle(isOn: on) {
      HStack(alignment: .firstTextBaseline, spacing: Theme.Space.sm) {
        Text(k.label)
          .tokenFont(large ? Theme.Size.title3 : Theme.Size.body, .body, weight: .semibold)
          .foregroundColor(palette.text)
        if let detail = k.detail, !detail.isEmpty {
          Text(detail)
            .tokenFont(large ? Theme.Size.body : Theme.Size.subhead, .subheadline, digits: true)
            .foregroundColor(palette.secondary)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.85)
    }
    .tint(palette.accent)
    .padding(.horizontal, Theme.Space.lg)
    .frame(maxWidth: .infinity, minHeight: height)
    .background(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).fill(palette.veil))
  }
}
