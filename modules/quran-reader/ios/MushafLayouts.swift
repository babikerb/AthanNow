import SwiftUI

// Both layouts place words right to left themselves and are used under a left-to-right layout
// direction, so SwiftUI never mirrors them a second time.

/// A printed mushaf line: words spread to the full width, first word at the right. A line much
/// shorter than the width (the opening pages) is centred instead, at its natural spacing.
struct JustifiedLine: Layout {
  var gap: CGFloat
  var justify: Bool

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let height = subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
    let natural = subviews.reduce(0) { $0 + $1.sizeThatFits(.unspecified).width } + gap * CGFloat(max(0, subviews.count - 1))
    return CGSize(width: proposal.width ?? natural, height: height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    let total = sizes.reduce(0) { $0 + $1.width }
    let count = subviews.count
    let spread = justify && count > 1
    let space = spread ? max(0, (bounds.width - total) / CGFloat(count - 1)) : gap
    let used = total + space * CGFloat(max(0, count - 1))
    var x = spread ? bounds.maxX : bounds.midX + used / 2
    for (index, subview) in subviews.enumerated() {
      x -= sizes[index].width
      subview.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: .unspecified)
      x -= space
    }
  }
}

/// Words flowing right to left into centred lines of a fixed height, for reading zoomed in.
/// Marks a word that must stay on the line of the word before it (an ayah's end marker): a line
/// never begins with one.
struct KeepWithPrevious: LayoutValueKey {
  static let defaultValue = false
}

struct FlowingLines: Layout {
  var gap: CGFloat
  var lineHeight: CGFloat

  private func rows(_ sizes: [CGSize], keep: [Bool], width: CGFloat) -> [[Int]] {
    var rows: [[Int]] = []
    var row: [Int] = []
    var used: CGFloat = 0
    for (index, size) in sizes.enumerated() {
      let needed = row.isEmpty ? size.width : used + gap + size.width
      if !row.isEmpty && needed > width {
        if keep[index], row.count > 1, let last = row.popLast() {
          // An end marker never opens a line: the word before it goes down with it.
          rows.append(row)
          row = [last, index]
          used = sizes[last].width + gap + size.width
        } else {
          rows.append(row)
          row = [index]
          used = size.width
        }
      } else {
        row.append(index)
        used = needed
      }
    }
    if !row.isEmpty { rows.append(row) }
    return rows
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? 320
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    return CGSize(width: width, height: CGFloat(rows(sizes, keep: subviews.map { $0[KeepWithPrevious.self] }, width: width).count) * lineHeight)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    for (r, row) in rows(sizes, keep: subviews.map { $0[KeepWithPrevious.self] }, width: bounds.width).enumerated() {
      let rowWidth = row.reduce(0) { $0 + sizes[$1].width } + gap * CGFloat(max(0, row.count - 1))
      var x = bounds.midX + rowWidth / 2
      let y = bounds.minY + lineHeight * (CGFloat(r) + 0.5)
      for index in row {
        x -= sizes[index].width
        subviews[index].place(at: CGPoint(x: x, y: y), anchor: .leading, proposal: .unspecified)
        x -= gap
      }
    }
  }
}

/// Words flowing right to left into centred rows, each row as tall as its tallest word (for words
/// with their meanings beneath, which can wrap onto two lines), with a space between rows.
struct FlowingRows: Layout {
  var gap: CGFloat
  var rowSpacing: CGFloat

