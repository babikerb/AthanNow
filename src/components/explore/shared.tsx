/** What every Explore card has: its place on screen, whether it plays, and how it's being watched. */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, View } from 'react-native';

import { Button } from '../../design/Button';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { control, radius, space } from '../../theme/theme';
import { Glass } from '../../design/Glass';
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

/** A round action on the card's side: the glyph alone over the card, 44 points to tap, its word under it. */
export function SideAction({ name, label, onPress, on, caption }: { name: SFSymbol; label: string; onPress: () => void; on?: boolean; caption?: string }) {
  const t = useTheme();
  // Turned on (saved), the glyph springs: a little bigger, then settles.
  const pop = useRef(new Animated.Value(1)).current;
  const was = useRef(on);
  useEffect(() => {
    if (on && !was.current && !t.reduceMotion) {
      pop.setValue(0.6);
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
    }
    was.current = on;
  }, [on, pop, t.reduceMotion]);
  return (
    <PressableScale haptic={on ? 'select' : 'light'} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={on != null ? { selected: on } : undefined}>
      <View style={{ width: control.touch, height: control.touch, alignItems: 'center', justifyContent: 'center', gap: space.xxs }}>
        <Animated.View style={{ transform: [{ scale: pop }] }}>
          <SymbolView name={name} size={22} tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
        </Animated.View>
        {caption ? (
          <Text variant="caption2" maxFontSizeMultiplier={1.2} style={{ fontWeight: '600' }}>
            {caption}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

/** Room the cards leave at their foot on the right, for the glass pill of Save and sound. */
export const RAIL_W = control.touch + space.lg;
/** The pill's own size, set rather than measured: the system's glass view doesn't size to what it holds,
 *  and left to itself it ran from Save down past the foot of the screen, the sound off the bottom. */
const PILL_W = control.touch + space.xs;
const PILL_H = control.touch * 2 + space.xs * 2 + space.xxs;
export const RAIL_H = PILL_H;

/**
 * Save and sound in one glass pill, in one place for every card (drawn over the feed, not with each
 * card, so it never moves as cards change). A card without sound (a hadith) keeps the sound's place
 * empty, so Save stays where it is. Sized by its two buttons, its height never stretched.
 */
export function SideRail({ bottom, saved, onSave, muted, onMute, sound }: { bottom: number; saved: boolean; onSave: () => void; muted: boolean; onMute: () => void; sound: boolean }) {
  const t = useTheme();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: t.spacing.md, bottom, width: PILL_W, height: PILL_H }}>
      <Glass style={{ width: PILL_W, height: PILL_H, borderRadius: radius.pill, borderCurve: 'continuous', paddingVertical: space.xs, alignItems: 'center', justifyContent: 'center', gap: space.xxs, overflow: 'hidden' }}>
        <SideAction name={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved. Remove from Saved' : 'Save'} caption={saved ? 'Saved' : 'Save'} on={saved} onPress={onSave} />
        <View pointerEvents={sound ? 'auto' : 'none'} style={{ opacity: sound ? 1 : 0 }} accessibilityElementsHidden={!sound} importantForAccessibility={sound ? 'auto' : 'no-hide-descendants'}>
          <SideAction name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Sound on' : 'Sound off'} onPress={onMute} />
        </View>
      </Glass>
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
