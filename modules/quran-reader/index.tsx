import { Host } from '@expo/ui/swift-ui';
import { requireNativeView } from 'expo';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

export type ReaderAction = 'meaning' | 'play' | 'repeat' | 'bookmark' | 'unbookmark' | 'recite';

export interface WordRef {
  surah: number;
  ayah: number;
  /** From 1 within the ayah. */
  word: number;
}

/** A word marked while following a recitation from the microphone. */
export interface WordMark extends WordRef {
  /** `peeked`: shown while reciting from memory because the reciter asked to see it (counted as a mistake). */
  kind: 'missed' | 'wrong' | 'unsure' | 'peeked';
}

// One colour for every mistake: said differently, left out or peeked at, all red.
const MARK_KIND = { missed: 2, wrong: 2, unsure: 3, peeked: 2 } as const;

export interface QuranReaderProps {
  style?: StyleProp<ViewStyle>;
  /** The page to show. Applied on first show and whenever `pageNonce` changes. */
  page: number;
  pageNonce: number;
  dark: boolean;
  /** While audio plays: the word being recited (under the glass) and where the recitation began. */
  current?: WordRef | null;
  from?: WordRef | null;
  /** While a surah's Bismillah is recited, before its first ayah: that surah, its Bismillah lit whole. */
  bismillahSurah?: number;
  /** Zoomed in, keep the recited word in view. */
  follow: boolean;
  /** Following a recitation: words missed, changed, or not sure of. */
  marks?: WordMark[];
  /** Reciting from memory: the words after `current` are blank until recited (marks still show). */
  hideAhead?: boolean;
  /** Following the reader's own recitation: a "Start" tag over the word they began on. */
  thread?: boolean;
  /** Following has stopped: no lozenge on the last word recited, an "End" tag under it instead. */
  ended?: boolean;
  topInset: number;
  /** The safe area at the sides (landscape's notch and corners). */
  sideInset?: number;
  /** The reader's controls are over the page: its own head and number step aside. */
  chromeShown?: boolean;
  bottomInset: number;
  surahTitles: string[];
  bookmarkedPages: number[];
  /** Following a recitation is possible in this build: the ayah sheet offers Recite. */
  canRecite?: boolean;
  onPageChange: (page: number) => void;
  onTap: () => void;
  onAction: (action: ReaderAction, surah: number, ayah: number, page: number) => void;
  onZoomChange?: (zoomed: boolean) => void;
  /** A still snapshot of the page's opening lines, with no gestures or menus. */
  preview?: boolean;
  /** With preview: the whole page drawn small, as a thumbnail. */
  thumbnail?: boolean;
  /** Ayahs being explained (the Meaning sheet), from and to as surah * 1000 + ayah: a soft tint. */
  focusFrom?: number;
  focusTo?: number;
  /** An ayah to point out (surah * 1000 + ayah), boxed in grey for a few seconds each time `flashNonce` changes. */
  flashAyah?: number;
  flashNonce?: number;
  /** Tajweed colouring on the printed page. */
  tajweed?: boolean;
  /** Mushaf (the printed page), Translation (each ayah with its meaning) or Word by word. */
  view?: ReaderView;
  pageColor?: PageColor;
  textTone?: TextTone;
  /** The flowing text's size, 1 being the page's own. */
  textScale?: number;
  showTranslit?: boolean;
  /** The app's colours (#RRGGBB): the page's background, its text, and the accent for what's recited. */
  backgroundHex?: string;
  inkHex?: string;
  accentHex?: string;
  /** The colour recited words turn (the accent is the highlight on the word being recited). */
  recitedHex?: string;
  /** The app's sheet colours for the held ayah's sheet: "bg,surface1,surface2,text,textSecondary,glyphQuiet,hairline". */
  sheetColors?: string;
  /** Pinching in the flowing views asks for a new text size. */
  onTextScale?: (scale: number) => void;
}

export type ReaderView = 'mushaf' | 'translation' | 'words';
export type PageColor = 'night' | 'charcoal' | 'sepia' | 'paper';
export type TextTone = 'standard' | 'soft' | 'warm';

