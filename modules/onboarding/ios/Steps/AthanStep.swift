import SwiftUI

/// The athan's voice: each by name, then where it's from, and Silent. A tap chooses it and plays it
/// (again, it stops).
struct AthanStep: View {
  @ObservedObject var model: OnboardingModel
  let palette: OnboardingPalette
  let compact: Bool

  var body: some View {
    let s = model.state
    let line: String? = (s.previewsOff ?? false) ? "Previews unavailable" : nil
    StepScaffold(title: "Choose your athan", line: line, palette: palette, compact: compact) { room in
      let gap = Theme.Space.sm
      let minRow = Theme.Control.touch + Theme.Space.md
      // As many voices as fit, with Silent always there; never scrolled.
      let fits = Int((room.height + gap) / (minRow + gap))
      let voices = Array((s.voices ?? []).prefix(max(1, fits - 1)))
      VStack(spacing: gap) {
        ForEach(voices) { v in
          option(id: v.id, title: v.name, detail: v.region, symbol: nil)
        }
        option(id: "silent", title: "Silent", detail: nil, symbol: "bell.slash.fill")
      }
      .selectionTick(s.sound ?? "")
    }
  }

  private func option(id: String, title: String, detail: String?, symbol: String?) -> some View {
    let s = model.state
    let selected = (s.sound ?? "classic") == id
    let playing = s.playing == id
    return Button {
      model.send("sound", id)
    } label: {
      HStack(spacing: Theme.Space.md) {
        Group {
          if let symbol {
            Image(systemName: symbol)
          } else {
            PlayingGlyph(playing: playing)
          }
        }
        .tokenFont(Theme.Size.title3, .title3)
        .foregroundColor(palette.text)
        .frame(width: Theme.Control.touch - Theme.Space.sm)
        VStack(alignment: .leading, spacing: 0) {
          Text(title)
            .tokenFont(Theme.Size.body, .body, weight: .semibold)
            .foregroundColor(palette.text)
          if let detail, !detail.isEmpty {
            Text(detail)
              .tokenFont(Theme.Size.subhead, .subheadline)
              .foregroundColor(palette.secondary)
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.85)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, Theme.Space.md)
      .frame(maxWidth: .infinity, minHeight: Theme.Control.touch + Theme.Space.md)
      .modifier(SelectableSurface(selected: selected, palette: palette))
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    .accessibilityHint(id == "silent" ? "Notifications come without a sound" : (playing ? "Stops the preview" : "Chooses it and plays a preview"))
  }
}
