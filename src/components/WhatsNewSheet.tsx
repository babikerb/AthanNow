import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOnboarding } from '../context/OnboardingContext';
import { useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { Text } from '../design/Text';
import { radius, space, useTheme } from '../theme/theme';
import { APP_VERSION, currentWhatsNew, VERSION_LABEL } from '../whatsNew';
import { Sheet, SHEET_GUTTER } from './Sheet';

/** How long Home is up before the notes come over it: long enough for the sky to settle. */
const SETTLE_MS = 1200;
/** The small round dot before each line. */
const DOT = space.xs + space.xxs;

/** One line of the notes: a small dot, centred on its first line, then the words. */
function Line({ children }: { children: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={children} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing.md }}>
      {/* A blank line of the same text, so the dot sits on the first line at any text size. */}
      <View style={{ width: DOT, justifyContent: 'center' }}>
        <Text variant="body" numberOfLines={1} style={{ opacity: 0, width: DOT }}>
          {' '}
        </Text>
        <View style={{ position: 'absolute', left: 0, width: DOT, height: DOT, borderRadius: radius.pill, backgroundColor: t.c.textTertiary }} />
      </View>
      <Text variant="body" style={{ flex: 1 }}>
        {children}
      </Text>
    </View>
  );
}

/** This version's changes, as plain patch notes: a heading for each change, its lines under it. */
export function WhatsNewSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const sections = currentWhatsNew();
  return (
    <Sheet visible={visible} onClose={onClose} title="What's new" subtitle={`Version ${VERSION_LABEL}`} size="large">
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: SHEET_GUTTER, paddingTop: t.spacing.sm, paddingBottom: t.spacing.xl, gap: t.spacing.xxl }}>
          {sections.map((section) => (
            <View key={section.title} style={{ gap: t.spacing.sm }}>
              <Text variant="headline" header>
                {section.title}
              </Text>
              {section.lines.map((line) => (
                <Line key={line}>{line}</Line>
              ))}
            </View>
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: SHEET_GUTTER, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.lg }}>
          <Button label="Continue" solid fullWidth onPress={onClose} />
        </View>
      </View>
    </Sheet>
  );
}

/**
 * Shows this version's notes once, over Home, to someone who updated from an earlier version. An
 * update is told by the finished setup already saved when the app opens (settings `onboardingComplete`,
 * written by every version since 4.0); a new install marks the version seen as its setup ends, so it
 * never shows there. No notes for this version, nothing.
 */
export function WhatsNewPrompt({ launched, onHome }: { launched: boolean; onHome: boolean }) {
  const settings = useSettings();
  const { active: onboarding } = useOnboarding();
  const [open, setOpen] = useState(false);
  const { update } = settings;
  const due =
    settings.ready && settings.onboardingComplete && settings.whatsNewSeen !== APP_VERSION && currentWhatsNew().length > 0;
  useEffect(() => {
    if (!due || !launched || !onHome || onboarding) return;
    // Seen once it's shown, so leaving the app with it open doesn't bring it back.
    const id = setTimeout(() => {
      setOpen(true);
      update({ whatsNewSeen: APP_VERSION });
    }, SETTLE_MS);
    return () => clearTimeout(id);
  }, [due, launched, onHome, onboarding, update]);
  return <WhatsNewSheet visible={open} onClose={() => setOpen(false)} />;
}