  private func rows(_ sizes: [CGSize], keep: [Bool], width: CGFloat) -> [[Int]] {
    var rows: [[Int]] = []
    var row: [Int] = []
    var used: CGFloat = 0
    for (index, size) in sizes.enumerated() {
      let needed = row.isEmpty ? size.width : used + gap + size.width
      if !row.isEmpty && needed > width {
        if keep[index], row.count > 1, let last = row.popLast() {
          rows.append(row)
          row = [last, index]
          used = sizes[last].width + gap + size.width
        } else {
          rows.append(row)
          row = [index]
          used = size.width
        }
      } else {
        row.append(index)
        used = needed
      }
    }
    if !row.isEmpty { rows.append(row) }
    return rows
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? 320
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    let all = rows(sizes, keep: subviews.map { $0[KeepWithPrevious.self] }, width: width)
    let height = all.reduce(CGFloat(0)) { $0 + ($1.map { sizes[$0].height }.max() ?? 0) } + rowSpacing * CGFloat(max(0, all.count - 1))
    return CGSize(width: width, height: height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    var y = bounds.minY
    for row in rows(sizes, keep: subviews.map { $0[KeepWithPrevious.self] }, width: bounds.width) {
      let rowWidth = row.reduce(0) { $0 + sizes[$1].width } + gap * CGFloat(max(0, row.count - 1))
      let rowHeight = row.map { sizes[$0].height }.max() ?? 0
      var x = bounds.midX + rowWidth / 2
      for index in row {
        x -= sizes[index].width
        // Each word hangs from the top of its row, so the Arabic lines up across the row.
        subviews[index].place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: .unspecified)
        x -= gap
      }
      y += rowHeight + rowSpacing
    }
  }
}

/// The page offsets in the zoomed-in scroll, to tell which page is being read.
struct PageOffsetsKey: PreferenceKey {
  static let defaultValue: [Int: CGFloat] = [:]
  static func reduce(value: inout [Int: CGFloat], nextValue: () -> [Int: CGFloat]) {
    value.merge(nextValue()) { $1 }
  }
}

/// The bounds of the words being explained in the Meaning sheet, gathered so the page can draw one
/// band under each line's run of them instead of a bubble per word.
struct FocusRectsKey: PreferenceKey {
  static let defaultValue: [Anchor<CGRect>] = []
  static func reduce(value: inout [Anchor<CGRect>], nextValue: () -> [Anchor<CGRect>]) {
    value.append(contentsOf: nextValue())
  }
}

/// The bounds of the words of the ayah being held, for its grey band.
struct PressRectsKey: PreferenceKey {
  static let defaultValue: [Anchor<CGRect>] = []
  static func reduce(value: inout [Anchor<CGRect>], nextValue: () -> [Anchor<CGRect>]) {
    value.append(contentsOf: nextValue())
  }
}

/// A word marked while following (missed or changed, or not sure of): its bounds, its place in the
/// mushaf (to tell words side by side), whether it's a mistake, and the text size. Or, reciting from
/// memory, a word still to come (`blank`): a ruled line is drawn where it goes.
struct MarkSpot {
  let anchor: Anchor<CGRect>
  let order: Int
  let mistake: Bool
  let size: CGFloat
  var blank: Bool = false
}

struct MarkKey: PreferenceKey {
  static let defaultValue: [MarkSpot] = []
  static func reduce(value: inout [MarkSpot], nextValue: () -> [MarkSpot]) {
    value.append(contentsOf: nextValue())
  }
}

/// The marked words' soft bands: words side by side on a line, marked alike, share one band.
private struct MarkBands: View {
  let spots: [(rect: CGRect, order: Int, mistake: Bool, size: CGFloat)]
  let dark: Bool

  var body: some View {
    let runs: [(rect: CGRect, mistake: Bool, size: CGFloat)] = spots.sorted { $0.order < $1.order }.reduce(into: []) { out, s in
      if let last = out.last, last.mistake == s.mistake, abs(last.rect.midY - s.rect.midY) < s.size * 0.5,
         spots.contains(where: { $0.order == s.order - 1 }) {
        out[out.count - 1].rect = last.rect.union(s.rect)
      } else {
        out.append((rect: s.rect, mistake: s.mistake, size: s.size))
      }
    }
    ForEach(Array(runs.enumerated()), id: \.offset) { _, run in
      let h = run.size * 1.15
      let color = run.mistake ? (dark ? Theme.Reader.mistakeDark : Theme.Reader.mistakeLight) : (dark ? Theme.Reader.unsureDark : Theme.Reader.unsureLight)
      RoundedRectangle(cornerRadius: run.size * 0.42, style: .continuous)
        .fill(color.opacity(dark ? 0.22 : 0.14))
        .frame(width: run.rect.width + run.size * 0.36, height: h)
        .position(x: run.rect.midX, y: run.rect.midY)
    }
  }
}

