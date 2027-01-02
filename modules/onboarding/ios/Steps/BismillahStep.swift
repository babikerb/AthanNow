import SwiftUI
import UIKit

/// The last word: the next prayer and its time where the user is, as a label and a figure, today's
/// five prayers under it (the next one in full), and into the app.
struct BismillahStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool
  @Environment(\.onboardingLarge) private var large

  var body: some View {
    let s = model.state
    let prayer = s.readyPrayer ?? ""
    let times = s.times ?? []
    StepScaffold(title: "Bismillah", line: prayer.isEmpty ? s.readyLine : nil, palette: palette, compact: compact) { room in
      if prayer.isEmpty {
        Color.clear
      } else {
        VStack(alignment: .leading, spacing: compact ? Theme.Space.md : Theme.Space.lg) {
          VStack(alignment: .leading, spacing: Theme.Space.xs) {
            if let label = s.readyLabel, !label.isEmpty {
              Text(label)
                .tokenFont(large ? Theme.Size.body : Theme.Size.subhead, .subheadline)
                .foregroundColor(palette.secondary)
            }
            FigureLine(value: prayer, unit: s.readyTime, palette: palette, compact: compact, prominentUnit: true)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .accessibilityElement(children: .combine)

          if !times.isEmpty {
            today(times)
              .frame(maxHeight: .infinity, alignment: .top)
          }
        }
        .frame(width: room.width, height: room.height, alignment: .topLeading)
      }
    }
  }

  /// Today's prayers as the times step lists them: the rows share the room left, never taller than a
  /// list row (a taller one on a tall screen) nor shorter than a line of text.
  private func today(_ times: [OnboardingTime]) -> some View {
    let s = model.state
    let tallest = large ? Theme.Space.giant : Theme.Control.touch + Theme.Space.xs
    let text = large ? Theme.Size.title3 : Theme.Size.body
    return VStack(spacing: 0) {
      ForEach(Array(times.enumerated()), id: \.element.id) { i, t in
        let next = t.id == s.readyId
        let asr = (model.asr == "Hanafi" ? s.asrHanafi : s.asrStandard) ?? t.time
        // The next prayer's own time (tomorrow's Fajr after Isha), the Asr of the school chosen.
        let time = next ? (s.readyTime ?? t.time) : (t.id == "asr" ? asr : t.time)
        HStack {
          Text(t.label)
            .tokenFont(text, .body, weight: next ? .semibold : .regular)
          Spacer(minLength: Theme.Space.sm)
          Text(time)
            .tokenFont(text, .body, weight: next ? .semibold : .regular, digits: true)
        }
        .foregroundColor(next ? palette.text : palette.secondary)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .padding(.horizontal, Theme.Space.lg)
        .frame(minHeight: Theme.Space.xxxl, maxHeight: tallest)
        .overlay(alignment: .bottom) {
          if i < times.count - 1 {
            Rectangle().fill(palette.secondary.opacity(0.25)).frame(height: 1 / UIScreen.main.scale)
              .padding(.leading, Theme.Space.lg)
          }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(next ? .isSelected : [])
      }
    }
    .background(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).fill(palette.veil))
  }
}
