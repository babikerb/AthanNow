/**
 * Explore: reminders to scroll through, a card to a screen. Short talks from IslamHouse, ayahs recited,
 * and hadiths, in an order learned on the phone from what's watched (src/explore/rank.ts). Swiping up
 * brings the next; the card on screen plays, and nothing plays while the tab is away or the app closed.
 * The tab bar shrinks as the feed scrolls (App.tsx), as the system's own apps do.
 */
import { useIsFocused } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, ScrollView, View, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HadithCard } from '../components/explore/HadithCard';
import { RecitationCard } from '../components/explore/RecitationCard';
import type { CardProps } from '../components/explore/shared';
import { VideoCard } from '../components/explore/VideoCard';
import { Sheet } from '../components/Sheet';
import { IconButton } from '../design/IconButton';
import { ListGroup, ListRow } from '../design/List';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { getSurah } from '../data/surahs';
import type { Card } from '../explore/cards';
import { SKIP_MS } from '../explore/rank';
import { recordWatch, toggleSaved, useSaved } from '../explore/store';
import { useFeed } from '../explore/useFeed';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { useRecitation } from '../recitation/RecitationProvider';
import { getReciter } from '../recitation/reciters';
import { control } from '../theme/theme';

/** What a card is, in a word or two, for the saved list. */
export function cardTitle(card: Card): { title: string; subtitle: string } {
  if (card.kind === 'video') return { title: card.video.title, subtitle: card.video.by ?? 'IslamHouse' };
  if (card.kind === 'recitation') {
    const p = card.passage;
    const name = getSurah(p.surah)?.transliteration ?? `Surah ${p.surah}`;
    return { title: p.from === p.to ? `${name}, ayah ${p.from}` : `${name}, ayahs ${p.from} to ${p.to}`, subtitle: getReciter(card.reciter).name };
  }
  return { title: card.label ?? 'Hadith', subtitle: 'Hadith' };
}

function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

export default function ExploreScreen() {
  return (
    <SchemeOverride scheme="dark">
      <Explore />
    </SchemeOverride>
  );
}

function Explore() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const appActive = useAppActive();
  useFocusedStatusBar('light');
  const { reciter } = useRecitation();
  const { cards, ready, reached, insertAfter } = useFeed(reciter.id);
  const saved = useSaved();
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const list = useRef<FlatList<Card>>(null);

  // How the card on screen is being watched, learned from as it leaves.
  const watch = useRef<{ card: Card | null; since: number; fraction: number; replays: number }>({ card: null, since: 0, fraction: 0, replays: 0 });
  const watching = focused && appActive;
  const savedNow = useRef(saved);
  savedNow.current = saved;
  const settle = useCallback(() => {
    const w = watch.current;
    if (w.card && w.since) {
      const ms = Date.now() - w.since;
      // Just passing through on the way to another (a fast swipe past several) isn't a skip.
      if (ms >= SKIP_MS / 4) recordWatch(w.card, { ms, fraction: w.fraction, replays: w.replays, saved: savedNow.current.some((c) => c.id === w.card!.id) });
    }
    watch.current = { card: null, since: 0, fraction: 0, replays: 0 };
  }, []);
  const current = cards[index];
  useEffect(() => {
    if (!watching || !current) return;
    watch.current = { card: current, since: Date.now(), fraction: 0, replays: 0 };
    return settle;
  }, [current, watching, settle]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Card>[] }) => {
    const v = viewableItems.find((x) => x.isViewable && x.index != null);
    if (v?.index != null) setIndex(v.index);
  }).current;
  useEffect(() => {
    if (cards.length) reached(index);
  }, [index, cards.length, reached]);

  const top = insets.top + control.bar + t.spacing.sm;
  const bottom = insets.bottom + control.bar + t.spacing.lg;

  const renderItem = useCallback(
    ({ item, index: i }: { item: Card; index: number }) => {
      const props: Omit<CardProps, 'card'> = {
        active: i === index && watching,
        near: Math.abs(i - index) <= 1,
        height,
        top,
        bottom,
        muted,
        onMute: () => setMuted((m) => !m),
        saved: saved.some((c) => c.id === item.id),
        onSave: () => toggleSaved(item),
        onProgress: (f) => {
          if (watch.current.card?.id === item.id) watch.current.fraction = Math.max(watch.current.fraction, f);
        },
        onReplay: () => {
          if (watch.current.card?.id === item.id) watch.current.replays++;
        },
      };
      if (item.kind === 'video') return <VideoCard card={item} {...props} />;
      if (item.kind === 'recitation') return <RecitationCard card={item} {...props} />;
      return <HadithCard card={item} {...props} />;
    },
    [index, watching, height, top, bottom, muted, saved],
  );

  const openSaved = (card: Card) => {
    setSavedOpen(false);
    insertAfter(index, card);
    setTimeout(() => list.current?.scrollToIndex({ index: index + 1, animated: true }), 350);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {height > 0 && ready ? (
        <FlatList
          ref={list}
          data={cards}
          keyExtractor={(c, i) => `${c.id}:${i}`}
          renderItem={renderItem}
          pagingEnabled
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          removeClippedSubviews
        />
      ) : null}

      {/* The header, over the cards. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top, left: 0, right: 0, height: control.bar, paddingHorizontal: t.spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title2" header>
          Explore
        </Text>
        <IconButton name="bookmark.fill" label="Saved" onPress={() => setSavedOpen(true)} />
      </View>

      <Sheet visible={savedOpen} onClose={() => setSavedOpen(false)} title="Saved" size="large">
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge }}>
          {saved.length ? (
            <ListGroup>
              {saved.map((c) => {
                const { title, subtitle } = cardTitle(c);
                return (
                  <ListRow
                    key={c.id}
                    title={title}
                    subtitle={subtitle}
                    icon={c.kind === 'video' ? 'play.rectangle.fill' : c.kind === 'recitation' ? 'waveform' : 'text.quote'}
                    onPress={() => openSaved(c)}
                  />
                );
              })}
            </ListGroup>
          ) : (
            <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.huge }}>
              <Text variant="headline">Nothing saved yet</Text>
              <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
                Tap the bookmark on a card to keep it here.
              </Text>
            </View>
          )}
        </ScrollView>
      </Sheet>
    </View>
  );
}
