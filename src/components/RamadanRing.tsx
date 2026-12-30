/**
 * Ramadan coming, on Home: a ring that fills as it nears (from 60 days out) with the days left inside
 * it, "Tonight" with the crescent the evening it begins, and through the month, the day of it.
 */
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Text } from '../design/Text';
import { space, type as typeScale } from '../theme/theme';
import type { RamadanStatus } from '../utils/islamicDates';

/** The ring's size, and its line. */
const SIZE = space.giant;
const LINE = space.xs;

export function RamadanRing({ status, text, secondary, track, accent }: { status: RamadanStatus; text: string; secondary: string; track: string; accent: string }) {
  const fill = status.phase === 'during' ? status.day / status.length : status.phase === 'tonight' ? 1 : 1 - status.days / status.within;
  const r = SIZE / 2 - LINE / 2;
  const c = 2 * Math.PI * r;
  const label =
    status.phase === 'during'
      ? `Ramadan, day ${status.day} of ${status.length}`
      : status.phase === 'tonight'
        ? 'Ramadan begins tonight'
        : `Ramadan in ${status.days} ${status.days === 1 ? 'day' : 'days'}`;
  const below = status.phase === 'during' ? 'of Ramadan' : status.phase === 'tonight' ? 'Ramadan' : `${status.days === 1 ? 'day' : 'days'} to Ramadan`;
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={label} style={{ alignItems: 'center', gap: space.xs }}>
      <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke={track} strokeWidth={LINE} fill="none" />
          {fill > 0 ? (
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={r}
              stroke={accent}
              strokeWidth={LINE}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${c * Math.min(1, fill)} ${c}`}
              transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
            />
          ) : null}
        </Svg>
        {status.phase === 'tonight' ? (
          <SymbolView name="moon.stars.fill" size={typeScale.scale.title3.size} tintColor={accent} style={{ width: space.xxl, height: space.xxl }} />
        ) : (
          <Text variant="headline" maxFontSizeMultiplier={1.2} style={{ color: text, fontVariant: ['tabular-nums'] }}>
            {status.phase === 'during' ? status.day : status.days}
          </Text>
        )}
      </View>
      <Text variant="caption" maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: secondary }}>
        {status.phase === 'tonight' ? 'Tonight' : below}
      </Text>
    </View>
  );
}
