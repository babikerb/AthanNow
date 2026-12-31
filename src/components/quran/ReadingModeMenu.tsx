import { Button, Section, Toggle } from '@expo/ui/swift-ui';
import type { ReaderView } from 'quran-reader';
import React from 'react';
import type { SFSymbol } from 'sf-symbols-typescript';

import { smooth } from '../../design/motion';
import type { Display } from '../../quran/display';

/** The reader's layouts, by the names Reading settings gives them: each symbol filled, and in outline
 *  for the layouts not being read (the reading mode menu marks the current one by its fill). */
export const LAYOUTS: { id: ReaderView; name: string; icon: SFSymbol; outline: SFSymbol }[] = [
  { id: 'mushaf', name: 'Page', icon: 'book.fill', outline: 'book' },
  { id: 'translation', name: 'Ayah by ayah', icon: 'list.bullet.rectangle.portrait.fill', outline: 'list.bullet.rectangle.portrait' },
  { id: 'words', name: 'Word by word', icon: 'character.book.closed.fill', outline: 'character.book.closed' },
];

/** A layout chosen, as Reading settings chooses one: the reader eases into it. */
export function setLayout(display: Display, view: ReaderView) {
  if (view === display.view) return;
  smooth();
  display.set({ view });
}

/**
 * The reading mode as the system's own pull-down menu from the reader's row: the layouts as plain
 * buttons, the one being read in its filled symbol (no system tick), and with word by word, its
 * transliteration. A choice is
 * kept, as it is from Reading settings, where the rest of the options stay.
 */
export function ReadingModeItems({ display }: { display: Display }) {
  return (
    <>
      <Section title="Reading mode">
        {LAYOUTS.map((l) => (
          <Button key={l.id} label={l.name} systemImage={l.id === display.view ? l.icon : l.outline} onPress={() => setLayout(display, l.id)} />
        ))}
      </Section>
      {display.view === 'words' ? (
        <Section>
          <Toggle label="Transliteration" systemImage="textformat.abc" isOn={display.translit} onIsOnChange={(on) => display.set({ translit: on })} />
        </Section>
      ) : null}
    </>
  );
}
