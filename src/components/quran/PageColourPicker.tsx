import React from 'react';
import { View } from 'react-native';

import { Swatch } from '../../design/Swatch';
import { useTheme } from '../../design/theme';
import { PAGE_PALETTES, type Display, type PageColour } from '../../quran/display';

export const PAGE_COLOURS: { id: PageColour; name: string }[] = [
  { id: 'system', name: 'System' },
  { id: 'white', name: 'White' },
  { id: 'cream', name: 'Cream' },
  { id: 'charcoal', name: 'Charcoal' },
  { id: 'midnight', name: 'Midnight' },
];

/** The page's colours, each shown as itself: three in a row, the rest centred under them. The same in
 *  Reading settings and the first time the mushaf opens. */
export function PageColourPicker({ display }: { display: Display }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: t.spacing.lg, paddingVertical: t.spacing.lg, paddingHorizontal: t.spacing.sm }}>
      {PAGE_COLOURS.map((c) => (
        <View key={c.id} style={{ width: '33%', flexDirection: 'row' }}>
          <Swatch
            name={c.name}
            fill={c.id === 'system' ? t.c.bg : PAGE_PALETTES[c.id].bg}
            ink={c.id === 'system' ? t.c.text : PAGE_PALETTES[c.id].text}
            chosen={display.pageColor === c.id}
            onChoose={() => display.set({ pageColor: c.id })}
          />
        </View>
      ))}
    </View>
  );
}
