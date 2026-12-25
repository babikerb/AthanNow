/** What every Explore card has: its place on screen, whether it plays, and how it's being watched. */
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button } from '../../design/Button';
import { IconButton, TOUCH_TARGET } from '../../design/IconButton';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { control, space } from '../../theme/theme';
import type { Card } from '../../explore/cards';

/**
 * A button on a card: a set height, as a glass button's own measure grows to whatever room it's given
 * (it stretched into a tall pill and pushed the card's words out).
 */
export const CARD_BUTTON = { height: control.touch, minHeight: control.touch, maxHeight: control.touch, alignSelf: 'flex-start' } as const;

export type CardProps<C extends Card = Card> = {
  card: C;
  /** On screen, with the tab in front and the app open: it plays. */
  active: boolean;
  /** On screen or next to it: made ready. */
  near: boolean;
  height: number;
  /** Room at the top (the header) and the bottom (the tab bar). */
  top: number;
  bottom: number;
  muted: boolean;
  onMute: () => void;
  saved: boolean;
  onSave: () => void;
  /** How much has been watched (0 to 1), and when it starts again from the top. */
  onProgress: (fraction: number) => void;
  onReplay: () => void;
};

/** Room the cards leave at their foot on the right, for Save and sound. */
export const RAIL_W = TOUCH_TARGET + space.lg;
export const RAIL_H = TOUCH_TARGET * 2 + space.sm;

/**
 * Save and sound as the app's round glass buttons, one above the other, in one place for every card
 * (drawn over the feed, not with each card, so they never move as cards change). A card without sound
 * (a hadith) has no sound button, and Save stays where it is.
 */
export function SideRail({ bottom, saved, onSave, muted, onMute, sound }: { bottom: number; saved: boolean; onSave: () => void; muted: boolean; onMute: () => void; sound: boolean }) {
  const t = useTheme();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: t.spacing.lg, bottom, width: TOUCH_TARGET, height: RAIL_H, gap: space.sm }}>
      <IconButton name={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved. Remove from Saved' : 'Save'} onPress={onSave} />
      {sound ? <IconButton name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Sound on' : 'Sound off'} onPress={onMute} /> : null}
    </View>
  );
}

/** How far through the card: a hairline across its foot. */
export function Progress({ fraction }: { fraction: number }) {
  const t = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" style={{ height: space.xxs, borderRadius: space.xxs, backgroundColor: t.c.surface3, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%`, height: '100%', backgroundColor: t.c.text }} />
    </View>
  );
}

/** Loading, or what went wrong with a way to try again, in the card's middle. */
export function CardState({ error, onRetry }: { error?: string | null; onRetry?: () => void }) {
  const t = useTheme();
  if (!error) return <ActivityIndicator color={t.c.textSecondary} accessibilityLabel="Loading" />;
  return (
    <View style={{ alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.xxl }}>
      <SymbolView name="wifi.slash" size={28} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
      <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
        {error}
      </Text>
      {onRetry && <Button label="Try again" variant="secondary" compact onPress={onRetry} />}
    </View>
  );
}
