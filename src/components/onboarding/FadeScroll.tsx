import React, { useState } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { space } from '../../theme/theme';
import { EdgeFade } from '../quran/EdgeFade';

// The fade over the last of what's cut off: this tall, solid for the bottom of it.
const FADE = space.xxxl;
const SOLID = space.xs;

/**
 * A step's content in the room it has: simply there where it fits; where it's taller (a short phone,
 * the largest text), it scrolls, and what runs on past the bottom fades into `fade` (the colour it
 * sits on), never a hard cut through a row. The fade goes once the end is in view.
 */
export function FadeScroll({ maxHeight, fade, children }: { maxHeight: number; fade: string; children: React.ReactNode }) {
  const [content, setContent] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  const frame = Math.max(0, maxHeight);
  const overflows = content > frame + 1;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const end = contentOffset.y + layoutMeasurement.height >= contentSize.height - SOLID;
    if (end !== atEnd) setAtEnd(end);
  };
  return (
    <View style={{ maxHeight: frame }}>
      <ScrollView
        style={{ maxHeight: frame }}
        scrollEnabled={overflows}
        alwaysBounceVertical={false}
        showsVerticalScrollIndicator={overflows}
        onContentSizeChange={(_w, h) => setContent(h)}
        onScroll={onScroll}
        scrollEventThrottle={32}
      >
        {children}
      </ScrollView>
      {overflows && !atEnd ? <EdgeFade edge="bottom" height={FADE} solid={SOLID} color={fade} /> : null}
    </View>
  );
}
