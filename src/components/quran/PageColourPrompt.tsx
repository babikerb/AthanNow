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
function PageColourPromptBody({ visible, display, onDone }: { visible: boolean; display: Display; onDone: () => void }) {
  const t = useTheme();
  const rows = [PAGE_COLOURS.slice(0, 3), PAGE_COLOURS.slice(3)];
  return (
    <Sheet visible={visible} onClose={onDone} title="Page colour">
      <View style={{ paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.sm }}>
        <View style={{ gap: t.spacing.xl, marginTop: t.spacing.md }}>
          {rows.map((row, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'center', gap: t.spacing.md }}>
              {row.map((c) => (
                <View key={c.id} style={{ width: 76, flexDirection: 'row' }}>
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

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const PageColourPrompt = React.memo(PageColourPromptBody);
