import SwiftUI

/// A whole mushaf page drawn small and still, for a picture of it (the Quran home's Continue card):
/// every line fitted into the frame in its own page font, on the given colours. Rendered to an image
/// by `PageSnapshot.png`, so the app shows a plain picture with no live reader inside it.
struct PageSnapshot: View {
  let page: MushafPage
  let size: CGSize
  let theme: ReaderTheme
  @Namespace private var ns

  var body: some View {
    let pad: CGFloat = size.width * 0.06
    let width = size.width - pad * 2
    let lineHeight = (size.height - pad * 2) / CGFloat(max(page.lines.count, 15))
    let ctx = ReaderContext(
      theme: theme, playing: false, current: 0, from: 0, currentPage: -1, currentAyah: 0, wordLevel: false,
      bismillah: 0, focusFrom: 0, focusTo: 0, ns: ns, titles: [], bookmarked: [], interactive: false,
      act: { _, _, _ in }
    )
    VStack(spacing: 0) {
      PageView(page: page, size: width / CGFloat(MushafStore.shared.ref), width: width, lineHeight: lineHeight, ctx: ctx,
               qcf: PageFonts.shared.metrics(page.number))
      Spacer(minLength: 0)
    }
    .padding(pad)
    .frame(width: size.width, height: size.height, alignment: .top)
    .background(theme.background)
    .environment(\.layoutDirection, .leftToRight)
  }

  /// The page as a PNG in the caches folder: its file URL, or nil. Waits a few seconds for the page's
  /// fonts (they may still be downloading) so the picture is of the printed page, not the plain face.
  static func png(page number: Int, width: Double, height: Double, theme: ReaderTheme) async -> String? {
    MushafStore.shared.load()
    await MainActor.run {
      PageFonts.shared.ensure(number)
      PageFonts.shared.ensureTajweed(number)
    }
    for _ in 0..<50 {
      let ready = await MainActor.run {
        (PageFonts.shared.metrics(number) != nil && PageFonts.shared.tajweed[number] != nil) || PageFonts.shared.failed.contains(number)
      }
      if ready { break }
      try? await Task.sleep(nanoseconds: 100_000_000)
    }
    let data: Data? = await MainActor.run {
      guard let page = MushafStore.shared.page(number) else { return nil }
      let renderer = ImageRenderer(content: PageSnapshot(page: page, size: CGSize(width: width, height: height), theme: theme))
      renderer.scale = 3
      return renderer.uiImage?.pngData()
    }
    guard let data else { return nil }
    let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("page-snapshots", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let url = dir.appendingPathComponent("p\(number)-\(UUID().uuidString.prefix(8)).png")
    do {
      try data.write(to: url, options: .atomic)
      return url.absoluteString
    } catch {
      return nil
    }
  }
}