type NativeProps = Omit<QuranReaderProps, 'current' | 'from' | 'marks' | 'onPageChange' | 'onTap' | 'onAction' | 'onZoomChange' | 'onTextScale'> & {
  onTextScale: (e: { nativeEvent: { scale: number } }) => void;
  highlighting: boolean;
  /** Each mark as the word's order (surah * 1e6 + ayah * 1e3 + word) * 10 + kind. */
  marks: number[];
  curSurah: number;
  curAyah: number;
  curWord: number;
  fromSurah: number;
  fromAyah: number;
  fromWord: number;
  onPageChange: (e: { nativeEvent: { page: number } }) => void;
  onTap: () => void;
  onAction: (e: { nativeEvent: { action: ReaderAction; surah: number; ayah: number; page: number } }) => void;
  onZoomChange: (e: { nativeEvent: { zoomed: boolean } }) => void;
};

const NativeReader: React.ComponentType<NativeProps> | null = Platform.OS === 'ios' ? requireNativeView('QuranReader') : null;
const NativeModule =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<{
        ayah: (surah: number, ayah: number) => { arabic: string; translation: string };
        copyText?: (text: string) => void;
        drawsFlowHead?: () => boolean;
        passageWords?: (fromSurah: number, fromAyah: number, toSurah: number, toAyah: number) => Promise<{ surah: number; ayah: number; word: number; glyph: string; text: string; font: string }[]>;
        requestReview?: () => void;
        passageImageFile?: (surah: number, from: number, to: number, title: string, background: string, ink: string, accent: string, dark: boolean) => Promise<string | null>;
        shareAyah?: (surah: number, ayah: number, title: string, asImage: boolean, background: string, ink: string, accent: string, dark: boolean) => void;
        ayahImageFile?: (surah: number, ayah: number, title: string, background: string, ink: string, accent: string, dark: boolean) => Promise<string | null>;
        pageImageFile?: (page: number, width: number, height: number, background: string, ink: string, accent: string, dark: boolean) => Promise<string | null>;
      }>('QuranReader')
    : null;

/** Whether this build's scrolling layouts draw their own running head and page number, as the printed page does. */
export const drawsFlowHead = !!NativeModule?.drawsFlowHead;

/** Whether this build can share an ayah as the image card (builds before it can only share text). */
export const canShareAyahImage = !!NativeModule?.shareAyah;

/**
 * Shares an ayah through the iOS share sheet, as the image card or as text. Returns false where the
 * build can't, so the caller can share text its own way.
 */
export function shareAyah(opts: { surah: number; ayah: number; title: string; asImage: boolean; colors: { bg: string; text: string; accent: string }; dark: boolean }): boolean {
  if (!NativeModule?.shareAyah) return false;
  try {
    NativeModule.shareAyah(opts.surah, opts.ayah, opts.title, opts.asImage, opts.colors.bg, opts.colors.text, opts.colors.accent, opts.dark);
    return true;
  } catch {
    return false;
  }
}

/** Asks iOS for its App Store rating prompt (it decides whether to show it). False in builds without it. */
export function requestReview(): boolean {
  if (!NativeModule?.requestReview) return false;
  try {
    NativeModule.requestReview();
    return true;
  } catch {
    return false;
  }
}

/** Puts text on the clipboard. False in builds without it. */
export function copyText(text: string): boolean {
  if (!NativeModule?.copyText) return false;
  try {
    NativeModule.copyText(text);
    return true;
  } catch {
    return false;
  }
}

/** The ayah's image card as a PNG file URL (for React Native's share sheet), or null where it can't be made. */
export async function ayahImageFile(opts: { surah: number; ayah: number; title: string; colors: { bg: string; text: string; accent: string }; dark: boolean }): Promise<string | null> {
  if (!NativeModule?.ayahImageFile) return null;
  try {
    return await NativeModule.ayahImageFile(opts.surah, opts.ayah, opts.title, opts.colors.bg, opts.colors.text, opts.colors.accent, opts.dark);
  } catch {
    return null;
  }
}

/** Whether this build can draw a passage of a few ayahs as one image card. */
export const canSharePassageImage = !!NativeModule?.passageImageFile;