/// The page to fill in from memory: a ruled line under where the words still to come go, unbroken
/// along a line's words up to the ayah's end marker, as the range test draws it.
private struct RuledLines: View {
  let spots: [(rect: CGRect, order: Int, size: CGFloat)]
  let dark: Bool

  var body: some View {
    var lastOrder = 0
    let runs: [(rect: CGRect, size: CGFloat)] = spots.sorted { $0.order < $1.order }.reduce(into: []) { out, s in
      if let last = out.last, s.order == lastOrder + 1, abs(last.rect.midY - s.rect.midY) < s.size * 0.5 {
        out[out.count - 1].rect = last.rect.union(s.rect)
      } else {
        out.append((rect: s.rect, size: s.size))
      }
      lastOrder = s.order
    }
    return ForEach(Array(runs.enumerated()), id: \.offset) { _, run in
      Rectangle()
        .fill(Theme.Reader.pressBand.opacity(dark ? 0.36 : 0.32))
        .frame(width: run.rect.width, height: Theme.Space.xxs)
        .position(x: run.rect.midX, y: run.rect.midY + run.size * 0.5)
    }
    .transaction { $0.animation = nil }
  }
}

/// Where the word being recited is, and the lozenge's shape round it: `padX` beyond its sides, `height`
/// tall (0: its own height and `padY` beyond it), corners of `radius` (below 0: round ends).
struct HighlightSpot {
  let anchor: Anchor<CGRect>
  let padX: CGFloat
  let height: CGFloat
  let padY: CGFloat
  let radius: CGFloat
}

/// The word being recited on a page, and on an ayah's last word its end marker with it.
struct HighlightKey: PreferenceKey {
  static let defaultValue: [HighlightSpot] = []
  static func reduce(value: inout [HighlightSpot], nextValue: () -> [HighlightSpot]) {
    value.append(contentsOf: nextValue())
  }
}

/// A word that carries a marker while the reader follows their own recitation: 1 where the
/// recitation began, 2 where it ended (once following stops); with the text size its page is set in.
struct ThreadSpot {
  let anchor: Anchor<CGRect>
  let kind: Int
  let size: CGFloat
  let place: MarkerPlace
}

/// Where a layout has room for a tag between its lines: `pitch`, the distance from one line's middle
/// to the next (the tag goes halfway, above or below); or, where something sits under each word (Word
/// by word's meanings), `edgeGap`, the space above a word's top, and both tags go above.
struct MarkerPlace: Equatable {
  var pitch: CGFloat = 0
  var edgeGap: CGFloat = 0
}

private struct MarkerPlaceKey: EnvironmentKey {
  static let defaultValue = MarkerPlace()
}

extension EnvironmentValues {
  /// Set by each layout of the words: where a recitation's Start and End tags fit.
  var markerPlace: MarkerPlace {
    get { self[MarkerPlaceKey.self] }
    set { self[MarkerPlaceKey.self] = newValue }
  }
}

/// The marked words on a page, while the reader follows their own recitation.
struct ThreadKey: PreferenceKey {
  static let defaultValue: [ThreadSpot] = []
  static func reduce(value: inout [ThreadSpot], nextValue: () -> [ThreadSpot]) {
    value.append(contentsOf: nextValue())
  }
}

