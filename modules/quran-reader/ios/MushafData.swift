import CoreText
import SwiftUI
import Foundation
import UIKit

/// One word of the mushaf. `word` counts from 1 within its ayah; 0 is the ayah's end marker.
struct MushafWord: Hashable {
  let surah: Int
  let ayah: Int
  let word: Int
  let text: String
  /// The word's glyph in quran.com's QCF V2 font for its page (one to a few characters).
  let glyph: String
  /// The word's English meaning and transliteration (empty for an end marker).
  var meaning: String = ""
  var translit: String = ""

  /// Reading order across the whole Quran. The end marker comes after the ayah's words.
  var order: Int { MushafWord.order(surah, ayah, word) }

  static func order(_ surah: Int, _ ayah: Int, _ word: Int) -> Int {
    surah * 1_000_000 + ayah * 1000 + (word == 0 ? 999 : word)
  }

  var ayahKey: Int { surah * 1000 + ayah }

  /// Where the word falls in the recitation: its own order, except an ayah's end marker, which goes
  /// with the ayah's last word (lit, shown and inked with it).
  var place: Int {
    word == 0 ? MushafWord.order(surah, ayah, MushafStore.shared.lastWord[ayahKey] ?? 999) : order
  }
}

enum MushafLine {
  case header(Int)
  /// The Bismillah opening a surah (by number).
  case bismillah(Int)
  /// The words on the line, and their width in ems in the bundled font.
  case words([MushafWord], Double)
}

struct MushafPage: Identifiable {
  let number: Int
  let lines: [MushafLine]
  var id: Int { number }

  /// The page as its surah openings and its ayahs, each ayah's words together (pages hold whole ayahs).
  var blocks: [PageBlock] {
    var out: [PageBlock] = []
    for line in lines {
      switch line {
      case .header(let s): out.append(.header(s))
      case .bismillah(let s): out.append(.bismillah(s))
      case .words(let words, _):
        for word in words {
          if case .ayah(let key, let list) = out.last, key == word.ayahKey {
            out[out.count - 1] = .ayah(key, list + [word])
          } else {
            out.append(.ayah(word.ayahKey, [word]))
          }
        }
      }
    }
    return out
  }
}

enum PageBlock {
  case header(Int)
  case bismillah(Int)
  case ayah(Int, [MushafWord])
}

/// Marker class for finding this module's resources.
final class MushafBundleMarker {}

enum MushafResources {
  static let bundle: Bundle = {
    for candidate in [Bundle(for: MushafBundleMarker.self), Bundle.main] {
      if let url = candidate.url(forResource: "QuranReaderResources", withExtension: "bundle"), let bundle = Bundle(url: url) {
        return bundle
      }
    }
    return Bundle.main
  }()

  static func url(_ name: String, _ ext: String) -> URL? {
    bundle.url(forResource: name, withExtension: ext) ?? Bundle.main.url(forResource: name, withExtension: ext)
  }
}

/// The bundled fonts, registered for this process: KFGQPC HAFS Uthmanic Script v18 (the text when
/// a page's own font isn't there yet), and two from the Quranic Universal Library: its common font
/// (the surah header's frame, and the line-wide Bismillah) and its surah name font v2 (each surah's
/// name, with سورة, in calligraphy).
enum MushafFont {
  private(set) static var name = "KFGQPCHAFSUthmanicScript-Regula"
  private(set) static var surahName = "surah-name-v2"
  /// The Quranic Universal Library's common font: its U+FDFD is the printed page's line-wide Bismillah.
  private(set) static var common = "quran-common"
  private static var registered = false

  static func register() {
    if registered { return }
    registered = true
    if let n = registerBundled("UthmanicHafs") { name = n }
    if let n = registerBundled("SurahName") { surahName = n }
    if let n = registerBundled("QuranCommon") { common = n }
  }

  private static func registerBundled(_ file: String) -> String? {
    guard let url = MushafResources.url(file, "ttf"),
          let provider = CGDataProvider(url: url as CFURL),
          let font = CGFont(provider),
          let postScript = font.postScriptName else { return nil }
    CTFontManagerRegisterGraphicsFont(font, nil)
    return postScript as String
  }
}

/// All 604 pages, loaded once from the bundled mushaf.json (scripts/build-mushaf-words.py).
final class MushafStore {
  static let shared = MushafStore()