/** A passage's image card (ayahs from to to), or null where this build can't draw one. */
export async function passageImageFile(opts: { surah: number; from: number; to: number; title: string; colors: { bg: string; text: string; accent: string }; dark: boolean }): Promise<string | null> {
  if (!NativeModule?.passageImageFile) return null;
  try {
    return await NativeModule.passageImageFile(opts.surah, opts.from, opts.to, opts.title, opts.colors.bg, opts.colors.text, opts.colors.accent, opts.dark);
  } catch {
    return null;
  }
}

/** A whole page as a still picture, its file URL (null where it can't be drawn). */
export async function pageImageFile(opts: { page: number; width: number; height: number; colors: { bg: string; text: string; accent: string }; dark: boolean }): Promise<string | null> {
  if (!NativeModule?.pageImageFile) return null;
  try {
    return await NativeModule.pageImageFile(opts.page, opts.width, opts.height, opts.colors.bg, opts.colors.text, opts.colors.accent, opts.dark);
  } catch {
    return null;
  }
}

/** A passage's words from the bundled mushaf, each with its page font's name (empty without it: set it
 *  in HAFS_FONT from its text). Null on builds without it. */
export async function passageWords(from: { surah: number; ayah: number }, to: { surah: number; ayah: number }) {
  if (!NativeModule?.passageWords) return null;
  try {
    return await NativeModule.passageWords(from.surah, from.ayah, to.surah, to.ayah);
  } catch {
    return null;
  }
}

/** An ayah's text (KFGQPC Hafs) and its Saheeh International translation, from the bundled data. */
export function ayahText(surah: number, ayah: number): { arabic: string; translation: string } {
  try {
    const t = NativeModule?.ayah(surah, ayah) ?? { arabic: '', translation: '' };
    // The end-of-ayah mark held to the last word (a no-break space), so it never wraps onto a line
    // of its own.
    // Without the rub el hizb mark (\u06DE) that opens an ayah starting a quarter of a juz.
    return { ...t, arabic: t.arabic.replace(/^[\u06DE\u06E9]\s*/, '').replace(/\s+(\S+)\s*$/, '\u00A0$1') };
  } catch {
    return { arabic: '', translation: '' };
  }
}

/** The font the reader registers for KFGQPC Hafs text, usable from React Native once the reader has loaded. */
export const HAFS_FONT = 'KFGQPCHAFSUthmanicScript-Regula';

/** The native mushaf (modules/quran-reader/ios). iOS only. */
export function QuranReader({ current, from, marks, onPageChange, onTap, onAction, onZoomChange, onTextScale, style, ...rest }: QuranReaderProps) {
  if (!NativeReader) return <View style={style} />;
  const cur = current ?? null;
  const start = from ?? cur;
  // A SwiftUI view mounts inside @expo/ui's Host, which hosts it in the React Native tree. The Host
  // ignores the safe area: the reader gets its insets from the screen instead.
  return (
    <Host style={style} ignoreSafeArea="all">
      <NativeReader
        {...rest}
        highlighting={!!cur}
        marks={(marks ?? []).map((m) => (m.surah * 1_000_000 + m.ayah * 1000 + m.word) * 10 + MARK_KIND[m.kind])}
        curSurah={cur?.surah ?? 0}
        curAyah={cur?.ayah ?? 0}
        curWord={cur?.word ?? 0}
        fromSurah={start?.surah ?? 0}
        fromAyah={start?.ayah ?? 0}
        fromWord={start?.word ?? 0}
        onPageChange={(e) => onPageChange(e.nativeEvent.page)}
        onTap={() => onTap()}
        onAction={(e) => onAction(e.nativeEvent.action, e.nativeEvent.surah, e.nativeEvent.ayah, e.nativeEvent.page)}
        onZoomChange={(e) => onZoomChange?.(e.nativeEvent.zoomed)}
        onTextScale={(e) => onTextScale?.(e.nativeEvent.scale)}
      />
    </Host>
  );
}

// Optional: a build from before the AirPlay view simply goes without the button.
const NativeAirPlay: React.ComponentType<{ tintHex: string; style?: StyleProp<ViewStyle> }> | null = (() => {
  if (Platform.OS !== 'ios') return null;
  try {
    const views = (globalThis as { expo?: { getViewConfig?: (m: string, v?: string) => unknown } }).expo?.getViewConfig?.('QuranReader', 'AirPlayView');
    if (views === null) return null;
    return requireNativeView('QuranReader', 'AirPlayView');
  } catch {
    return null;
  }
})();

