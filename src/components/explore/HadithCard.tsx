/**
 * A hadith, to read: as narrated, in Arabic beneath where it's short enough, with who recorded it and
 * its grade, credited to HadeethEnc.com as its terms ask. "What it teaches" opens its explanation.
 * Counted as watched by how long it stays on screen against how long it takes to read.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text as RNText, View } from 'react-native';

import { Button } from '../../design/Button';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import type { Card, Hadith } from '../../explore/cards';
import { loadHadith } from '../../explore/hadith';
import { arabicStyle } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { CARD_BUTTON, CardState, Progress, SideAction, type CardProps } from './shared';

type HadithCardT = Extract<Card, { kind: 'hadith' }>;

/** About how long a line of it takes to read, ms per word. */
const READ_MS_PER_WORD = 280;
const ARABIC_UP_TO = 260;
const LONG = 320;

export function HadithCard({ card, active, near, height, top, bottom, saved, onSave, onProgress }: CardProps<HadithCardT>) {
  const t = useTheme();
  const [hadith, setHadith] = useState<Hadith | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [fraction, setFraction] = useState(0);

  useEffect(() => {
    if (!near || hadith) return;
    let live = true;
    setError(null);
    loadHadith(card.hadithId)
      .then((h) => live && setHadith(h))
      .catch(() => live && setError("This hadith didn't load. Check you're online."));
    return () => {
      live = false;
    };
  }, [near, hadith, card.hadithId, attempt]);

  // Read for as long as it's on screen.
  const shownFor = useRef(0);
  useEffect(() => {
    if (!active || !hadith) return;
    const need = Math.max(4000, hadith.text.split(/\s+/).length * READ_MS_PER_WORD);
    const id = setInterval(() => {
      shownFor.current += 500;
      const f = Math.min(1, shownFor.current / need);
      setFraction(f);
      onProgress(f);
    }, 500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, hadith]);

  const long = (hadith?.text.length ?? 0) > LONG;
  return (
    <View style={{ height, backgroundColor: t.c.surface1, paddingTop: top, paddingBottom: bottom, paddingHorizontal: t.spacing.xl }}>
      <Text variant="footnote" color="accentText">
        Hadith
      </Text>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {!hadith ? (
          <View style={{ alignItems: 'center' }}>
            <CardState error={error} onRetry={() => setAttempt((n) => n + 1)} />
          </View>
        ) : (
          <View style={{ gap: t.spacing.lg }}>
            <Text variant={long ? 'body' : 'title3'} numberOfLines={long ? 14 : 10} adjustsFontSizeToFit minimumFontScale={0.8}>
              {hadith.text}
            </Text>
            {hadith.arabic.length <= ARABIC_UP_TO ? (
              <RNText style={[arabicStyle('small'), { color: t.c.textSecondary, textAlign: 'right', writingDirection: 'rtl' }]}>{hadith.arabic}</RNText>
            ) : null}
            <Text variant="footnote" color="textSecondary">
              {[hadith.source, hadith.grade].filter(Boolean).join(', ')}
            </Text>
          </View>
        )}
      </View>
      <View style={{ gap: t.spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View style={{ flex: 1, alignItems: 'flex-start' }}>
            {hadith && (hadith.explanation || long) ? <Button label="What it teaches" style={CARD_BUTTON} variant="secondary" compact icon="text.book.closed.fill" onPress={() => setOpen(true)} /> : null}
          </View>
          <SideAction name={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved. Remove from Saved' : 'Save'} caption={saved ? 'Saved' : 'Save'} on={saved} onPress={onSave} />
        </View>
        <Text variant="caption" color="textTertiary">
          HadeethEnc.com
        </Text>
        <Progress fraction={fraction} />
      </View>
      {hadith && near && (
        <Sheet visible={open} onClose={() => setOpen(false)} title="What it teaches" size="large">
          <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge, gap: t.spacing.lg }}>
            {long ? <Text variant="body">{hadith.text}</Text> : null}
            {hadith.explanation ? <Text variant="body" color="textSecondary">{hadith.explanation}</Text> : null}
            {hadith.lessons.map((l, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: t.spacing.sm }}>
                <Text variant="body" color="accentText">
                  {i + 1}.
                </Text>
                <Text variant="body" style={{ flex: 1 }}>
                  {l}
                </Text>
              </View>
            ))}
            <Text variant="footnote" color="textTertiary">
              From HadeethEnc.com
            </Text>
          </ScrollView>
        </Sheet>
      )}
    </View>
  );
}