  private(set) var pages: [MushafPage] = []
  /// The line width (in ems, gaps included) pages are sized to.
  private(set) var ref: Double = 21.2
  private(set) var names: [String] = []
  /// Each ayah's words, joined, by `ayahKey`.
  private(set) var ayahText: [Int: String] = [:]
  /// The page each ayah is printed on, by `ayahKey`.
  private(set) var ayahPage: [Int: Int] = [:]
  /// Each ayah's last word (before its end marker), by `ayahKey`.
  private(set) var lastWord: [Int: Int] = [:]
  /// Saheeh International, every ayah in order (bundled translation.json), and where each surah's
  /// ayahs begin in it.
  private(set) var translations: [String] = []
  private var surahStart: [Int] = []
  private(set) var bismillah = "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ"
  private(set) var loaded = false
  private let lock = NSLock()

  func load() {
    lock.lock()
    defer { lock.unlock() }
    if loaded { return }
    defer { loaded = true }
    guard let url = MushafResources.url("mushaf", "json"),
          let data = try? Data(contentsOf: url),
          let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
    ref = (root["ref"] as? NSNumber)?.doubleValue ?? ref
    names = root["names"] as? [String] ?? []

    var words: [Int: [String]] = [:]
    var out: [MushafPage] = []
    let raw = root["pages"] as? [[[String: Any]]] ?? []
    for (index, lines) in raw.enumerated() {
      var parsed: [MushafLine] = []
      var opening = 0
      for line in lines {
        if let surah = line["h"] as? NSNumber {
          opening = surah.intValue
          parsed.append(.header(surah.intValue))
        } else if line["b"] != nil {
          parsed.append(.bismillah(opening))
        } else {
          let list = (line["w"] as? [[Any]]) ?? []
          var lineWords: [MushafWord] = []
          lineWords.reserveCapacity(list.count)
          for item in list {
            guard item.count >= 4,
                  let s = (item[0] as? NSNumber)?.intValue,
                  let a = (item[1] as? NSNumber)?.intValue,
                  let w = (item[2] as? NSNumber)?.intValue,
                  let t = item[3] as? String else { continue }
            let word = MushafWord(
              surah: s, ayah: a, word: w, text: t,
              glyph: item.count > 4 ? (item[4] as? String ?? "") : "",
              meaning: item.count > 5 ? (item[5] as? String ?? "") : "",
              translit: item.count > 6 ? (item[6] as? String ?? "") : ""
            )
            lineWords.append(word)
            words[word.ayahKey, default: []].append(t)
            if ayahPage[word.ayahKey] == nil { ayahPage[word.ayahKey] = index + 1 }
            if w > 0 { lastWord[word.ayahKey] = max(lastWord[word.ayahKey] ?? 0, w) }
          }
          parsed.append(.words(lineWords, (line["e"] as? NSNumber)?.doubleValue ?? 0))
        }
      }
      out.append(MushafPage(number: index + 1, lines: parsed))
    }
    // The end marker held to the last word by a space that doesn't break: it never opens a line of its own
    // (in the shared picture, the ayah's sheet).
    ayahText = words.mapValues { list in
      guard list.count > 1, let marker = list.last else { return list.joined(separator: " ") }
      return list.dropLast().joined(separator: " ") + "\u{00A0}" + marker
    }
    // Each surah's ayah count, from the highest ayah seen in it.
    var counts = [Int](repeating: 0, count: 115)
    for key in words.keys {
      let s = key / 1000
      if s >= 1 && s <= 114 { counts[s] = max(counts[s], key % 1000) }
    }
    var start = [Int](repeating: 0, count: 116)
    for s in 1...114 { start[s + 1] = start[s] + counts[s] }
    surahStart = start
    if let url = MushafResources.url("translation", "json"),
       let data = try? Data(contentsOf: url),
       let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
       let list = json["ayahs"] as? [String] {
      translations = list
    }
    if let first = words[1001] { bismillah = first.dropLast().joined(separator: " ") }
    pages = out
  }

  /// An ayah's Saheeh International translation.
  func translation(_ surah: Int, _ ayah: Int) -> String {
    guard surah >= 1, surah <= 114, surahStart.count > surah else { return "" }
    let index = surahStart[surah] + ayah - 1
    return index >= 0 && index < translations.count ? translations[index] : ""
  }

  func page(_ number: Int) -> MushafPage? {
    number >= 1 && number <= pages.count ? pages[number - 1] : nil
  }

