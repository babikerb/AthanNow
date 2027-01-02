import SwiftUI
import UIKit

/// Today's five prayers where the user is, and the one choice that moves them: when Asr begins.
/// Picking a school moves the Asr time in place.
struct TimesStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool
  @Environment(\.onboardingLarge) private var large

  var body: some View {
    let s = model.state
    StepScaffold(title: "Prayer times", line: s.timesLine, palette: palette, compact: compact) { room in
      let times = s.times ?? []
      let picker = Theme.Control.touch
      let gap = compact ? Theme.Space.md : Theme.Space.lg
      // The rows share what's left, never taller than a list row (a taller one on a tall screen) nor
      // shorter than a line of text; their words a size up once the rows are tall.
      let tallest = large ? Theme.Space.giant : Theme.Control.touch + Theme.Space.xs
      let share = times.isEmpty ? Theme.Control.touch : (room.height - picker - gap) / CGFloat(times.count)
      let rowH = min(tallest, max(Theme.Space.xxxl, share))
      let text = large && rowH >= Theme.Space.huge ? Theme.Size.title3 : Theme.Size.body
      VStack(alignment: .leading, spacing: gap) {
        HStack(spacing: Theme.Space.md) {
          Text("Asr")
            .tokenFont(large ? Theme.Size.title3 : Theme.Size.body, .body, weight: .semibold)
            .foregroundColor(palette.text)
            .accessibilityHidden(true)
          Picker("Asr", selection: Binding(get: { model.asr }, set: { v in
            model.asr = v
            model.send("asr", v)
          })) {
            Text("Standard").tag("Standard")
            Text("Hanafi").tag("Hanafi")
          }
          .pickerStyle(.segmented)
          .accessibilityLabel("When Asr begins")
          .accessibilityHint("Standard is Shafi'i, Maliki and Hanbali. Hanafi is later.")
        }
        .frame(minHeight: picker)
        .selectionTick(model.asr)

        VStack(spacing: 0) {
          ForEach(Array(times.enumerated()), id: \.element.id) { i, t in
            let time = t.id == "asr" ? (model.asr == "Hanafi" ? s.asrHanafi : s.asrStandard) ?? t.time : t.time
            HStack {
              Text(t.label)
                .tokenFont(text, .body, weight: t.id == "asr" ? .semibold : .regular)
                .foregroundColor(palette.text)
              Spacer(minLength: Theme.Space.sm)
              Text(time)
                .tokenFont(text, .body, weight: t.id == "asr" ? .semibold : .regular, digits: true)
                .foregroundColor(palette.text)
                .contentTransition(.numericText())
                .animation(.easeInOut(duration: 0.3), value: time)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, Theme.Space.lg)
            .frame(height: rowH)
            .overlay(alignment: .bottom) {
              if i < times.count - 1 {
                Rectangle().fill(palette.secondary.opacity(0.25)).frame(height: 1 / UIScreen.main.scale)
                  .padding(.leading, Theme.Space.lg)
              }
            }
            .accessibilityElement(children: .combine)
          }
        }
        .background(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).fill(palette.veil))
      }
    }
  }
}
