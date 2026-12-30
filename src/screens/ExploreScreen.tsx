/**
 * Explore: reminders to scroll through, a card to a screen. Short talks from IslamHouse, ayahs recited,
 * and hadiths, in an order learned on the phone from what's watched (src/explore/rank.ts). Swiping up
 * brings the next; the card on screen plays, and nothing plays while the tab is away or the app closed.
 * The tab bar shrinks as the feed scrolls (App.tsx), as the system's own apps do.
 *
 * Saved works as it does in the short-video apps: Save on a card keeps it (a "Saved" note with View
 * says so), and Saved at the top opens them as a grid of covers, newest first; a cover plays the
 * saved cards full screen from that one, to swipe through.
 */
import { useIsFocused } from '@react-navigation/native';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, StyleSheet, Image, Modal, Pressable, ScrollView, Text as RNText, View, useWindowDimensions, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TabBarScroll } from 'tab-bar-scroll';
import { onVolumeButtons } from 'volume-buttons';

import { HadithCard } from '../components/explore/HadithCard';
import { RecitationCard } from '../components/explore/RecitationCard';
import { SideRail, type CardProps } from '../components/explore/shared';
import { VideoCard } from '../components/explore/VideoCard';
import { Sheet } from '../components/Sheet';
import { Button } from '../design/Button';
import { Glass, GLASS_FORM_MS } from '../design/Glass';
import { haptic } from '../design/haptics';
import { IconButton } from '../design/IconButton';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { getSurah } from '../data/surahs';
import type { Card } from '../explore/cards';
import { reward, SKIP_MS, type Watch } from '../explore/rank';
import { isSaved, recordWatch, toggleSaved, useSaved } from '../explore/store';
import { useFeed } from '../explore/useFeed';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { useRecitation } from '../recitation/RecitationProvider';
import { getReciter } from '../recitation/reciters';
import { arabicStyle, control, radius, space } from '../theme/theme';
import { ScrollFade } from '../design/ScrollFade';

/** What a card is, in a few words: for VoiceOver on the saved grid. */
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

type PagerProps = {
  cards: Card[];
  /** The card to open at. */
  start?: number;
  /** On screen, the app open: the card in view plays. */
  live: boolean;
  top: number;
  bottom: number;
  muted: boolean;
  onMute: () => void;
  onIndex?: (index: number) => void;
  /** A card saved (not unsaved) from here. */
  onSaved?: (card: Card) => void;
  /** The tab's own list: the tab bar shrinks as it scrolls. */
  tabBar?: boolean;
  /** A card has left the screen, watched as this. */
  onWatched?: (card: Card, w: Watch) => void;
};