/** Apple's AirPlay picker, as a 44 point button. */
export function AirPlayButton({ tint, style }: { tint: string; style?: StyleProp<ViewStyle> }) {
  if (!NativeAirPlay) return null;
  return (
    // Clear of the safe area: near the home indicator, SwiftUI would otherwise lift it out of line.
    <Host style={[{ width: 44, height: 44 }, style]} ignoreSafeArea="all">
      <NativeAirPlay tintHex={tint} />
    </Host>
  );
}

export interface ReciterMenuItem {
  id: string;
  title: string;
  /** The face's address; left out of every item while the app has no pictures to show. */
  picture?: string;
  chosen: boolean;
}

// Optional: a build from before the reciter menu has none (the app opens its list of reciters instead).
const NativeReciterMenu: React.ComponentType<{
  items: ReciterMenuItem[];
  scheme: string;
  menuLabel: string;
  menuHint: string;
  onChoose: (e: { nativeEvent: { id: string } }) => void;
  style?: StyleProp<ViewStyle>;
}> | null = (() => {
  if (Platform.OS !== 'ios') return null;
  try {
    const views = (globalThis as { expo?: { getViewConfig?: (m: string, v?: string) => unknown } }).expo?.getViewConfig?.('QuranReader', 'ReciterMenuView');
    if (views === null) return null;
    return requireNativeView('QuranReader', 'ReciterMenuView');
  } catch {
    return null;
  }
})();

export const hasReciterMenu = NativeReciterMenu != null;

/**
 * The reciters as the system's own pull-down menu (the glass the contents open in), each with their
 * face, the chosen one ticked: a clear button to lay over what it opens from.
 */