  func name(_ surah: Int) -> String {
    surah >= 1 && surah <= names.count ? names[surah - 1] : ""
  }
}

/// quran.com's QCF V2 fonts, one per page, which draw the printed Madani page exactly: each word is
/// one glyph made to fill its line. Downloaded the first time a page is opened and kept in Caches;
/// until then the page is set in KFGQPC Hafs instead.
final class PageFonts: ObservableObject {
  static let shared = PageFonts()

  struct Metrics {
    let name: String
    /// Each word line's width at 100 pt, in the page's order.
    let lines: [CGFloat]
    var widest: CGFloat { lines.max() ?? 1 }
  }

  @Published private(set) var fonts: [Int: Metrics] = [:]
  private var loading = Set<Int>()
  /// Pages whose font could not be fetched (offline): they show in the plain face, not a spinner.
  @Published private(set) var failed = Set<Int>()
  private let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("qcf-v4", isDirectory: true)

  func metrics(_ page: Int) -> Metrics? { fonts[page] }

  // MARK: Tajweed

  /// Each page's font in full colour, loaded (not registered: it shares its name with the plain one).
  @Published private(set) var tajweed: [Int: CTFontDescriptor] = [:]
  private var tajweedLoading = Set<Int>()

  /// The page's coloured font at a size, in the palette for a light or dark page, its plain letters in
  /// the page's own ink. With `rulesInInk` the tajweed colours go to ink too and only the ayah markers
  /// keep their colours (the look of every page, tajweed on or off). Nil until it has loaded (the plain
  /// font shows meanwhile).
  func tajweedFont(_ page: Int, size: CGFloat, dark: Bool, ink: UIColor, rulesInInk: Bool = false) -> Font? {
    guard let base = tajweed[page] else {
      ensureTajweed(page)
      return nil
    }
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    ink.getRed(&r, green: &g, blue: &b, alpha: &a)
    let key = "\(page)|\(Int(size * 10))|\(dark)|\(rulesInInk)|\(Int(r * 255)),\(Int(g * 255)),\(Int(b * 255))"
    if let cached = tajweedCache[key] { return cached }
    var desc = base
    // Palette 0 is for light pages, 1 for dark. Entries 0, 13 and 14 are the plain letters. The palette
    // keys are looked up at run time (the Swift SDK does not expose them); without them the font's own
    // colours show.
    if let paletteKey = PageFonts.coreTextKey("kCTFontPaletteAttribute"),
       let coloursKey = PageFonts.coreTextKey("kCTFontPaletteColorsAttribute") {
      let cg = ink.cgColor
      // 0, 13 and 14 are the letters; 1 to 9 and 15 the tajweed rules; 10 to 12 the ayah markers.
      var colours: [NSNumber: CGColor] = [0: cg, 13: cg, 14: cg]
      for rule in TajweedKey.rules {
        let own = UIColor(dark ? rule.dark : rule.light).cgColor
        for i in rule.entries { colours[NSNumber(value: i)] = rulesInInk ? cg : own }
      }
      if dark {
        // The ayah end marker as light pages draw it (a quiet disc in an ink frame, the number in ink),
        // not the dark palette's teal and gold: its jewel, crown and fill recoloured for a dark page.
        colours[NSNumber(value: 10)] = UIColor(Theme.Reader.ayahMarkerJewelDark).cgColor
        colours[NSNumber(value: 11)] = UIColor(Theme.Reader.ayahMarkerCrownDark).cgColor
        colours[NSNumber(value: 12)] = UIColor(Theme.Reader.ayahMarkerFillDark).cgColor
      }
      let attrs: [String: Any] = [paletteKey as String: NSNumber(value: dark ? 1 : 0), coloursKey as String: colours]
      desc = CTFontDescriptorCreateCopyWithAttributes(base, attrs as CFDictionary)
    }
    let font = Font(CTFontCreateWithFontDescriptor(desc, size, nil))
    if tajweedCache.count > 400 { tajweedCache.removeAll() }
    tajweedCache[key] = font
    return font
  }
  /// A CoreText attribute key by its symbol name, if this iOS has it.
  static func coreTextKey(_ name: String) -> CFString? {
    guard let handle = dlopen(nil, RTLD_NOW), let sym = dlsym(handle, name) else { return nil }
    return sym.assumingMemoryBound(to: CFString.self).pointee
  }

  /// Fonts already made, by page, size, palette and ink: every word of a page asks for the same one.
  private var tajweedCache: [String: Font] = [:]

