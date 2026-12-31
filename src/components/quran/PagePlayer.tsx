import { SymbolView } from 'expo-symbols';
import { AirPlayButton } from 'quran-reader';
import type { SFSymbol } from 'sf-symbols-typescript';
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { getSurah } from '../../data/surahs';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { useRecitation, useRecitationWord } from '../../recitation/RecitationProvider';
import { useReciterPictures } from '../../recitation/reciterPictures';
import { ReciterPicture } from './ReciterPicture';
import { ReciterChooser } from './ReciterSheet';
import { Button } from '../../design/Button';
import { IconButton } from '../../design/IconButton';
import { TapTarget } from '../recitation/TapTarget';
import { control, radius, space, TOUCH_TARGET } from '../../theme/theme';

/** A plain control: the glyph alone, in a 44 point target. */
function Control({ name, label, onPress, size = space.xxl - space.xxs, target = TOUCH_TARGET, active, disabled }: { name: SFSymbol; label: string; onPress: () => void; size?: number; /** The square tapped, at least 44. */ target?: number; active?: boolean; disabled?: boolean }) {
  const t = useTheme();
  return (
    <TapTarget size={target} haptic="select" onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected: active }}>
      <SymbolView name={name} size={size} tintColor={disabled ? t.c.glyphQuiet : active ? t.c.accent : t.c.text} style={{ width: size + space.sm, height: size + space.sm }} />
    </TapTarget>
  );
}

/**
 * The player over the page, one card: the reciter (tap to choose another), the surah and ayah under
 * their name, and stop along the top; then repeat, previous, play, next and
 * AirPlay. Away from the page being recited, a way back to it. Before anything plays, play starts at
 * the top of the page.
 */
function PagePlayerBody({ onPlayPage, onChooseReciter, onBackToRecitation, flush }: { onPlayPage: () => void; /** Opens the list of reciters, in a build without the reciter menu. */ onChooseReciter?: () => void; /** Shown when the reader is away from the page being recited. */ onBackToRecitation?: () => void; /** Laid into a bar: no card of its own. */ flush?: boolean; }) {
  const t = useTheme();
  const r = useRecitation();
  const { buffering } = useRecitationWord();
  const surah = r.surahId ? getSurah(r.surahId) : undefined;
  const repeatLabel = r.repeat === 'off' ? 'Repeat off' : r.repeat === 'ayah' ? 'Repeating this ayah' : 'Repeating this surah';

  return (
    <View
      style={
        flush
          ? { paddingTop: t.spacing.xs }
          : {
              borderRadius: radius.feature,
              borderCurve: 'continuous',
              backgroundColor: t.c.surface1,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: t.c.hairline,
              paddingHorizontal: t.spacing.lg,
              paddingTop: t.spacing.md,
              paddingBottom: t.spacing.sm,
            }
      }
    >
      {/* The reciter, with the whole row to their name, and stop. The longest shrinks a little to fit. */}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <ReciterChooser onFallback={onChooseReciter} style={{ flex: 1 }}>
          <View style={{ height: space.giant, flexDirection: 'row', alignItems: 'center', gap: t.spacing.lg }}>
            <ReciterPicture reciter={r.reciter} size={space.huge + space.sm} />
            <View style={{ flex: 1, gap: t.spacing.xxs }}>
              <Text variant="title3" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3}>
                {r.reciter.name}
              </Text>
              <Text variant="subhead" color="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {surah ? `${surah.transliteration}: ${r.ayahIndex + 1}` : 'Listen from this page'}
              </Text>
            </View>
          </View>
        </ReciterChooser>
        <View style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }}>
          {surah ? <IconButton name="xmark" label="Stop the recitation" onPress={r.stop} plain /> : null}
        </View>
      </View>

      {r.error ? (
        <Text variant="footnote" color="danger" style={{ textAlign: 'center', marginTop: t.spacing.xs }}>
          {r.error}
        </Text>
      ) : null}

      {/* Repeat, the controls, AirPlay: spaced out as in the system's Now Playing. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: t.spacing.md }}>
        <Control name={r.repeat === 'ayah' ? 'repeat.1' : 'repeat'} label={repeatLabel} active={r.repeat !== 'off'} onPress={r.cycleRepeat} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.xl }}>
          <Control name="backward.fill" size={space.xxxl} target={control.roundLarge} label="Previous ayah" onPress={r.previous} disabled={!surah || r.ayahIndex === 0} />
          <TapTarget
            size={space.giant + space.sm}
            haptic="light"
            onPress={() => (r.surahId ? r.togglePlay() : onPlayPage())}
            accessibilityRole="button"
            accessibilityLabel={r.isPlaying ? 'Pause' : r.surahId ? 'Play' : 'Play from the top of this page'}
          >
            {r.isPlaying && buffering ? (
              <ActivityIndicator color={t.c.text} />
            ) : (
              <SymbolView name={r.isPlaying ? 'pause.fill' : 'play.fill'} size={space.huge} tintColor={t.c.text} style={{ width: space.huge + space.sm, height: space.huge + space.sm, marginLeft: r.isPlaying ? 0 : space.xs }} />
            )}
          </TapTarget>
          <Control name="forward.fill" size={space.xxxl} target={control.roundLarge} label="Next ayah" onPress={r.next} disabled={!surah || r.ayahIndex >= surah.totalVerses - 1} />
        </View>
        <View style={{ width: TOUCH_TARGET, height: TOUCH_TARGET }}>
          <AirPlayButton tint={t.c.text} />
        </View>
      </View>

      {/* Away from the page being recited: a way back, quietly. */}
      {onBackToRecitation ? (
        <Button variant="secondary" label="Back to the recitation" accessibilityHint="Turns to the page being recited" onPress={onBackToRecitation} style={{ alignSelf: 'center' }} />
      ) : null}
    </View>
  );
}

/**
 * The player with nothing playing (or after stop): one line, the reciter (tap to choose another) and
 * play, which starts the page.
 */
function CondensedPlayerBody({ onPlayPage, onChooseReciter }: { onPlayPage: () => void; /** Opens the list of reciters, in a build without the reciter menu. */ onChooseReciter?: () => void }) {
  const t = useTheme();
  const r = useRecitation();
  const pictured = !!useReciterPictures();
  return (
    <View style={{ height: control.bar, flexDirection: 'row', alignItems: 'center', paddingLeft: pictured ? t.spacing.sm : t.spacing.lg }}>
      <ReciterChooser onFallback={onChooseReciter} style={{ flex: 1 }}>
        <View style={{ height: control.bar, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <ReciterPicture reciter={r.reciter} size={space.xxxl + space.sm} />
          <Text variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ flexShrink: 1 }}>
            {r.reciter.name}
          </Text>
        </View>
      </ReciterChooser>
      <TapTarget size={56} haptic="light" onPress={onPlayPage} accessibilityRole="button" accessibilityLabel="Listen from this page">
        {r.loading ? (
          <ActivityIndicator color={t.c.text} />
        ) : (
          <SymbolView name="play.fill" size={24} tintColor={t.c.text} style={{ width: space.xxl + space.xs, height: space.xxl + space.xs, marginLeft: space.xxs }} />
        )}
      </TapTarget>
    </View>
  );
}

/** Redrawn when the recitation changes, not with every redraw of the reader around it. */
export const PagePlayer = React.memo(PagePlayerBody);

/** Redrawn when the recitation changes, not with every redraw of the reader around it. */
export const CondensedPlayer = React.memo(CondensedPlayerBody);
