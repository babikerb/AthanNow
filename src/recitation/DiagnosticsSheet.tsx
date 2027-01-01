import Constants from 'expo-constants';
import React, { useEffect, useState } from 'react';
import { ScrollView, Share, View } from 'react-native';

import { Sheet, SHEET_GUTTER } from '../components/Sheet';
import { Button } from '../design/Button';
import { useScrollFadeRoom } from '../design/ScrollFade';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { diagLog } from './diagLog';
import { attachNativeDiag } from './nativeDiag';

/**
 * The diagnostics log, out of sight: opened by a long press on the version at the foot of Settings.
 * The last 200 lines of what the range test, the sheikh's voice and the microphone did, newest last,
 * to share after a test on a device.
 */
export function DiagnosticsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const bottom = useScrollFadeRoom();
  const [lines, setLines] = useState<string[]>(() => diagLog.lines());
  useEffect(() => {
    attachNativeDiag();
    if (!visible) return;
    setLines(diagLog.lines());
    return diagLog.subscribe(() => setLines(diagLog.lines()));
  }, [visible]);

  const share = () => {
    const v = Constants.expoConfig?.version ?? '';
    const header = `MyDeen ${v} diagnostics, ${new Date().toISOString()}`;
    Share.share({ message: diagLog.text(header) }).catch(() => {});
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Diagnostics" size="large">
      <View style={{ flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: SHEET_GUTTER, paddingBottom: t.spacing.md }}>
        <Button label="Share" icon="square.and.arrow.up" onPress={share} disabled={!lines.length} compact />
        <Button label="Clear" variant="secondary" onPress={() => diagLog.clear()} disabled={!lines.length} compact />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: SHEET_GUTTER, paddingBottom: bottom, gap: t.spacing.xxs }}>
        {lines.length ? (
          lines.map((line, i) => (
            <Text key={i} variant="footnote" color="textSecondary" selectable>
              {line}
            </Text>
          ))
        ) : (
          <Text variant="body" color="textSecondary">
            Nothing yet. Run a test, then come back here.
          </Text>
        )}
      </ScrollView>
    </Sheet>
  );
}
