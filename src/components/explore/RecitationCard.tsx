/**
 * A few ayahs recited: one ayah at a time in the mushaf's script, each word lit as it's said, its
 * meaning beneath, the reciter above. Plays round again at its end. "Test Al-Mulk" (its surah) opens a
 * memory test of that surah, in the Quran tab.
 */
import { SymbolView } from 'expo-symbols';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { ayahText } from 'quran-reader';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';

import { Button } from '../../design/Button';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { getSurah } from '../../data/surahs';
import type { Card } from '../../explore/cards';
import { TAFSIR_CREDIT, tafsirFor } from '../../explore/quran';
import { navigateToTab } from '../../navigation/navigationRef';
import { requestTest } from '../../navigation/openAyah';
import { pauseRecitation } from '../../recitation/RecitationProvider';
import { getReciter } from '../../recitation/reciters';
import { ayahIndexAt, loadSurahAudio, wordAt, type SurahAudio } from '../../recitation/surahAudio';
import { glyph } from '../../design/tokens';
import { arabicStyle, control } from '../../theme/theme';
import { ReciterPicture } from '../quran/ReciterPicture';
import { Sheet, SHEET_GUTTER } from '../Sheet';
import { CARD_BUTTON, CardState, RAIL_H, RAIL_W, type CardProps } from './shared';

type RecitationCardT = Extract<Card, { kind: 'recitation' }>;

const TICK_MS = 80;
/** Ayahs of up to this many words in the large size; longer ones in the reading size. */
const LARGE_UP_TO = 24;
/** A pause between the passage's end and its start again. */
const AGAIN_MS = 900;

