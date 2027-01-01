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

  var body: some View {
    let kinds = model.state.kinds ?? []
    let states = kinds.map { $0.on }
    StepScaffold(title: "Choose notifications", line: nil, palette: palette, compact: compact) { _ in
      VStack(spacing: Theme.Space.sm) {
        ForEach(kinds) { k in
          row(k)
        }
      }
      .selectionTick(states)
    }
    .onChange(of: states) { _ in pending = [:] }
  }

  private func row(_ k: OnboardingKind) -> some View {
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
          .tokenFont(Theme.Size.body, .body, weight: .semibold)
          .foregroundColor(palette.text)
        if let detail = k.detail, !detail.isEmpty {
          Text(detail)
            .tokenFont(Theme.Size.subhead, .subheadline, digits: true)
            .foregroundColor(palette.secondary)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.85)
    }
    .tint(palette.accent)
    .padding(.horizontal, Theme.Space.lg)
    .frame(maxWidth: .infinity, minHeight: Theme.Control.touch + Theme.Space.md)
    .background(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).fill(palette.veil))
  }
}
