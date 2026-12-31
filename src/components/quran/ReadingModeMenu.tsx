import { Label, Picker, Section, Toggle } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import type { ReaderView } from 'quran-reader';
import React from 'react';
import type { SFSymbol } from 'sf-symbols-typescript';

import { smooth } from '../../design/motion';
import type { Display } from '../../quran/display';

/** The reader's layouts, by the names Reading settings gives them. */
export const LAYOUTS: { id: ReaderView; name: string; icon: SFSymbol }[] = [
  { id: 'mushaf', name: 'Page', icon: 'book.fill' },
  { id: 'translation', name: 'Ayah by ayah', icon: 'text.alignleft' },
  { id: 'words', name: 'Word by word', icon: 'character.book.closed.fill' },
];

/** A layout chosen, as Reading settings chooses one: the reader eases into it. */
export function setLayout(display: Display, view: ReaderView) {
  if (view === display.view) return;
  smooth();
  display.set({ view });
}

/**
 * The reading mode as the system's own pull-down menu from the reader's top bar: the layouts, the
 * one being read ticked by the menu itself, and with word by word, its transliteration. A choice is
 * kept, as it is from Reading settings, where the rest of the options stay.
 */
export function ReadingModeItems({ display }: { display: Display }) {
  return (
    <>
      <Section title="Reading mode">
        <Picker selection={display.view} onSelectionChange={(v: ReaderView) => setLayout(display, v)} modifiers={[pickerStyle('inline')]}>
          {LAYOUTS.map((l) => (
            <Label key={l.id} title={l.name} systemImage={l.icon} modifiers={[tag(l.id)]} />
          ))}
        </Picker>
      </Section>
      {display.view === 'words' ? (
        <Section>
          <Toggle label="Transliteration" systemImage="textformat.abc" isOn={display.translit} onIsOnChange={(on) => display.set({ translit: on })} />
        </Section>
      ) : null}
    </>
  );
}
