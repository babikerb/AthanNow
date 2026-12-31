import { QuranReader } from 'quran-reader';
import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button } from '../../design/Button';
import { ListGroup, SectionHeader } from '../../design/List';
import { smooth } from '../../design/motion';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { type Display } from '../../quran/display';
import { TAJWEED_RULES } from '../../quran/tajweed';
import { radius, space } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { PageColourPicker } from './PageColourPicker';
import { previewHeight } from './ReaderSettings';

const nothing = () => {};

/**
 * Asked once, the first time the mushaf opens: the colour of its pages, shown as the pages
 * themselves, and whether tajweed is coloured on them. The page being read is at the top, as the
 * reader draws it, so each choice shows on it as it's made. Readers who chose their page colour
 * before tajweed was asked are asked about tajweed alone. Both live on in Reading settings.
 */
function PageColourPromptBody({
  visible,
  askColour,
  display,
  page,
  colors,
  dark,
  onDone,
}: {
  visible: boolean;
  /** The page colour is asked too (otherwise tajweed alone). */
  askColour: boolean;
  display: Display;
  /** The page being read, shown at the top in its colours. */
  page: number;
  colors: { bg: string; text: string; accent: string; recited: string };
  /** The page is a dark one. */
  dark: boolean;
  onDone: () => void;
}) {
  const t = useTheme();
  const [previewWidth, setPreviewWidth] = useState(0);
  const setTajweed = (tajweed: boolean) => {
    if (tajweed === display.tajweed) return;
    smooth();
    display.set({ tajweed });
  };
  return (
    <Sheet visible={visible} onClose={onDone} title={askColour ? 'Your page' : 'Tajweed colours'} size={askColour ? 'large' : 'medium'}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.huge }} showsVerticalScrollIndicator={false}>
        <ListGroup>
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={(e) => setPreviewWidth(Math.round(e.nativeEvent.layout.width))}
            style={{ height: previewWidth ? previewHeight(previewWidth) + t.spacing.md : 0, backgroundColor: colors.bg, overflow: 'hidden' }}
          >
            {visible ? (
              <QuranReader
                preview
                style={{ flex: 1 }}
                page={page}
                pageNonce={page}
                dark={dark}
                follow={false}
                topInset={0}
                bottomInset={0}
                surahTitles={[]}
                bookmarkedPages={[]}
                tajweed={display.tajweed}
                backgroundHex={colors.bg}
                inkHex={colors.text}
                accentHex={colors.accent}
                recitedHex={colors.recited}
                onPageChange={nothing}
                onTap={nothing}
                onAction={nothing}
              />
            ) : null}
          </View>
          {askColour ? <PageColourPicker display={display} /> : null}
        </ListGroup>

        <SectionHeader title="Tajweed" />
        <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
          <TajweedChoice label="With colours" spoken="With tajweed colours" coloured chosen={display.tajweed} onChoose={() => setTajweed(true)} />
          <TajweedChoice label="Plain" spoken="Plain text, no tajweed colours" coloured={false} chosen={!display.tajweed} onChoose={() => setTajweed(false)} />
        </View>

        <Button label="Done" fullWidth onPress={onDone} style={{ marginTop: t.spacing.xxl }} />
      </ScrollView>
    </Sheet>
  );
}

/** One of the two tajweed choices: its name over a row of the rule colours (or plain ink), ringed in
 *  the accent when chosen. */
function TajweedChoice({
  label,
  spoken,
  coloured,
  chosen,
  onChoose,
}: {
  label: string;
  spoken: string;
  coloured: boolean;
  chosen: boolean;
  onChoose: () => void;
}) {
  const t = useTheme();
  const ring = space.xxs;
  // The tile is on the app's own ground, so the rule colours for it (not the page's).
  const dark = t.scheme === 'dark';
  return (
    <PressableScale
      haptic="select"
      onPress={onChoose}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ selected: chosen }}
      style={{ flex: 1, padding: ring, borderRadius: radius.control + ring, borderCurve: 'continuous', backgroundColor: chosen ? t.c.accent : 'transparent' }}
    >
      <View style={{ minHeight: t.spacing.huge + t.spacing.xxl, borderRadius: radius.control, borderCurve: 'continuous', backgroundColor: t.c.surface1, alignItems: 'center', justifyContent: 'center', gap: t.spacing.sm, paddingVertical: t.spacing.md }}>
        <Text variant="subhead" style={{ fontWeight: chosen ? '600' : '400' }} color={chosen ? 'text' : 'textSecondary'}>
          {label}
        </Text>
        <View style={{ flexDirection: 'row', gap: t.spacing.xs }}>
          {TAJWEED_RULES.map((r) => (
            <View key={r.name} style={{ width: space.sm, height: space.sm, borderRadius: radius.pill, backgroundColor: coloured ? (dark ? r.dark : r.light) : t.c.glyphQuiet }} />
          ))}
        </View>
      </View>
    </PressableScale>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const PageColourPrompt = React.memo(PageColourPromptBody);