/** Cards a screen each, swiped through; the one in view plays, and how it's watched is learned. */
function Pager({ cards, start = 0, live, top, bottom, muted, onMute, onIndex, onSaved, tabBar, onWatched }: PagerProps) {
  const watchedRef = useRef(onWatched);
  watchedRef.current = onWatched;
  const t = useTheme();
  const saved = useSaved();
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(start);

  // How the card on screen is being watched, learned from as it leaves.
  const watch = useRef<{ card: Card | null; since: number; fraction: number; replays: number }>({ card: null, since: 0, fraction: 0, replays: 0 });
  const settle = useCallback(() => {
    const w = watch.current;
    if (w.card && w.since) {
      const ms = Date.now() - w.since;
      // Just passing through on the way to another (a fast swipe past several) isn't a skip.
      if (ms >= SKIP_MS / 4) {
        const watched: Watch = { ms, fraction: w.fraction, replays: w.replays, saved: isSaved(w.card.id) };
        recordWatch(w.card, watched);
        watchedRef.current?.(w.card, watched);
      }
    }
    watch.current = { card: null, since: 0, fraction: 0, replays: 0 };
  }, []);
  const current = cards[index];
  useEffect(() => {
    if (!live || !current) return;
    watch.current = { card: current, since: Date.now(), fraction: 0, replays: 0 };
    return settle;
  }, [current, live, settle]);

  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Card>[] }) => {
    const v = viewableItems.find((x) => x.isViewable && x.index != null);
    if (v?.index != null) {
      setIndex(v.index);
      onIndexRef.current?.(v.index);
    }
  }).current;

  // What a card calls back with, read at the time (so the cards needn't re-render when it changes).
  const handlers = useRef({ onSaved, onMute });
  handlers.current = { onSaved, onMute };
  const actions = useRef<CardActions>({
    onMute: () => handlers.current.onMute(),
    onSave: (item) => {
      const was = isSaved(item.id);
      toggleSaved(item);
      if (!was) {
        haptic.success();
        handlers.current.onSaved?.(item);
      }
    },
    onProgress: (item, f) => {
      if (watch.current.card?.id === item.id) watch.current.fraction = Math.max(watch.current.fraction, f);
    },
    onReplay: (item) => {
      if (watch.current.card?.id === item.id) watch.current.replays++;
    },
  }).current;

  const Holder = tabBar ? TabBarScroll : View;
  const { height: windowHeight } = useWindowDimensions();
  const h = height || windowHeight;
  const renderItem = useCallback(
    ({ item, index: i }: { item: Card; index: number }) => (
      <CardView
        card={item}
        active={i === index && live}
        near={Math.abs(i - index) <= 1}
        height={h}
        top={top}
        bottom={bottom}
        muted={muted}
        saved={saved.some((c) => c.id === item.id)}
        actions={actions}
      />
    ),
    [index, live, h, top, bottom, muted, saved, actions],
  );

  return (
    // The list is there from the first frame, even before its cards: the tab bar looks for the
    // screen's scroll view as the tab appears, to shrink as it scrolls.
    <View style={{ flex: 1, backgroundColor: t.c.bg }} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      <Holder style={{ flex: 1 }}>
      <FlatList
        // Its cards once its own height is known: laid out at another height, they'd land off the page.
        data={height ? cards : []}
        keyExtractor={(c, i) => `${c.id}:${i}`}
        renderItem={renderItem}
        initialScrollIndex={height && cards.length ? start : undefined}
        pagingEnabled
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        getItemLayout={(_, i) => ({ length: h, offset: h * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        windowSize={3}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        removeClippedSubviews
      />
      </Holder>
      {current ? (
        <SideRail
          bottom={bottom + space.md}
          saved={saved.some((c) => c.id === current.id)}
          onSave={() => actions.onSave(current)}
          muted={muted}
          onMute={onMute}
          sound={current.kind !== 'hadith'}
        />
      ) : null}
    </View>
  );
}

type CardActions = {
  onMute: () => void;
  onSave: (card: Card) => void;
  onProgress: (card: Card, fraction: number) => void;
  onReplay: (card: Card) => void;
};

/** One card, drawn again only when what it shows changes (not as the others move). */
const CardView = React.memo(function CardView({
  card,
  actions,
  ...rest
}: { card: Card; active: boolean; near: boolean; height: number; top: number; bottom: number; muted: boolean; saved: boolean; actions: CardActions }) {
  const props: Omit<CardProps, 'card'> = {
    ...rest,
    onMute: actions.onMute,
    onSave: () => actions.onSave(card),
    onProgress: (f) => actions.onProgress(card, f),
    onReplay: () => actions.onReplay(card),
  };
  if (card.kind === 'video') return <VideoCard card={card} {...props} />;
  if (card.kind === 'recitation') return <RecitationCard card={card} {...props} />;
  return <HadithCard card={card} {...props} />;
});

function Explore() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const appActive = useAppActive();
  useFocusedStatusBar('light');
  const { reciter } = useRecitation();
  const { cards, ready, reached, follow } = useFeed(reciter.id);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  // A recitation listened to well brings the ayah most like it a couple of cards on.
  const onWatched = useCallback(
    (card: Card, w: Watch) => {
      if (card.kind === 'recitation' && reward(w) > LIKED) follow(card, cardsRef.current.findIndex((c) => c.id === card.id));
    },
    [follow],
  );
  // Quiet at first, as the short-video apps are: sound comes on with the sound button, or with
  // either volume button while Explore is open.
  const [muted, setMuted] = useState(true);
  const onMute = useCallback(() => setMuted((m) => !m), []);
  useEffect(() => {
    if (!focused || !muted) return;
    return onVolumeButtons(() => setMuted(false));
  }, [focused, muted]);
  const [gridOpen, setGridOpen] = useState(false);
  // The saved cards being played full screen: as they were when opened, and the one opened at.
  const [viewing, setViewing] = useState<{ cards: Card[]; start: number } | null>(null);
  const [note, setNote] = useState(0);

  const top = insets.top + control.bar + t.spacing.sm;
  const bottom = insets.bottom + control.bar + t.spacing.lg;
  const onSaved = useCallback(() => setNote((n) => n + 1), []);

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      <Pager
          cards={cards}
          live={focused && appActive && !viewing && !gridOpen}
          top={top}
          bottom={bottom}
          muted={muted}
          onMute={onMute}
          onIndex={reached}
          onSaved={onSaved}
          onWatched={onWatched}
          tabBar
        />
      {!ready ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator color={t.c.textSecondary} accessibilityLabel="Loading" />
        </View>
      ) : null}

      {/* The header, over the cards. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top, left: 0, right: 0, height: control.bar, paddingHorizontal: t.spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title2" header>
          Explore
        </Text>
        <Button label="Saved" variant="secondary" compact icon="bookmark.fill" onPress={() => setGridOpen(true)} />
      </View>

      <SavedNote count={note} top={top} onView={() => setGridOpen(true)} />

      <Sheet visible={gridOpen} onClose={() => setGridOpen(false)} title="Saved" size="large">
        <SavedGrid
          onOpen={(list, start) => {
            setGridOpen(false);
            // Once the sheet has gone: one presentation at a time.
            setTimeout(() => setViewing({ cards: list, start }), GLASS_FORM_MS + 80);
          }}
        />
      </Sheet>

      <Modal visible={!!viewing} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setViewing(null)}>
        <SchemeOverride scheme="dark">
          {viewing ? (
            <View style={{ flex: 1, backgroundColor: t.c.bg }}>
              <Pager cards={viewing.cards} start={viewing.start} live={appActive} top={top} bottom={insets.bottom + t.spacing.lg} muted={muted} onMute={onMute} />
              <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top, left: 0, right: 0, height: control.bar, paddingHorizontal: t.spacing.lg, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
                <IconButton name="chevron.left" label="Back to Saved" onPress={() => {
                  setViewing(null);
                  setTimeout(() => setGridOpen(true), 380);
                }} />
                <Text variant="headline">Saved</Text>
              </View>
            </View>
          ) : null}
        </SchemeOverride>
      </Modal>
    </View>
  );
}

/** "Saved", for a moment after a card is saved, with View to see them all. */
function SavedNote({ count, top, onView }: { count: number; top: number; onView: () => void }) {
  const t = useTheme();
  const [shown, setShown] = useState(false);
  const [formed, setFormed] = useState(false);
  useEffect(() => {
    if (!count) return;
    setShown(true);
    requestAnimationFrame(() => setFormed(true));
    const away = setTimeout(() => setFormed(false), 2600);
    const gone = setTimeout(() => setShown(false), 2600 + GLASS_FORM_MS + 60);
    return () => {
      clearTimeout(away);
      clearTimeout(gone);
    };
  }, [count]);
  if (!shown) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top, left: t.spacing.lg, right: t.spacing.lg }}>
      <Glass shown={formed} style={{ borderRadius: radius.card, borderCurve: 'continuous', paddingLeft: t.spacing.lg, paddingRight: t.spacing.xs, minHeight: control.touch + t.spacing.sm, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <SymbolView name="bookmark.fill" size={18} tintColor={t.c.text} style={{ width: space.xl, height: space.xl }} />
        <Text variant="subhead" style={{ flex: 1, fontWeight: '600', opacity: formed ? 1 : 0 }} accessibilityLiveRegion="polite">
          Saved
        </Text>
        <Button label="View" variant="ghost" compact shown={formed} onPress={() => {
          setFormed(false);
          setShown(false);
          onView();
        }} />
      </Glass>
    </View>
  );
}

const COLUMNS = 3;
/** How well a recitation was listened to (rank.ts's reward) for the ayah like it to follow. */
const LIKED = 0.4;

/** The saved cards as covers, three across, newest first. */
function SavedGrid({ onOpen }: { onOpen: (cards: Card[], start: number) => void }) {
  const t = useTheme();
  const saved = useSaved();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const gap = space.xxs;
  const tile = Math.floor((width - 2 * t.spacing.lg - (COLUMNS - 1) * gap) / COLUMNS);
  if (!saved.length)
    return (
      <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.huge, paddingHorizontal: t.spacing.xxl }}>
        <SymbolView name="bookmark.fill" size={32} tintColor={t.c.textTertiary} style={{ width: space.xxxl + space.xs, height: space.xxxl + space.xs }} />
        <Text variant="headline">Nothing saved yet</Text>
        <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
          Tap Save on a talk, a recitation or a hadith to keep it here.
        </Text>
      </View>
    );
  return (
    <>
    <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.huge, flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {saved.map((c, i) => (
        <Cover key={c.id} card={c} width={tile} onPress={() => onOpen(saved, i)} />
      ))}
    </ScrollView>
    <ScrollFade />
    </>
  );
}