export function RecitationCard({ card, active, near, height, top, bottom, muted, onMute, saved, onSave, onProgress, onReplay }: CardProps<RecitationCardT>) {
  const t = useTheme();
  const { passage } = card;
  const reciter = getReciter(card.reciter);
  const surah = getSurah(passage.surah);
  const [audio, setAudio] = useState<SurahAudio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [meaningOpen, setMeaningOpen] = useState(false);
  // Where it's got to: the ayah (in the surah, from 1) and the word being said (0 before the first).
  const [at, setAt] = useState({ ayah: passage.from, word: 0, fraction: 0 });

  useEffect(() => {
    if (!near || audio) return;
    let live = true;
    setError(null);
    loadSurahAudio(reciter, passage.surah)
      .then((a) => live && setAudio(a))
      .catch(() => live && setError("This recitation didn't load. Check you're online."));
    return () => {
      live = false;
    };
  }, [near, audio, reciter, passage.surah, attempt]);

  // The span in the recording, ms: the first ayah's start to the last's end.
  const span = useMemo(() => (audio ? { from: audio.ayahs[passage.from - 1]?.[0] ?? 0, to: audio.ayahs[passage.to - 1]?.[1] ?? 0 } : null), [audio, passage]);

  const player = useRef<AudioPlayer | null>(null);
  useEffect(() => {
    if (!audio || !near) return;
    const p = createAudioPlayer({ uri: audio.url });
    player.current = p;
    return () => {
      player.current = null;
      p.remove();
    };
  }, [audio, near]);

  useEffect(() => {
    if (!active) setPaused(false);
  }, [active]);
  useEffect(() => {
    if (player.current) player.current.muted = muted;
  }, [muted, audio, near]);

  const playing = active && !paused && !!span;
  useEffect(() => {
    const p = player.current;
    if (!playing || !p || !span || !audio) {
      p?.pause();
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    pauseRecitation();
    (async () => {
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
      if (!live) return;
      // From where it was, or from the passage's start.
      const now = p.currentTime * 1000;
      if (now < span.from || now >= span.to) await p.seekTo(span.from / 1000).catch(() => {});
      if (!live) return;
      p.muted = muted;
      p.play();
      const tick = async () => {
        if (!live) return;
        const ms = p.currentTime * 1000;
        if (ms >= span.to - TICK_MS) {
          p.pause();
          onProgress(1);
          await new Promise((r) => setTimeout(r, AGAIN_MS));
          if (!live) return;
          onReplay();
          await p.seekTo(span.from / 1000).catch(() => {});
          if (!live) return;
          p.play();
        } else {
          const index = Math.min(passage.to - 1, Math.max(passage.from - 1, ayahIndexAt(audio, ms)));
          const fraction = (ms - span.from) / Math.max(1, span.to - span.from);
          const word = wordAt(audio, index, ms);
          // Drawn again only when the word changes, or the line under it has moved on a little.
          setAt((was) => (was.ayah === index + 1 && was.word === word && Math.abs(was.fraction - fraction) < 0.01 ? was : { ayah: index + 1, word, fraction }));
          onProgress(fraction);
        }
        timer = setTimeout(tick, TICK_MS);
      };
      tick();
    })();
    return () => {
      live = false;
      clearTimeout(timer);
      p.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, span, audio]);

  // The ayah on screen fades in as it comes.
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (t.reduceMotion) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [at.ayah, fade, t.reduceMotion]);

  const text = ayahText(passage.surah, at.ayah);
  const words = text.arabic.split(' ');
  const range = passage.from === passage.to ? `Ayah ${passage.from}` : `Ayahs ${passage.from} to ${passage.to}`;

  return (
    <View style={{ height, backgroundColor: t.c.bg }}>
      <Pressable
        style={{ flex: 1, paddingTop: top, paddingBottom: bottom, paddingHorizontal: t.spacing.lg }}
        onPress={() => setPaused((p) => !p)}
        accessibilityRole="button"
        accessibilityLabel={`${surah?.transliteration ?? ''} ${range}, ${reciter.name}. ${paused ? 'Play' : 'Pause'}`}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <ReciterPicture reciter={reciter} size={control.round} />
          <View style={{ flex: 1 }}>
            <Text variant="headline" numberOfLines={1}>
              {reciter.name}
            </Text>
            <Text variant="subhead" color="textSecondary" numberOfLines={1}>
              {`${surah?.transliteration}, ${range.toLowerCase()}`}
            </Text>
          </View>
        </View>

        <View style={{ flex: 1, justifyContent: 'center' }}>
          {error || !span ? (
            <View style={{ alignItems: 'center' }}>
              <CardState error={error} onRetry={() => {
                setAudio(null);
                setAttempt((n) => n + 1);
              }} />
            </View>
          ) : (
            <Animated.View style={{ opacity: fade, gap: t.spacing.xl }}>
              <RNText style={[arabicStyle(words.length <= LARGE_UP_TO ? 'ayahLarge' : 'ayah'), { color: t.c.text, textAlign: 'center', writingDirection: 'rtl' }]}>
                {words.map((w, i) => (
                  <RNText key={i} style={{ color: at.word === i + 1 ? t.c.accent : at.word > i + 1 || at.word === 0 ? t.c.text : t.c.textSecondary }}>
                    {i ? ' ' : ''}
                    {w}
                  </RNText>
                ))}
              </RNText>
              <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }} numberOfLines={9}>
                {text.translation}
              </Text>
            </Animated.View>
          )}
        </View>

        <View style={{ gap: t.spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', minHeight: RAIL_H, paddingRight: RAIL_W }}>
            <View style={{ flex: 1, alignItems: 'flex-start', gap: t.spacing.sm }}>
              <Button label="Meaning" style={CARD_BUTTON} variant="secondary" compact icon="text.book.closed.fill" onPress={() => setMeaningOpen(true)} />
              <Button
                label={`Test ${surah?.transliteration ?? 'this surah'}`} style={CARD_BUTTON}
                variant="secondary"
                compact
                icon="mic.fill"
                onPress={() => {
                  requestTest({ surahs: [passage.surah], juz: [], pages: [] });
                  navigateToTab('Quran');
                }}
              />
            </View>
          </View>
        </View>
      </Pressable>
      {near ? (
        <Sheet visible={meaningOpen} onClose={() => setMeaningOpen(false)} title={surah?.transliteration ?? 'Meaning'} size="large">
          <ScrollView contentContainerStyle={{ paddingHorizontal: SHEET_GUTTER, paddingBottom: t.spacing.huge, gap: t.spacing.lg }}>
            {meaningOpen
              ? tafsirFor(passage.surah, passage.from, passage.to).map((p) => (
                  <View key={p.ayahs} style={{ gap: t.spacing.xs }}>
                    <Text variant="footnote" color="textSecondary">
                      {p.ayahs}
                    </Text>
                    <Text variant="body">{p.text}</Text>
                  </View>
                ))
              : null}
            <Text variant="footnote" color="textTertiary">
              {TAFSIR_CREDIT}
            </Text>
          </ScrollView>
        </Sheet>
      ) : null}
      {paused && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <SymbolView name="play.fill" size={glyph.play} tintColor={t.c.text} style={{ width: control.roundLarge, height: control.roundLarge }} />
        </View>
      )}
    </View>
  );
}
