import SwiftUI

/// A quiet pulse for skeletons: between full and half strength, still under Reduce Motion.
struct SkeletonPulse: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var dim = false

  func body(content: Content) -> some View {
    content
      .opacity(dim ? 0.5 : 1)
      .onAppear {
        guard !reduceMotion else { return }
        withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { dim = true }
      }
  }
}

extension View {
  func skeletonPulse() -> some View { modifier(SkeletonPulse()) }
}

/// One skeleton bar: a rounded line in a faint wash of the page's ink.
struct SkeletonBar: View {
  let theme: ReaderTheme
  var width: CGFloat
  var height: CGFloat

  var body: some View {
    Capsule()
      .fill(theme.ink.opacity(theme.dark ? 0.10 : 0.08))
      .frame(width: max(0, width), height: max(1, height))
  }
}

/// A page still waiting for its printed font, as skeleton lines on the page's own lines: a bar for each
/// line of words (a surah's last line as long as its words), a short one for a header or Bismillah.
struct PageSkeleton: View {
  let page: MushafPage
  let width: CGFloat
  let rows: [(line: MushafLine, height: CGFloat)]
  let theme: ReaderTheme

  /// The page's widest line of words, in ems.
  private var widest: CGFloat {
    let ems = page.lines.compactMap { line -> Double? in
      if case .words(_, let em) = line { return em }
      return nil
    }
    return CGFloat(max(ems.max() ?? 1, 1))
  }

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        bar(row.line, row.height)
          .frame(width: width, height: row.height)
      }
    }
    .skeletonPulse()
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Loading page \(page.number)")
  }

  @ViewBuilder
  private func bar(_ line: MushafLine, _ height: CGFloat) -> some View {
    let thick = min(height * 0.32, Theme.Space.lg)
    switch line {
    case .header:
      RoundedRectangle(cornerRadius: Theme.Radius.sm, style: .continuous)
        .fill(theme.ink.opacity(theme.dark ? 0.10 : 0.08))
        .frame(width: width * 0.8, height: height * 0.6)
    case .bismillah:
      SkeletonBar(theme: theme, width: width * 0.5, height: thick)
    case .words(_, let em):
      // A line set full in print runs the width; a short one (a surah's end) about as long as it is.
      let share = page.number <= 2 ? 0.7 : min(1, max(0.3, CGFloat(em) / widest))
      SkeletonBar(theme: theme, width: width * (share > 0.82 ? 1 : share), height: thick)
    }
  }
}

/// Where a zoomed-in or translation page's text will be, until its font arrives: a few lines.
struct FlowSkeleton: View {
  let width: CGFloat
  let lineHeight: CGFloat
  let theme: ReaderTheme
  var lines = 8

  var body: some View {
    VStack(spacing: lineHeight * 0.6) {
      ForEach(0..<lines, id: \.self) { i in
        SkeletonBar(theme: theme, width: i == lines - 1 ? width * 0.55 : width, height: min(lineHeight * 0.4, Theme.Space.lg))
          .frame(maxWidth: .infinity, alignment: .trailing)
      }
    }
    .frame(width: width)
    .padding(.vertical, lineHeight * 0.5)
    .skeletonPulse()
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Loading")
  }
}
