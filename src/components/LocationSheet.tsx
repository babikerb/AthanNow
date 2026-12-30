import { SymbolView } from 'expo-symbols';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLocation } from '../context/LocationContext';
import { Button } from '../design/Button';
import { haptic } from '../design/haptics';
import { smooth } from '../design/motion';
import { SwipeList } from '../design/SwipeList';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { AppLocation, PlaceSuggestion, searchPlaces } from '../hooks/useLocation';
import { Sheet, SheetSearchField } from './Sheet';
import { space, radius, TOUCH_TARGET } from '../theme/theme';
import { ScrollFade, useScrollFadeRoom } from '../design/ScrollFade';

type Search = { state: 'idle' } | { state: 'searching' } | { state: 'done'; places: PlaceSuggestion[] } | { state: 'offline' };

/**
 * Choose where prayer times are calculated for. Search is pinned at the top; while typing, results
 * replace the Current location and Recent sections (Apple Weather's pattern).
 */
export function LocationSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const { location, status, permission, approximate, recents, refreshLocation, setLocationByPlace, selectRecent, removeRecent } = useLocation();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>({ state: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const insets = useSafeAreaInsets();
  const fadeRoom = useScrollFadeRoom();
  // Set when Current location is tapped: once the fix comes in, the sheet closes, as picking a city does.
  const askedForGps = useRef(false);

  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) {
      setSearch({ state: 'idle' });
      return;
    }
    setSearch({ state: 'searching' });
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await searchPlaces(q, controller.signal);
      if (controller.signal.aborted) return;
      // The places come in smoothly, not with a jump.
      smooth();
      setSearch(res.ok ? { state: 'done', places: res.places } : { state: 'offline' });
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q, attempt]);

  const close = () => {
    setQuery('');
    onClose();
  };
  const pickPlace = (p: PlaceSuggestion) => {
    haptic.success();
    setLocationByPlace(p);
    close();
  };
  const pickRecent = (loc: AppLocation) => {
    haptic.success();
    selectRecent(loc);
    close();
  };
  const useCurrent = async () => {
    if (permission === 'denied') {
      Linking.openSettings().catch(() => {});
      return;
    }
    haptic.light();
    askedForGps.current = true;
    await refreshLocation();
  };
  useEffect(() => {
    if (!visible) {
      askedForGps.current = false;
      return;
    }
    if (!askedForGps.current) return;
    if (status === 'ready' && !location.isManual) {
      askedForGps.current = false;
      haptic.success();
      close();
    } else if (status === 'error' || status === 'denied') {
      askedForGps.current = false;
    }
  }, [visible, status, location]); // eslint-disable-line react-hooks/exhaustive-deps

  // Current location row copy for each state.
  const usingGps = !location.isManual && status === 'ready';
  const gpsSubtitle =
    permission === 'denied'
      ? 'Location is off for MyDeen'
      : status === 'loading' && !location.isManual
        ? 'Finding your city'
        : status === 'error' && !location.isManual
          ? "Couldn't find you. Tap to try again."
          : permission === 'undetermined'
            ? 'Allow access to find your city'
            : usingGps
              ? approximate
                ? `${location.city}, approximate. Fine for prayer times.`
                : location.city
              : 'Use where you are now';

  const groupStyle = [styles.group, { backgroundColor: t.c.surface1 }];
  const divider = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.hairline };

  return (
    <Sheet visible={visible} onClose={close} title="Location" size="large">
      <SheetSearchField
        placeholder="Search city or town"
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        onSubmitEditing={() => search.state === 'done' && search.places[0] && pickPlace(search.places[0])}
        autoFocus={visible && status !== 'ready'}
        accessibilityLabel="Search city or town"
      />

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: fadeRoom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        {q.length >= 2 ? (
          search.state === 'searching' || search.state === 'idle' ? (
            <View style={styles.state}>
              <ActivityIndicator color={t.c.textTertiary} />
            </View>
          ) : search.state === 'offline' ? (
            <View style={styles.state}>
              <Text variant="subhead" color="textSecondary" style={styles.center}>
                {recents.length > 0
                  ? "Couldn't search just now. Check your connection and try again. Your recent cities still work."
                  : "Couldn't search just now. Check your connection and try again."}
              </Text>
              <Button variant="secondary" label="Try again" onPress={() => setAttempt((a) => a + 1)} style={{ alignSelf: 'center' }} />
            </View>
          ) : search.places.length === 0 ? (
            <View style={styles.state}>
              <Text variant="subhead" color="textSecondary" style={styles.center}>
                No places called “{q}”. Try a nearby city.
              </Text>
            </View>
          ) : (
            <View style={groupStyle}>
              {search.places.map((p, i) => (
                <Row key={p.id} title={p.name} subtitle={[p.admin1, p.country].filter(Boolean).join(', ')} onPress={() => pickPlace(p)} style={i > 0 && divider} />
              ))}
            </View>
          )
        ) : (
          <>
            <View style={groupStyle}>
              <Row
                title="Current location"
                subtitle={gpsSubtitle}
                selected={usingGps}
                busy={status === 'loading' && !location.isManual}
                onPress={useCurrent}
                trailing={
                  permission === 'denied' ? (
                    <Text variant="subhead" color="accentText">
                      Turn on
                    </Text>
                  ) : undefined
                }
              />
            </View>

            {recents.length > 0 && (
              <>
                <View style={styles.sectionHeader}>
                  <Text variant="footnote" color="textSecondary" header>
                    Recent
                  </Text>
                </View>
                <SwipeList
                  corner={radius.card}
                  deleteLabel="Remove"
                  rows={recents.map((r) => ({
                    key: `${r.latitude},${r.longitude}`,
                    title: r.city,
                    subtitle: r.region,
                    checked: location.isManual && Math.abs(r.latitude - location.latitude) < 0.01 && Math.abs(r.longitude - location.longitude) < 0.01,
                    onPress: () => pickRecent(r),
                  }))}
                  onDelete={(key) => {
                    const r = recents.find((x) => `${x.latitude},${x.longitude}` === key);
                    if (r) removeRecent(r);
                  }}
                />
              </>
            )}
          </>
        )}
      </ScrollView>
      <ScrollFade />
    </Sheet>
  );
}

function Row({
  icon,
  title,
  subtitle,
  selected,
  busy,
  trailing,
  onPress,
  style,
}: {
  icon?: 'location.fill';
  title: string;
  subtitle?: string;
  selected?: boolean;
  busy?: boolean;
  trailing?: React.ReactNode;
  onPress: () => void;
  style?: any;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityState={{ selected: !!selected, busy: !!busy }}
      style={({ pressed }) => [styles.row, style, pressed && { backgroundColor: t.c.surface3 }]}
    >
      {icon && <SymbolView name={icon} size={space.lg} tintColor={t.c.textSecondary} />}
      <View style={styles.rowText}>
        <Text variant="body" numberOfLines={1} color={selected ? 'accentText' : 'text'} style={selected ? { fontWeight: '600' } : undefined}>
          {title}
        </Text>
        {!!subtitle && (
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {busy ? <ActivityIndicator color={t.c.textTertiary} /> : trailing ?? null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The same margin as the header's title and the search field above.
  body: { paddingHorizontal: space.xl, paddingTop: space.sm },
  group: { borderRadius: radius.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH_TARGET + space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rowText: { flex: 1 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.xxl, paddingBottom: space.sm },
  state: { alignItems: 'center', paddingTop: space.huge, paddingHorizontal: space.xxl, gap: space.sm },
  center: { textAlign: 'center' },
});