export function ReciterMenu({
  items,
  scheme,
  label,
  hint,
  onChoose,
  style,
}: {
  items: ReciterMenuItem[];
  scheme?: 'light' | 'dark';
  label: string;
  hint?: string;
  onChoose: (id: string) => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (!NativeReciterMenu) return null;
  return (
    <NativeReciterMenu
      items={items}
      scheme={scheme ?? ''}
      menuLabel={label}
      menuHint={hint ?? ''}
      onChoose={(e) => onChoose(e.nativeEvent.id)}
      style={style}
    />
  );
}

// Optional: a build from before the search bar goes without it (the app shows its own field).
const NativeSearchBar: React.ComponentType<{
  placeholder: string;
  tint: string;
  clearNonce: number;
  onChangeText: (e: { nativeEvent: { text: string } }) => void;
  onSubmit: (e: { nativeEvent: { text: string } }) => void;
  onFocusChange: (e: { nativeEvent: { focused: boolean } }) => void;
  style?: StyleProp<ViewStyle>;
}> | null = (() => {
  if (Platform.OS !== 'ios') return null;
  try {
    const views = (globalThis as { expo?: { getViewConfig?: (m: string, v?: string) => unknown } }).expo?.getViewConfig?.('QuranReader', 'SearchBarView');
    if (views === null) return null;
    return requireNativeView('QuranReader', 'SearchBarView');
  } catch {
    return null;
  }
})();

export const hasSearchBar = NativeSearchBar != null;

/** UIKit's own search bar: the rounded field, its clear button, and Cancel while it's in use. */
export function SearchBar({
  placeholder,
  tint,
  clearNonce = 0,
  onChangeText,
  onSubmit,
  onFocusChange,
  style,
}: {
  placeholder: string;
  tint: string;
  /** Empties the field each time it changes. */
  clearNonce?: number;
  onChangeText: (text: string) => void;
  onSubmit?: (text: string) => void;
  onFocusChange?: (focused: boolean) => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (!NativeSearchBar) return null;
  return (
    <NativeSearchBar
      placeholder={placeholder}
      tint={tint}
      clearNonce={clearNonce}
      onChangeText={(e) => onChangeText(e.nativeEvent.text)}
      onSubmit={(e) => onSubmit?.(e.nativeEvent.text)}
      onFocusChange={(e) => onFocusChange?.(e.nativeEvent.focused)}
      style={style}
    />
  );
}

// Optional: a build from before the search view goes without it (the app shows nothing to search with).
const NativeQuranSearch: React.ComponentType<{
  content: string;
  placeholder: string;
  query: string;
  queryNonce: number;
  backgroundHex: string;
  inkHex: string;
  secondaryHex: string;
  accentHex: string;
  dark: boolean;
  panel?: boolean;
  closable?: boolean;
  overlay?: boolean;
  originX?: number;
  originY?: number;
  originWidth?: number;
  originHeight?: number;
  topInset?: number;
  bottomInset?: number;
  sideInset?: number;
  onQuery: (e: { nativeEvent: { text: string } }) => void;
  onSelect: (e: { nativeEvent: { id: string } }) => void;
  onClear: () => void;
  onClose: () => void;
  style?: StyleProp<ViewStyle>;
}> | null = (() => {
  if (Platform.OS !== 'ios') return null;
  try {
    const views = (globalThis as { expo?: { getViewConfig?: (m: string, v?: string) => unknown } }).expo?.getViewConfig?.('QuranReader', 'QuranSearchView');
    if (views === null) return null;
    return requireNativeView('QuranReader', 'QuranSearchView');
  } catch {
    return null;
  }
})();

export const hasQuranSearch = NativeQuranSearch != null;

/** A run of text, marked if it holds what was searched for. */
export type SearchRun = { t: string; hit: boolean };
/** One result: a jump, a surah, an ayah or a recent search. */
export type SearchRow = {
  id: string;
  kind: 'jump' | 'surah' | 'ayah' | 'recent';
  title?: string;
  subtitle?: string;
  detail?: string;
  symbol?: string;
  number?: number;
  arabicName?: string;
  current?: boolean;
  arabic?: SearchRun[];
  english?: SearchRun[];
};
export type SearchContent = {
  sections: { title: string; rows: SearchRow[]; clearable?: boolean }[];
  busy?: boolean;
  empty?: { title: string; message: string; symbol: string } | null;
};

/**
 * Search as iOS does it: a large title, the system's search bar (active as it opens), and the results
 * as a plain native list. The app works out the results; this shows them and reports what's typed.
 */
export function QuranSearch({
  content,
  placeholder,
  query,
  queryNonce,
  colors,
  dark,
  onQuery,
  onSelect,
  onClear,
  onClose,
  panel,
  closable = true,
  overlay,
  style,
}: {
  content: SearchContent;
  placeholder: string;
  /** Put into the search bar each time queryNonce changes (a recent search tapped). */
  query: string;
  queryNonce: number;
  colors: { bg: string; text: string; secondary: string; accent: string };
  dark: boolean;
  onQuery: (text: string) => void;
  onSelect: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
  /** Only the results, on a rounded panel of the system's material: the field is the app's own. */
  panel?: boolean;
  /** A round close at the top right; off where search is a tab of its own. */
  closable?: boolean;
  /** Search over the reader's page, grown out of the search button at `origin` (its frame on screen).
   *  The host covers the screen; the insets are the safe area's. */
  overlay?: { origin: { x: number; y: number; width: number; height: number }; topInset: number; bottomInset: number; sideInset: number };
  style?: StyleProp<ViewStyle>;
}) {
  if (!NativeQuranSearch) return null;
  return (
    <Host style={[{ flex: 1 }, style]} ignoreSafeArea={overlay ? 'all' : undefined}>
      <NativeQuranSearch
        content={JSON.stringify(content)}
        placeholder={placeholder}
        query={query}
        queryNonce={queryNonce}
        backgroundHex={colors.bg}
        inkHex={colors.text}
        secondaryHex={colors.secondary}
        accentHex={colors.accent}
        dark={dark}
        panel={panel}
        closable={closable}
        overlay={!!overlay}
        originX={overlay?.origin.x}
        originY={overlay?.origin.y}
        originWidth={overlay?.origin.width}
        originHeight={overlay?.origin.height}
        topInset={overlay?.topInset}
        bottomInset={overlay?.bottomInset}
        sideInset={overlay?.sideInset}
        onQuery={(e) => onQuery(e.nativeEvent.text)}
        onSelect={(e) => onSelect(e.nativeEvent.id)}
        onClear={onClear}
        onClose={onClose}
      />
    </Host>
  );
}
