import { BottomSheet, Group, Host, RNHostView } from '@expo/ui/swift-ui';
import { ignoreSafeArea, interactiveDismissDisabled, presentationBackground, presentationDetents, presentationDragIndicator, type PresentationDetent } from '@expo/ui/swift-ui/modifiers';
import { SymbolView } from 'expo-symbols';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import React, { useEffect, useState } from 'react';

import { Glass } from '../design/Glass';
import { TextInput, View, type TextInputProps } from 'react-native';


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

/** A sheet's title: the app's display face, so every sheet reads as MyDeen's. */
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

/**
 * The search field every sheet that searches uses: a capsule of the system's glass (Liquid Glass on
 * iOS 26, its touch response and all); its glyph brightens while it's being typed in.
 */
export function SheetSearchField(props: TextInputProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.md }}>
      <Glass
        interactive
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.spacing.sm,
          height: 48,
          borderRadius: radius.pill,
          paddingHorizontal: t.spacing.lg,
        }}
      >
        <SymbolView name="magnifyingglass" size={16} weight="semibold" tintColor={focused ? t.c.text : t.c.textTertiary} style={{ width: 20, height: 20 }} />
        <TextInput
          placeholderTextColor={t.c.textTertiary}
          keyboardAppearance={t.scheme}
          autoCorrect={false}
          clearButtonMode="while-editing"
          selectionColor={t.c.accent}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          // No lineHeight on a single-line TextInput: it shifts the baseline on iOS.
          style={[{ flex: 1, ...textStyle('body'), lineHeight: undefined, height: 48, color: t.c.text }, props.style]}
        />
      </Glass>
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
  /** Held still at full height: not dragged smaller or away (only its close button closes it), for
   *  content that is dragged itself (the test's cards). */
  fixed?: boolean;
  /** @deprecated Sheets follow the app's colours; kept so older call sites still compile. */
  palette?: Palette;
}

/**
 * The app's sheet, the same everywhere (as the Meaning sheet): a native iOS sheet at half height or
 * full, dragged between them by its grabber, closed by its button, a swipe down, or a tap on the
 * screen above it. The content sits under the standard header.
 */
export function Sheet({ visible, onClose, title, subtitle, headerRight, children, size = 'medium', fixed }: SheetProps) {
  const t = useTheme();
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
            fixed ? presentationDetents(['large']) : size === 'small' ? presentationDetents([small]) : presentationDetents(['medium', 'large'], { selection: detent, onSelectionChange: setDetent }),
            ...(fixed ? [interactiveDismissDisabled(true)] : []),
            presentationDragIndicator('visible'),
            presentationBackground(t.c.bg),
            // The content runs to the sheet's bottom edge, under the home indicator, as Reading
            // settings does, rather than stopping short of it.
            ignoreSafeArea({ regions: 'container', edges: 'bottom' }),
          ]}
        >
          <RNHostView>
            <View style={{ flex: 1, backgroundColor: t.c.bg }}>
              <SheetHeader title={title} subtitle={subtitle} right={headerRight} onClose={onClose} top={t.spacing.xl} />
              <View style={{ flex: 1 }}>{children}</View>
            </View>
          </RNHostView>
        </Group>
      </BottomSheet>
    </Host>
  );
}
