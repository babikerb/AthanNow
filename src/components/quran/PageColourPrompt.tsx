import React from 'react';
import { View } from 'react-native';

import { Button } from '../../design/Button';
import { useTheme } from '../../design/theme';
import { type Display } from '../../quran/display';
import { Sheet } from '../Sheet';
import { PageColourPicker } from './PageColourPicker';

/**
 * Asked once, the first time the mushaf opens: the colour of its pages, shown as the pages
 * themselves. The same choice lives on in Reading settings.
 */
function PageColourPromptBody({ visible, display, onDone, onClosed }: { visible: boolean; display: Display; onDone: () => void; /** Once it has gone from the screen. */ onClosed?: () => void }) {
  const t = useTheme();
  return (
    <Sheet visible={visible} onClose={onDone} onClosed={onClosed} title="Page colour">
      <View style={{ paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.sm }}>
        <PageColourPicker display={display} />
        <Button label="Done" fullWidth onPress={onDone} style={{ marginTop: t.spacing.xxl }} />
      </View>
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const PageColourPrompt = React.memo(PageColourPromptBody);
