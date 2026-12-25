/**
 * A short reminder from IslamHouse, played where it is with its sound: the clip over a blurred copy of
 * its own cover (most are landscape), its title and speaker below, credited to IslamHouse as its terms
 * ask. A tap pauses it. Only the card on screen and the ones beside it hold a player.
 */
import { useEvent, useEventListener } from 'expo';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '../../design/Button';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import type { Card } from '../../explore/cards';
import { pauseRecitation } from '../../recitation/RecitationProvider';
import { control, space } from '../../theme/theme';
import { CARD_BUTTON, CardState, Progress, SideAction, type CardProps } from './shared';

type VideoCardT = Extract<Card, { kind: 'video' }>;

/** A talk longer than this plays a part of itself in the feed, this long. */
const LONG_S = 6 * 60;
const PART_S = 150;

/**
 * The part of a long talk the feed plays: somewhere in its first half, after its opening (the
 * greetings and praise that open most talks), chosen by its id so it's the same part each time.
 * Picked by place, not by what's said in it: the whole talk is a tap away.
 */
export function partOf(id: number, duration: number): { from: number } {
  const earliest = Math.min(duration * 0.12, 120);
  const latest = Math.max(earliest, duration * 0.5 - PART_S);
  const k = ((id * 2654435761) % 1000) / 1000;
  return { from: Math.round(earliest + k * (latest - earliest)) };
}

export function VideoCard(props: CardProps<VideoCardT>) {
  const { card, near, height } = props;
  const t = useTheme();
  const v = card.video;
  return (
    <View style={{ height, backgroundColor: t.c.bg, overflow: 'hidden' }}>
      {v.image ? <Image source={{ uri: v.image }} blurRadius={40} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: t.c.scrim }]} />
      {near ? <Clip {...props} /> : null}
    </View>
  );
}

function Clip({ card, active, bottom, muted, onMute, saved, onSave, onProgress, onReplay }: CardProps<VideoCardT>) {
  const t = useTheme();
  const v = card.video;
  // A short clip is kept once had; a long talk streams (it'd fill the phone).
  const source = { uri: v.url, useCaching: !v.auto, metadata: { title: v.title, artist: v.by ?? 'IslamHouse' } };
  const player = useVideoPlayer(source, (p) => {
    p.timeUpdateEventInterval = 0.5;
    p.bufferOptions = { preferredForwardBufferDuration: 8, waitsToMinimizeStalling: false };
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [paused, setPaused] = useState(false);
  const [fraction, setFraction] = useState(0);
  const [duration, setDuration] = useState(0);
  const [whole, setWhole] = useState(false);
  const view = useRef<VideoView>(null);
  const last = useRef(0);
  useEventListener(player, 'sourceLoad', ({ duration: d }) => setDuration(d));
  // A long talk plays a part of itself here: the same part each time it comes, past its opening.
  const part = duration > LONG_S ? partOf(v.id, duration) : null;
  useEffect(() => {
    if (part && !whole) player.currentTime = part.from;
  }, [part?.from, player]);

  // A card that comes back on screen plays again; one that leaves stops where it is.
  useEffect(() => {
    if (!active) setPaused(false);
  }, [active]);
  const playing = active && !paused && status === 'readyToPlay';
  useEffect(() => {
    if (playing) {
      pauseRecitation();
      player.play();
    } else player.pause();
  }, [playing, player]);
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);

  // Round again from the end (or the part's end) to the start: watched again.
  useEventListener(player, 'playToEnd', () => {
    if (whole) return;
    onReplay();
    player.currentTime = part?.from ?? 0;
    player.play();
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const d = player.duration;
    if (!d || whole) return;
    if (part && currentTime >= part.from + PART_S) {
      onReplay();
      player.currentTime = part.from;
    }
    const f = part ? (currentTime - part.from) / PART_S : currentTime / d;
    last.current = f;
    setFraction(f);
    onProgress(f);
  });

  return (
    <>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => setPaused((p) => !p)}
        accessibilityRole="button"
        accessibilityLabel={paused ? 'Play' : 'Pause'}
        accessibilityHint={v.title}
      >
        <VideoView
          ref={view}
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          nativeControls={whole}
          allowsPictureInPicture={false}
          onFullscreenEnter={() => setWhole(true)}
          onFullscreenExit={() => setWhole(false)}
        />
        {status !== 'readyToPlay' && (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <CardState error={status === 'error' ? "This clip didn't load. Check you're online." : null} onRetry={() => player.replace({ uri: v.url, useCaching: true })} />
          </View>
        )}
        {paused && status === 'readyToPlay' && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <SymbolView name="play.fill" size={44} tintColor={t.c.text} style={{ width: control.roundLarge, height: control.roundLarge }} />
          </View>
        )}
      </Pressable>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom, paddingHorizontal: t.spacing.lg, gap: t.spacing.md }}>
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.md }}>
          <View style={{ flex: 1, gap: space.xxs }}>
            <Text variant="headline" numberOfLines={3}>
              {v.title}
            </Text>
            {v.by ? (
              <Text variant="subhead" color="textSecondary" numberOfLines={1}>
                {v.by}
              </Text>
            ) : null}
            <Text variant="caption" color="textTertiary">
              {part ? `Part of a ${Math.round(duration / 60)} minute talk, IslamHouse.com` : 'IslamHouse.com'}
            </Text>
            {part ? (
              <View style={{ alignItems: 'flex-start', paddingTop: t.spacing.xs }}>
                <Button
                  label="Whole talk" style={CARD_BUTTON}
                  variant="secondary"
                  compact
                  icon="arrow.up.left.and.arrow.down.right"
                  onPress={() => {
                    setWhole(true);
                    player.play();
                    view.current?.enterFullscreen().catch(() => setWhole(false));
                  }}
                />
              </View>
            ) : null}
          </View>
          <View style={{ gap: t.spacing.xs }}>
            <SideAction name={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved. Remove from Saved' : 'Save'} caption={saved ? 'Saved' : 'Save'} on={saved} onPress={onSave} />
            <SideAction name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Sound on' : 'Sound off'} onPress={onMute} />
          </View>
        </View>
        <Progress fraction={fraction} />
      </View>
    </>
  );
}