function Cover({ card, width, onPress }: { card: Card; width: number; onPress: () => void }) {
  const t = useTheme();
  const height = Math.round((width * 4) / 3);
  const { title, subtitle } = cardTitle(card);
  const glyph: SFSymbol = card.kind === 'video' ? 'play.fill' : card.kind === 'recitation' ? 'waveform' : 'text.quote';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}, ${subtitle}`} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width, height, borderRadius: radius.sm, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: t.c.surface2, justifyContent: 'center' }}>
        {card.kind === 'video' && card.video.image ? (
          <Image source={{ uri: card.video.image }} resizeMode="cover" style={{ position: 'absolute', width, height }} />
        ) : card.kind === 'recitation' ? (
          <View style={{ alignItems: 'center', gap: space.xs, padding: t.spacing.sm }}>
            <RNText style={[arabicStyle('name'), { color: t.c.text, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit>
              {getSurah(card.passage.surah)?.arabicName ?? ''}
            </RNText>
            <Text variant="caption2" color="textSecondary" style={{ textAlign: 'center' }} numberOfLines={2}>
              {title}
            </Text>
          </View>
        ) : card.kind === 'hadith' ? (
          <Text variant="caption" style={{ padding: t.spacing.sm }} numberOfLines={7}>
            {card.label ?? 'Hadith'}
          </Text>
        ) : null}
        <View style={{ position: 'absolute', left: space.xs, bottom: space.xs, width: space.xl, height: space.xl, borderRadius: radius.pill, backgroundColor: t.c.scrim, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name={glyph} size={10} tintColor={t.c.text} style={{ width: space.md, height: space.md }} />
        </View>
      </View>
    </Pressable>
  );
}
