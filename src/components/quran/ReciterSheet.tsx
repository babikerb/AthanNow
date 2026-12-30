import { hasReciterMenu, ReciterMenu } from 'quran-reader';
import React, { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ListGroup, ListRow } from '../../design/List';
import { PressableScale } from '../../design/PressableScale';
import { useTheme } from '../../design/theme';
import { useRecitation } from '../../recitation/RecitationProvider';
import { loadReciterPictures, useReciterPictures } from '../../recitation/reciterPictures';
import { RECITERS } from '../../recitation/reciters';
import { TOUCH_TARGET } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { ReciterPicture } from './ReciterPicture';
import { ScrollFade, useScrollFadeRoom } from '../../design/ScrollFade';

/**
 * The reciter, tap to choose another: the system's own pull-down menu opens from it, the same glass
 * as the contents at the top of the reader, every reciter with their face beside the name (names
 * alone without a connection) and the chosen one marked. A build without the menu opens the list of
 * reciters instead (`onFallback`).
 */
export function ReciterChooser({
  children,
  onFallback,
  style,
}: {
  children: React.ReactNode;
  /** Opens the list of reciters, where there's no menu to open. */
  onFallback?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const fadeRoom = useScrollFadeRoom();
  const r = useRecitation();
  const pictures = useReciterPictures();
  useEffect(() => {
    void loadReciterPictures();
  }, []);
  const items = useMemo(
    () => RECITERS.map((x) => ({ id: x.id, title: x.name, picture: pictures?.[x.id], chosen: x.id === r.reciter.id })),
    [pictures, r.reciter.id],
  );
  const label = `Reciter, ${r.reciter.name}`;
  if (!hasReciterMenu) {
    return (
      <PressableScale onPress={onFallback} style={style} accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Choose another reciter">
        {children}
      </PressableScale>
    );
  }
  return (
    <View style={style}>
      {/* What it opens from, under the menu's clear button (which VoiceOver reads instead). */}
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
      <ReciterMenu
        style={StyleSheet.absoluteFill}
        items={items}
        scheme={t.scheme === 'dark' ? 'dark' : 'light'}
        label={label}
        hint="Choose another reciter"
        onChoose={(id) => id !== r.reciter.id && r.setReciter(id)}
      />
    </View>
  );
}

/** The reciters as a list, each with their face (names alone without a connection), the chosen one marked. */
export const ReciterSheet = React.memo(function ReciterSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const fadeRoom = useScrollFadeRoom();
  const r = useRecitation();
  const pictured = !!useReciterPictures();
  useEffect(() => {
    if (visible) void loadReciterPictures();
  }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Reciter" size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: fadeRoom }}>
        <ListGroup dividerInset={pictured ? t.spacing.lg + TOUCH_TARGET + t.spacing.md : t.spacing.lg}>
          {RECITERS.map((x) => {
            const chosen = x.id === r.reciter.id;
            return (
              <ListRow
                key={x.id}
                leading={<ReciterPicture reciter={x} size={TOUCH_TARGET} />}
                title={x.name}
                selected={chosen}
                accessory={<></>}
                onPress={() => {
                  if (!chosen) r.setReciter(x.id);
                  onClose();
                }}
              />
            );
          })}
        </ListGroup>
      </ScrollView>
      <ScrollFade />
    </Sheet>
  );
});
