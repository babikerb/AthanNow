import SwiftUI

/// Whose recitation the Quran tab plays: every reciter's face, round, three to a row at most, with their
/// full name under it on at most two centred lines, every one the same size. Alafasy plays by himself
/// as the screen comes in (the app starts it); a tap chooses a reciter and plays them.
struct ReciterStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool
  @ScaledMetric(relativeTo: .footnote) private var nameSize: CGFloat = Theme.Size.footnote

  var body: some View {
    let s = model.state
    let reciters = s.reciters ?? []
    let chosen = s.reciter ?? reciters.first?.id ?? ""
    let hearing = reciters.first { $0.id == s.hearing }
    let line = (s.fatihahOff ?? false) ? "Previews aren't available right now." : (hearing.map { "\($0.label), reciting Al-Fatihah." } ?? "Tap one to hear Al-Fatihah.")
    StepScaffold(title: "Whose recitation?", line: line, palette: palette, compact: compact) { room in
      let rows = ReciterStep.rowSizes(count: reciters.count, cols: 3)
      let gap = Theme.Space.md
      let name = min(nameSize, Theme.Size.subhead)
      // Two lines of the name, and the room between it and the face.
      let nameH = ceil(name * 1.3) * 2
      let colW = floor((room.width - 2 * gap) / 3)
      let byRoom = rows.isEmpty ? 0 : (room.height - CGFloat(rows.count - 1) * gap) / CGFloat(rows.count) - nameH - Theme.Space.xs
      let face = floor(max(Theme.Space.xxxl + Theme.Space.sm, min(colW - Theme.Space.lg, byRoom, Theme.Space.giant + Theme.Space.xxl)))
      VStack(spacing: gap) {
        ForEach(Array(rows.enumerated()), id: \.offset) { r, count in
          let from = rows.prefix(r).reduce(0, +)
          HStack(alignment: .top, spacing: gap) {
            ForEach(reciters[from ..< min(reciters.count, from + count)]) { x in
              tile(x, face: face, width: colW, nameSize: name, nameH: nameH, selected: x.id == chosen, hearingState: x.id == s.hearing ? s.hearingState : nil)
            }
          }
          .frame(maxWidth: .infinity)
        }
      }
      .frame(maxWidth: .infinity)
      .selectionTick(chosen)
    }
  }

  private func tile(_ x: OnboardingReciter, face: CGFloat, width: CGFloat, nameSize: CGFloat, nameH: CGFloat, selected: Bool, hearingState: String?) -> some View {
    Button {
      model.send("reciter", x.id)
    } label: {
      VStack(spacing: Theme.Space.xs) {
        ZStack {
          Circle().fill(palette.veil)
          if let url = x.picture.flatMap(URL.init(string:)) {
            AsyncImage(url: url) { phase in
              if let image = phase.image {
                image.resizable().scaledToFill()
              } else {
                Color.clear
              }
            }
          }
          if hearingState == "loading" {
            ProgressView().tint(palette.text)
          }
        }
        .frame(width: face, height: face)
        .clipShape(Circle())
        .padding(Theme.Space.xs)
        .overlay(Circle().strokeBorder(palette.text, lineWidth: selected ? Theme.Space.xxs : 0))
        Text(x.name)
          .font(.system(size: nameSize, weight: selected ? .semibold : .regular))
          .foregroundColor(palette.text)
          .multilineTextAlignment(.center)
          .lineLimit(2)
          .minimumScaleFactor(0.8)
          .frame(width: width, height: nameH, alignment: .top)
      }
      .frame(width: width)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(x.label)
    .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    .accessibilityHint(hearingState != nil ? "Stops Al-Fatihah" : "Chooses them and plays Al-Fatihah")
  }

  /// How many to a row for `count` at most `cols` a row, in as few rows as that takes, as even as they
  /// can be, any longer rows in the middle (ten at three a row: 2, 3, 3, 2).
  static func rowSizes(count: Int, cols: Int) -> [Int] {
    guard count > 0, cols > 0 else { return [] }
    let rows = (count + cols - 1) / cols
    let base = count / rows
    var sizes = Array(repeating: base, count: rows)
    let middle = Double(rows - 1) / 2
    let order = (0..<rows).sorted { a, b in
      let da = abs(Double(a) - middle), db = abs(Double(b) - middle)
      return da == db ? a < b : da < db
    }
    for k in 0..<(count - base * rows) { sizes[order[k]] += 1 }
    return sizes
  }
}
