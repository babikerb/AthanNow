import React from 'react';
import { StyleSheet, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme } from './theme';
import { control } from '../theme/theme';

/**
 * A colour choice shown as itself: a disc of the colour with "Aa" in its ink, ringed in the accent
 * when chosen, its name under it. `split` shows two colours side by side (light and dark, for
 * "System"). The same look as the page colours in Reading settings.
 */
export function Swatch({
  name,
  fill,
  ink,
  split,
  chosen,
  onChoose,
  on,
}: {
  name: string;
  fill: string;
  ink: string;
  split?: { fill: string; ink: string };
  chosen: boolean;
  onChoose: () => void;
  /** Colours for the ring and the name when it sits on something other than the app's ground. */
  on?: { text: string; secondary: string; accent: string; hairline: string };
}) {
  const t = useTheme();
  const size = control.swatch;
  // The ring is the choice: the chosen disc alone is ringed in the accent. The others sit bare, the
  // same size, with a hairline edge only where the disc is the ground's own colour and would vanish.
  const ring = t.spacing.xs;
  const inner = size - ring * 2;
  const vanishes = !on && !split && fill.toLowerCase() === t.c.bg.toLowerCase();
  const edge = !chosen && vanishes ? inner + StyleSheet.hairlineWidth * 2 : inner;
  return (
    <PressableScale haptic="select" onPress={onChoose} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: chosen }} style={{ flex: 1, alignItems: 'center' }}>
      <View style={{ alignItems: 'center', gap: t.spacing.sm }}>
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: chosen ? (on?.accent ?? t.c.accent) : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: edge, height: edge, borderRadius: edge / 2, backgroundColor: !chosen && vanishes ? t.c.hairline : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: inner, height: inner, borderRadius: inner / 2, overflow: 'hidden', flexDirection: 'row' }}>
            <View style={{ flex: 1, backgroundColor: fill, alignItems: split ? 'flex-end' : 'center', justifyContent: 'center' }}>
              <Text variant="subhead" maxFontSizeMultiplier={1.2} style={{ fontWeight: '600', color: ink }}>
                {split ? 'A' : 'Aa'}
              </Text>
            </View>
            {split ? (
              <View style={{ flex: 1, backgroundColor: split.fill, alignItems: 'flex-start', justifyContent: 'center' }}>
                <Text variant="subhead" maxFontSizeMultiplier={1.2} style={{ fontWeight: '600', color: split.ink }}>
                  a
                </Text>
              </View>
            ) : null}
          </View>
          </View>
        </View>
        <Text variant="footnote" style={[{ fontWeight: chosen ? '600' : '400' }, on ? { color: chosen ? on.text : on.secondary } : null]} color={chosen ? 'text' : 'textSecondary'}>
          {name}
        </Text>
      </View>
    </PressableScale>
  );
}