  func ensureTajweed(_ page: Int) {
    guard page >= 1, page <= 604, tajweed[page] == nil, !tajweedLoading.contains(page) else { return }
    tajweedLoading.insert(page)
    let file = dir.appendingPathComponent("p\(page).tajweed.ttf")
    DispatchQueue.global(qos: .userInitiated).async {
      if !FileManager.default.fileExists(atPath: file.path),
         let url = URL(string: "https://verses.quran.foundation/fonts/quran/hafs/v4/colrv1/ttf/p\(page).ttf"),
         let data = try? Data(contentsOf: url), data.count > 10_000 {
        try? data.write(to: file, options: .atomic)
      }
      let desc = (try? Data(contentsOf: file)).flatMap { CTFontManagerCreateFontDescriptorFromData($0 as CFData) }
      DispatchQueue.main.async {
        self.tajweedLoading.remove(page)
        if let desc { self.tajweed[page] = desc }
      }
    }
  }

  /// This page and the ones either side, nearest first.
  func prepare(around page: Int) {
    for p in [page, page - 1, page + 1, page - 2, page + 2] { ensure(p) }
  }

  func ensure(_ page: Int) {
    guard page >= 1, page <= 604, fonts[page] == nil, !loading.contains(page) else { return }
    loading.insert(page)
    if failed.contains(page) { failed.remove(page) }
    let file = dir.appendingPathComponent("p\(page).ttf")
    let dir = self.dir
    DispatchQueue.global(qos: .userInitiated).async {
      try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      if !FileManager.default.fileExists(atPath: file.path) {
        // quran.com's QCF V4 page fonts: cut for the 1441 printing's lines, which this mushaf
        // follows, so each line's words fill it as printed. They carry tajweed colours; those
        // tables are switched off, so the page is drawn in its own ink.
        guard let url = URL(string: "https://verses.quran.foundation/fonts/quran/hafs/v4/colrv1/ttf/p\(page).ttf"),
              let data = try? Data(contentsOf: url), data.count > 10_000 else {
          DispatchQueue.main.async {
            self.loading.remove(page)
            self.failed.insert(page)
          }
          return
        }
        try? PageFonts.withoutColour(data).write(to: file, options: .atomic)
        // The font as published, colours and all, for tajweed.
        try? data.write(to: dir.appendingPathComponent("p\(page).tajweed.ttf"), options: .atomic)
      }
      let metrics = PageFonts.register(file, page: page)
      if metrics == nil { try? FileManager.default.removeItem(at: file) }
      DispatchQueue.main.async {
        self.loading.remove(page)
        if let metrics { self.fonts[page] = metrics } else { self.failed.insert(page) }
      }
    }
  }

  /// The font with its colour tables (COLR, CPAL) renamed so they're ignored: each glyph's plain
  /// outline is drawn, in the text's colour. The renamed tags keep the table directory in order.
  static func withoutColour(_ data: Data) -> Data {
    var bytes = [UInt8](data)
    guard bytes.count > 12 else { return data }
    let count = Int(bytes[4]) << 8 | Int(bytes[5])
    for i in 0..<count {
      let at = 12 + i * 16
      guard at + 4 <= bytes.count else { break }
      let tag = String(bytes: bytes[at..<at + 4], encoding: .ascii)
      if tag == "COLR" { bytes[at + 3] = UInt8(ascii: "Q") }
      if tag == "CPAL" { bytes[at + 3] = UInt8(ascii: "K") }
    }
    return Data(bytes)
  }

  private static func register(_ url: URL, page: Int) -> Metrics? {
    guard let provider = CGDataProvider(url: url as CFURL),
          let font = CGFont(provider),
          let postScript = font.postScriptName else { return nil }
    let name = postScript as String
    // Registering again (a second reader, a reload) fails harmlessly; the font is already there.
    CTFontManagerRegisterGraphicsFont(font, nil)
    guard let ui = UIFont(name: name, size: 100), let data = MushafStore.shared.page(page) else { return nil }
    var lines: [CGFloat] = []
    for line in data.lines {
      if case .words(let words, _) = line {
        let width = words.reduce(CGFloat(0)) { sum, word in
          sum + (word.glyph as NSString).size(withAttributes: [.font: ui]).width
        }
        lines.append(width)
      }
    }
    return Metrics(name: name, lines: lines)
  }
}