/// One tag to draw: its kind (1 start, 2 end), the words it marks, their text size.
private struct MarkerTag: Identifiable {
  let kind: Int
  let rect: CGRect
  let size: CGFloat
  let place: MarkerPlace
  var id: Int { kind }
}

/// Where a recitation began and ended: a dot and a word in its colour, no box, between the lines. Start
/// sits over the word it began on, from the word's start (its right, as Arabic reads); End under the last
/// word, out to its end (its left). Both kept inside the page's width.
private struct RecitationMarker: View {
  let rect: CGRect
  let size: CGFloat
  let place: MarkerPlace
  let end: Bool
  let color: Color
  /// The width it's drawn in (the page's).
  let width: CGFloat

  var body: some View {
    let edge = place.pitch <= 0 && place.edgeGap > 0
    let pitch = place.pitch > 0 ? place.pitch : size * 2.4
    let room = edge ? place.edgeGap * 0.9 / 1.2 : pitch * 0.28
    let font = max(Theme.Size.caption2, min(size * 0.3, room))
    let label = end ? "End" : "Start"
    let dot = font * 0.5
    // About how wide it is (a dot, a gap and the word), to keep it on the page.
    let w = dot + font * 0.3 + font * (end ? 1.75 : 2.45)
    let y = edge ? rect.minY - place.edgeGap / 2 : end ? rect.midY + pitch / 2 : rect.midY - pitch / 2
    let anchorX = end ? rect.minX + w / 2 : rect.maxX - w / 2
    let x = min(max(anchorX, w / 2), max(w / 2, width - w / 2))
    HStack(spacing: font * 0.3) {
      Circle()
        .fill(color)
        .frame(width: dot, height: dot)
      Text(label)
        .font(.system(size: font, weight: .semibold, design: .rounded))
        .foregroundColor(color)
        .fixedSize()
    }
    .environment(\.layoutDirection, .leftToRight)
    .position(x: x, y: y)
  }
}

/// The recitation's lozenge: one shape for the page that springs from word to word, keeping its speed
/// when the next word comes before it has arrived, as the tab bar's selection moves.
private struct HighlightLozenge: View {
  let rect: CGRect
  let radius: CGFloat
  let color: Color
  /// Reduce Motion: the lozenge steps from word to word instead of springing.
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    RoundedRectangle(cornerRadius: radius, style: .continuous)
      .fill(color)
      .frame(width: rect.width, height: rect.height)
      .position(x: rect.midX, y: rect.midY)
      .animation(reduceMotion ? nil : Animation.interpolatingSpring(mass: 1, stiffness: 260, damping: 27), value: rect)
  }
}

/// One rounded band per line across a set of words' bounds.
private struct LineBands: View {
  let rects: [CGRect]
  let color: Color

  var body: some View {
    let lines: [CGRect] = rects.sorted { $0.midY < $1.midY }.reduce(into: []) { out, r in
      if let last = out.last, abs(last.midY - r.midY) < min(last.height, r.height) * 0.5 {
        out[out.count - 1] = last.union(r)
      } else {
        out.append(r)
      }
    }
    ForEach(Array(lines.enumerated()), id: \.offset) { _, r in
      let band = r.insetBy(dx: -r.height * 0.14, dy: r.height * 0.1)
      RoundedRectangle(cornerRadius: band.height * 0.32, style: .continuous)
        .fill(color)
        .frame(width: band.width, height: band.height)
        .position(x: band.midX, y: band.midY)
    }
  }
}

