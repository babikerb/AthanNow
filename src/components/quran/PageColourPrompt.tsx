import React from 'react';
import { View } from 'react-native';

import { Button } from '../../design/Button';
import { Swatch } from '../../design/Swatch';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { PAGE_PALETTES, type Display } from '../../quran/display';
import { Sheet } from '../Sheet';
import { PAGE_COLOURS } from './ReaderSettingsSheet';

/**
 * Asked once, the first time the mushaf opens: the colour of its pages, shown as the pages
 * themselves. The same choice lives on in Reading settings.
 */
export function PageColourPrompt({ visible, display, onDone }: { visible: boolean; display: Display; onDone: () => void }) {
  const t = useTheme();
  const rows = [PAGE_COLOURS.slice(0, 3), PAGE_COLOURS.slice(3)];
  return (
    <Sheet visible={visible} onClose={onDone} title="Page colour">
      <View style={{ paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.sm }}>
        <Text variant="subhead" color="textSecondary">
          Choose how the pages of the mushaf look. You can change this any time in Reading settings.
        </Text>
        <View style={{ gap: t.spacing.xl, marginTop: t.spacing.xxl }}>
          {rows.map((row, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'center', gap: t.spacing.md }}>
              {row.map((c) => (
                <View key={c.id} style={{ width: 76 }}>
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
          ))}
        </View>
        <Button label="Done" fullWidth onPress={onDone} style={{ marginTop: t.spacing.xxxl }} />
      </View>
    </Sheet>
  );
}
