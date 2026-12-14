import { BottomSheet, Button, Circle, Form, Group, HStack, Host, Picker, Section, Spacer, Text as SwiftText, Toggle, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  buttonBorderShape,
  buttonStyle,
  foregroundStyle,
  frame,
  onTapGesture,
  font,
  foregroundColor,
  labelStyle,
  padding,
  pickerStyle,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  scrollContentBackground,
  tag,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import type { ReaderView } from 'quran-reader';
import React from 'react';

import { useTheme } from '../../design/theme';
import { PAGE_PALETTES, type Display, type PageColour } from '../../quran/display';
import { TAJWEED_RULES } from '../../quran/tajweed';

const LAYOUTS: { id: ReaderView; name: string }[] = [
  { id: 'mushaf', name: 'Page' },
  { id: 'translation', name: 'Ayah by ayah' },
  { id: 'words', name: 'Word by word' },
];
export const PAGE_COLOURS: { id: PageColour; name: string }[] = [
  { id: 'system', name: 'App' },
  { id: 'white', name: 'White' },
  { id: 'cream', name: 'Cream' },
  { id: 'charcoal', name: 'Charcoal' },
  { id: 'midnight', name: 'Midnight' },
];

/**
 * The reader's settings: a native iOS form in a sheet. How the Quran is laid out, and how the
 * recitation plays. The colours are the app's own.
 */
/** A page colour as itself: a disc of the page with its ink, ringed in the accent when chosen. */
export function PageSwatch({ id, name, chosen, onChoose }: { id: PageColour; name: string; chosen: boolean; onChoose: () => void }) {
  const t = useTheme();
  const fill = id === 'system' ? t.c.bg : PAGE_PALETTES[id].bg;
  const ink = id === 'system' ? t.c.text : PAGE_PALETTES[id].text;
  return (
    <VStack spacing={6} modifiers={[frame({ width: 70 }), onTapGesture(onChoose)]}>
      <ZStack>
        <Circle modifiers={[frame({ width: 44, height: 44 }), foregroundStyle(chosen ? t.c.accent : t.c.hairline)]} />
        <Circle modifiers={[frame({ width: chosen ? 37 : 41, height: chosen ? 37 : 41 }), foregroundStyle(fill)]} />
        <SwiftText modifiers={[font({ size: 14, weight: 'semibold' }), foregroundColor(ink)]}>Aa</SwiftText>
      </ZStack>
      <SwiftText modifiers={[font({ size: 12, weight: chosen ? 'semibold' : 'regular' }), foregroundColor(chosen ? t.c.text : t.c.textSecondary)]}>{name}</SwiftText>
    </VStack>
  );
}

function ReaderSettingsSheetBody({
  open,
  onClose,
  display,
  bookmarked,
  onBookmark,
  onBookmarks,
}: {
  open: boolean;
  onClose: () => void;
  display: Display;
  /** This page is bookmarked. */
  bookmarked?: boolean;
  /** Bookmarks this page, or removes its bookmark. */
  onBookmark?: () => void;
  /** Opens the list of bookmarks (once this sheet has gone). */
  onBookmarks?: () => void;
}) {
  const t = useTheme();
  // The guide's colours as the page draws them: the light palette or the dark one.
  const pageDark = display.pageColor === 'system' ? t.scheme === 'dark' : PAGE_PALETTES[display.pageColor].dark;
  return (
    <Host style={{ position: 'absolute', width: 0, height: 0 }} colorScheme={t.scheme}>
      <BottomSheet isPresented={open} onIsPresentedChange={(v) => !v && onClose()}>
        <Group modifiers={[presentationDetents(['medium', 'large']), presentationDragIndicator('visible'), presentationBackground(t.c.bg), tint(t.c.accent)]}>
          <VStack spacing={0}>
          {/* The header every sheet has: the title at the left, a round close button at the right. */}
          <HStack modifiers={[padding({ leading: 20, trailing: 20, top: 22, bottom: 4 })]}>
            <SwiftText modifiers={[font({ size: 22, weight: 'bold' }), foregroundColor(t.c.text)]}>Reading settings</SwiftText>
            <Spacer />
            <Button
              label="Close"
              systemImage="xmark"
              onPress={onClose}
              modifiers={[labelStyle('iconOnly'), buttonStyle('bordered'), buttonBorderShape('circle'), tint(t.c.textSecondary)]}
            />
          </HStack>
          <Form modifiers={[scrollContentBackground('hidden')]}>
            {onBookmark ? (
              <Section title="This page">
                <Button label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'} role={bookmarked ? 'destructive' : undefined} onPress={onBookmark} />
                {onBookmarks ? <Button label="Bookmarks" onPress={onBookmarks} /> : null}
              </Section>
            ) : null}
            <Section title="Layout">
              <Picker selection={display.view} onSelectionChange={(v: string) => display.set({ view: v as ReaderView })} modifiers={[pickerStyle('inline')]}>
                {LAYOUTS.map((l) => (
                  <SwiftText key={l.id} modifiers={[tag(l.id)]}>
                    {l.name}
                  </SwiftText>
                ))}
              </Picker>
              {display.view === 'words' ? (
                <Toggle label="Transliteration" isOn={display.translit} onIsOnChange={(v) => display.set({ translit: v })} />
              ) : null}
            </Section>

            {/* The page's colour, shown as itself: tap a swatch. Only the mushaf's page changes. */}
            <Section title="Page colour">
              {[PAGE_COLOURS.slice(0, 3), PAGE_COLOURS.slice(3)].map((row, i) => (
                <HStack key={i} spacing={10} modifiers={[frame({ maxWidth: 1000 }), padding({ top: 6, bottom: 6 })]}>
                  {row.map((c) => (
                    <PageSwatch key={c.id} id={c.id} name={c.name} chosen={display.pageColor === c.id} onChoose={() => display.set({ pageColor: c.id })} />
                  ))}
                </HStack>
              ))}
            </Section>

            <Section>
              <Toggle label="Tajweed colours" isOn={display.tajweed} onIsOnChange={(v) => display.set({ tajweed: v })} />
              {/* With it on, what each colour means, in a few words. */}
              {display.tajweed
                ? TAJWEED_RULES.map((r) => (
                    <HStack key={r.name} spacing={12} alignment="top" modifiers={[padding({ top: 2, bottom: 2 })]}>
                      <Circle modifiers={[frame({ width: 10, height: 10 }), foregroundStyle(pageDark ? r.dark : r.light), padding({ top: 5 })]} />
                      <VStack alignment="leading" spacing={2}>
                        <SwiftText modifiers={[font({ size: 15, weight: 'semibold' }), foregroundColor(t.c.text)]}>{r.name}</SwiftText>
                        <SwiftText modifiers={[font({ size: 13 }), foregroundColor(t.c.textSecondary)]}>{r.meaning}</SwiftText>
                      </VStack>
                      <Spacer />
                    </HStack>
                  ))
                : null}
            </Section>

            <Section>
              <Toggle label="Keep the screen on while reading" isOn={display.keepAwake} onIsOnChange={(v) => display.set({ keepAwake: v })} />
              <Toggle label="Vibrate on mistakes" isOn={display.mistakeHaptics} onIsOnChange={(v) => display.set({ mistakeHaptics: v })} />
            </Section>
          </Form>
          </VStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const ReaderSettingsSheet = React.memo(ReaderSettingsSheetBody);
