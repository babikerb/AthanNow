import { SymbolView, type SFSymbol } from 'expo-symbols';
import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderHandlers } from 'react-native';
import { haptic } from '../../design/haptics';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { radius, space } from '../../theme/theme';

export type HoldOption = { label: string; symbol: SFSymbol; onSelect: () => void };

/** How long a press is held before the options come up. */
const HOLD_MS = 320;
/** Each option's round button, and the step between them. */
const OPTION = 48;
const STEP = OPTION + space.md;

/**
 * A round button that does one thing on a tap and offers more on a hold, as Tarteel's mode button:
 * held, the screen dims and the options rise above it, a label beside each. Slide to one and let go,
 * or let go and tap one. `trigger` goes on the button's content, `overlay` over the whole screen.
 */
export function useHoldMenu(onTap: () => void, options: HoldOption[]) {
  const t = useTheme();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const anchor = useRef<View>(null);
  const [open, setOpen] = useState<{ x: number; y: number; w: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opened = useRef(false);
  const hovered = useRef<number | null>(null);
  const latest = useRef({ onTap, options });
  latest.current = { onTap, options };

  const close = () => {
    opened.current = false;
    hovered.current = null;
    setHover(null);
    Animated.timing(fade, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => setOpen(null));
  };
  const show = () => {
    anchor.current?.measureInWindow((x, y, w) => {
      opened.current = true;
      haptic.medium();
      setOpen({ x, y, w });
      Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    });
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => !opened.current,
        onPanResponderGrant: () => {
          timer.current = setTimeout(show, HOLD_MS);
        },
        onPanResponderMove: (_, g) => {
          if (!opened.current) {
            if (Math.abs(g.dx) > 12 || Math.abs(g.dy) > 12) {
              // Moved before it opened: a slide straight up opens it at once.
              if (g.dy < -12 && timer.current) {
                clearTimeout(timer.current);
                timer.current = null;
                show();
              }
            }
            return;
          }
          const k = Math.floor((-g.dy - space.sm) / STEP);
          const next = k >= 0 && k < latest.current.options.length ? k : null;
          if (next !== hovered.current) {
            hovered.current = next;
            setHover(next);
            if (next != null) haptic.select();
          }
        },
        onPanResponderRelease: () => {
          if (timer.current) {
            clearTimeout(timer.current);
            timer.current = null;
            if (!opened.current) {
              haptic.select();
              latest.current.onTap();
              return;
            }
          }
          const k = hovered.current;
          if (k != null) {
            close();
            latest.current.options[k].onSelect();
          }
          // Let go on nothing: the options stay up to tap, or a tap on the dimmed screen closes them.
        },
        onPanResponderTerminate: () => {
          if (timer.current) clearTimeout(timer.current);
          timer.current = null;
        },
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const trigger: { ref: React.RefObject<View | null>; handlers: GestureResponderHandlers } = { ref: anchor, handlers: pan.panHandlers };

  const overlay = open ? (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 50, opacity: fade }]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.c.scrim }]} onPress={close} accessibilityLabel="Close" />
      <View pointerEvents="box-none" style={{ position: 'absolute', right: screenW - open.x - open.w, bottom: screenH - open.y + space.sm, alignItems: 'flex-end', gap: STEP - OPTION, flexDirection: 'column-reverse' }}>
        {options.map((o, i) => {
          const on = hover === i;
          return (
            <Pressable
              key={o.label}
              onPress={() => {
                close();
                o.onSelect();
              }}
              accessibilityRole="button"
              accessibilityLabel={o.label}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingRight: (open.w - OPTION) / 2 }}
            >
              <Text variant="subhead" style={{ color: t.c.skyText, fontWeight: on ? '700' : '500' }}>
                {o.label}
              </Text>
              <View style={{ width: OPTION, height: OPTION, borderRadius: radius.pill, backgroundColor: t.c.surface1, alignItems: 'center', justifyContent: 'center', transform: [{ scale: on ? 1.12 : 1 }] }}>
                <SymbolView name={o.symbol} size={19} weight="semibold" tintColor={t.c.text} style={{ width: space.xxl, height: space.xxl }} />
              </View>
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  ) : null;

  return { trigger, overlay };
}
