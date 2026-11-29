import { BottomSheet, Group, Host, RNHostView } from '@expo/ui/swift-ui';
import { presentationBackground, presentationDetents, presentationDragIndicator, type PresentationDetent } from '@expo/ui/swift-ui/modifiers';
import { SymbolView } from 'expo-symbols';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import React, { useEffect, useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeFade } from './quran/EdgeFade';

import { IconButton as SheetIconButton } from '../design/IconButton';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { textStyle } from '../design/tokens';
import type { Palette } from '../theme/colors';
import { radius } from '../theme/theme';

/**
 * Every sheet in the app looks the same: a grabber, the title at the left (with an optional line
 * under it), any actions, then a round close button at the right. The parts are exported for the
 * sheets that host their own container (the Meaning sheet's half-height native sheet).
 */

// The round icon button is the app's, not only the sheets'.
export { RoundIcon, IconButton as SheetIconButton } from '../design/IconButton';
/** A sheet's header: the title (and a line under it), its actions, and close. */
export function SheetHeader({
  title,
  subtitle,
  right,
  onClose,
  closeLabel = 'Close',
  top,
}: {
  /** Room above the header: more where the system's own grabber sits over it. */
  top?: number;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  onClose?: () => void;
  closeLabel?: string;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, paddingHorizontal: t.spacing.xl, paddingTop: top ?? t.spacing.md, paddingBottom: t.spacing.md, minHeight: 52 }}>
      <View style={{ flex: 1 }}>
        {typeof title === 'string' ? (
          <SheetTitle>{title}</SheetTitle>
        ) : (
          title
        )}
        {typeof subtitle === 'string' ? (
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : (
          subtitle
        )}
      </View>
      {right}
      {onClose ? <SheetIconButton name="xmark" label={closeLabel} onPress={onClose} /> : null}
    </View>
  );
}

/** A sheet's title: the app's display face, so every sheet reads as AthanNow's. */
export function SheetTitle({ children }: { children: React.ReactNode }) {
  return (
    <Text variant="title2" header numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ letterSpacing: -0.2 }}>
      {children}
    </Text>
  );
}

/** The grabber at a sheet's top edge. */
export function SheetGrabber() {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingTop: t.spacing.sm }}>
      <View style={{ width: 36, height: 5, borderRadius: radius.xs, backgroundColor: t.c.glyphQuiet, opacity: 0.5 }} />
    </View>
  );
}

/** The search field every sheet that searches uses. */
export function SheetSearchField(props: TextInputProps) {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, height: 44, borderRadius: t.radii.control, borderCurve: 'continuous', paddingHorizontal: t.spacing.md, backgroundColor: t.c.surface2 }}>
        <SymbolView name="magnifyingglass" size={16} tintColor={t.c.textTertiary} style={{ width: 20, height: 20 }} />
        <TextInput
          placeholderTextColor={t.c.textTertiary}
          keyboardAppearance={t.scheme}
          autoCorrect={false}
          clearButtonMode="while-editing"
          {...props}
          // No lineHeight on a single-line TextInput: it shifts the baseline on iOS.
          style={[{ flex: 1, ...textStyle('body'), lineHeight: undefined, height: 44, color: t.c.text }, props.style]}
        />
      </View>
    </View>
  );
}

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  /** Actions in the header, before close (a share or add button). */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  /** The height it opens at: half the screen (the page still in view above it), or full. It can be
   *  dragged between the two either way. Lists and anything typed into open full. `small` is a
   *  short sheet of its own height (a few choices), not dragged taller. */
  size?: 'small' | 'medium' | 'large';
  /** @deprecated Sheets follow the app's colours; kept so older call sites still compile. */
  palette?: Palette;
}

/**
 * The app's sheet, the same everywhere (as the Meaning sheet): a native iOS sheet at half height or
 * full, dragged between them by its grabber, closed by its button, a swipe down, or a tap on the
 * screen above it. The content sits under the standard header.
 */
export function Sheet({ visible, onClose, title, subtitle, headerRight, children, size = 'medium' }: SheetProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const small: PresentationDetent = { fraction: 0.3 };
  const [detent, setDetent] = useState<PresentationDetent>(size === 'small' ? small : size);
  useEffect(() => {
    if (visible) setDetent(size === 'small' ? small : size);
  }, [visible, size]); // eslint-disable-line react-hooks/exhaustive-deps
  // Full height pushes the screen back over black: the status bar's text goes light while it's so.
  useStatusBarOverride(visible && detent === 'large', 'light');
  return (
    <Host style={{ position: 'absolute', width: 0, height: 0 }}>
      <BottomSheet isPresented={visible} onIsPresentedChange={(open) => !open && onClose()}>
        <Group
          modifiers={[
            size === 'small' ? presentationDetents([small]) : presentationDetents(['medium', 'large'], { selection: detent, onSelectionChange: setDetent }),
            presentationDragIndicator('visible'),
            presentationBackground(t.c.bg),
          ]}
        >
          <RNHostView>
            <View style={{ flex: 1, backgroundColor: t.c.bg }}>
              <SheetHeader title={title} subtitle={subtitle} right={headerRight} onClose={onClose} top={t.spacing.xl} />
              {/* Content fades out under the header and at the foot, as the reader's text does
                  under its bars, instead of being cut off at the edge. */}
              <View style={{ flex: 1 }}>
                {children}
                <EdgeFade edge="top" height={t.spacing.lg} solid={0} color={t.c.bg} />
                <EdgeFade edge="bottom" height={insets.bottom + t.spacing.xxl} solid={insets.bottom * 0.6} color={t.c.bg} />
              </View>
            </View>
          </RNHostView>
        </Group>
      </BottomSheet>
    </Host>
  );
}