extension View {
  /// Draws, behind the page, one rounded band per line across the words being explained: the whole
  /// ayah (or passage) lit as one, in purple.
  func focusBands(dark: Bool, highlight: Color, ink: Color, accent: Color) -> some View {
    // Where the recitation began and ended, over the page (between the lines, clear of the words).
    overlayPreferenceValue(ThreadKey.self) { spots in
      GeometryReader { g in
        // One tag per kind: a word and its ayah's end marker (lit together) report the same place.
        let tags: [MarkerTag] = [1, 2].compactMap { (kind: Int) -> MarkerTag? in
          let mine = spots.filter { $0.kind == kind }
          guard let first = mine.first else { return nil }
          let r0 = g[first.anchor]
          let rect = mine.dropFirst().map { g[$0.anchor] }
            .filter { abs($0.midY - r0.midY) < r0.height * 0.6 }
            .reduce(r0) { $0.union($1) }
          return MarkerTag(kind: kind, rect: rect, size: first.size, place: first.place)
        }
        let pageWidth = g.size.width
        ForEach(tags) { spot in
          let end = spot.kind == 2
          RecitationMarker(
            rect: spot.rect,
            size: spot.size,
            place: spot.place,
            end: end,
            color: end ? (dark ? Theme.Reader.endDark : Theme.Reader.endLight) : (dark ? Theme.Reader.startDark : Theme.Reader.startLight),
            width: pageWidth
          )
          .transition(.opacity.combined(with: .scale(scale: 0.8)))
        }
      }
      .animation(.easeOut(duration: 0.2), value: spots.map { $0.kind })
      .allowsHitTesting(false)
      .accessibilityHidden(true)
    }
    .backgroundPreferenceValue(MarkKey.self) { spots in
      GeometryReader { g in
        RuledLines(spots: spots.filter { $0.blank }.map { (rect: g[$0.anchor], order: $0.order, size: $0.size) }, dark: dark)
        MarkBands(spots: spots.filter { !$0.blank }.map { (rect: g[$0.anchor], order: $0.order, mistake: $0.mistake, size: $0.size) }, dark: dark)
      }
      .allowsHitTesting(false)
    }
    .backgroundPreferenceValue(HighlightKey.self) { spots in
      GeometryReader { g in
        if let spot = spots.first {
          // The word, with its end marker when that's on the same line (it always is, kept with it).
          let first = g[spot.anchor]
          let r = spots.dropFirst().map { g[$0.anchor] }
            .filter { abs($0.midY - first.midY) < first.height * 0.6 }
            .reduce(first) { $0.union($1) }
          let h = spot.height > 0 ? spot.height : r.height + spot.padY * 2
          HighlightLozenge(
            rect: CGRect(x: r.minX - spot.padX, y: r.midY - h / 2, width: r.width + spot.padX * 2, height: h),
            radius: spot.radius < 0 ? h / 2 : spot.radius,
            color: highlight
          )
          .transition(.opacity)
        }
      }
      .allowsHitTesting(false)
    }
    .backgroundPreferenceValue(FocusRectsKey.self) { anchors in
      GeometryReader { g in
        let rects = anchors.map { g[$0] }.sorted { $0.midY < $1.midY }
        // Words on one line share a middle; each line's run becomes one rectangle.
        let lines: [CGRect] = rects.reduce(into: []) { out, r in
          if let last = out.last, abs(last.midY - r.midY) < min(last.height, r.height) * 0.5 {
            out[out.count - 1] = last.union(r)
          } else {
            out.append(r)
          }
        }
        ForEach(Array(lines.enumerated()), id: \.offset) { _, r in
          let band = r.insetBy(dx: -r.height * 0.14, dy: r.height * 0.1)
          RoundedRectangle(cornerRadius: band.height * 0.32, style: .continuous)
            .fill(Theme.Reader.focusBand.opacity(dark ? 0.28 : 0.16))
            .frame(width: band.width, height: band.height)
            .position(x: band.midX, y: band.midY)
        }
      }
      .allowsHitTesting(false)
    }
    // The ayah being held: a grey band, shown at once.
    .backgroundPreferenceValue(PressRectsKey.self) { anchors in
      GeometryReader { g in
        LineBands(rects: anchors.map { g[$0] }, color: Theme.Reader.pressBand.opacity(dark ? 0.28 : 0.2))
      }
      .allowsHitTesting(false)
    }
  }
}
