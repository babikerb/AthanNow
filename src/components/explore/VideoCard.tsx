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

import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import type { Card } from '../../explore/cards';
import { pauseRecitation } from '../../recitation/RecitationProvider';
import { control, space } from '../../theme/theme';
import { CardState, Progress, SideAction, type CardProps } from './shared';

type VideoCardT = Extract<Card, { kind: 'video' }>;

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
  const player = useVideoPlayer({ uri: v.url, useCaching: true, metadata: { title: v.title, artist: v.by ?? 'IslamHouse' } }, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.5;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [paused, setPaused] = useState(false);
  const [fraction, setFraction] = useState(0);
  const last = useRef(0);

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

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const d = player.duration;
    if (!d) return;
    const f = currentTime / d;
    // Round again from the end to the start: watched again.
    if (last.current > 0.9 && f < 0.1) onReplay();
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
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />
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
              IslamHouse.com
            </Text>
          </View>
          <View style={{ gap: t.spacing.xs }}>
            <SideAction name={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved' : 'Save'} on={saved} onPress={onSave} />
            <SideAction name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Sound on' : 'Sound off'} onPress={onMute} />
          </View>
        </View>
        <Progress fraction={fraction} />
      </View>
    </>
  );
}
