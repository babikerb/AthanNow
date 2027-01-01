import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, InteractionManager, Linking, ScrollView, StyleSheet, View } from 'react-native';

import { useLocation } from '../context/LocationContext';
import { EmptyState, ErrorState } from '../design/EmptyState';
import { haptic } from '../design/haptics';
import { ListGroup, ListRow, SectionHeader } from '../design/List';
import { smooth } from '../design/motion';
import { SwipeList } from '../design/SwipeList';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { AppLocation, PlaceSuggestion, searchPlaces } from '../hooks/useLocation';
import { Sheet, SHEET_GUTTER, SheetSearchField } from './Sheet';
import { space } from '../theme/theme';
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
  const fadeRoom = useScrollFadeRoom();
  // Set when Current location is tapped: once the fix comes in, the sheet closes, as picking a city does.
  const askedForGps = useRef(false);
  // The keyboard comes up once the sheet has finished rising, not during it (the field is mounted
  // again then, so its autoFocus takes).
  const [presented, setPresented] = useState(false);
  useEffect(() => {
    if (!visible) {
      setPresented(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => setPresented(true), 350);
    });
    return () => {
      task.cancel();
      if (timer) clearTimeout(timer);
    };
  }, [visible]);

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
      if (!res.ok) haptic.warning();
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
  // A plain pick from a list: no haptic of its own (the system's lists are quiet).
  const pickPlace = (p: PlaceSuggestion) => {
    setLocationByPlace(p);
    close();
  };
  const pickRecent = (loc: AppLocation) => {
    selectRecent(loc);
    close();
  };
  const useCurrent = async () => {
    if (permission === 'denied') {
      Linking.openSettings().catch(() => {});
      return;
    }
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

  return (
    <Sheet visible={visible} onClose={close} title="Location" size="large">
      <SheetSearchField
        key={presented ? 'presented' : 'presenting'}
        placeholder="Search city or town"
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        onSubmitEditing={() => search.state === 'done' && search.places[0] && pickPlace(search.places[0])}
        autoFocus={presented && status !== 'ready'}
        accessibilityLabel="Search city or town"
      />

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: fadeRoom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {q.length >= 2 ? (
          search.state === 'searching' || search.state === 'idle' ? (
            <View style={[styles.state, styles.searching]} accessible accessibilityLabel="Searching">
              <ActivityIndicator color={t.c.textTertiary} />
              <Text variant="subhead" color="textSecondary">
                Searching
              </Text>
            </View>
          ) : search.state === 'offline' ? (
            <ErrorState
              glyph="wifi.slash"
              title="Couldn't search just now"
              line={recents.length > 0 ? 'Check your connection and try again. Your recent cities still work.' : 'Check your connection and try again.'}
              onRetry={() => setAttempt((a) => a + 1)}
              style={styles.state}
            />
          ) : search.places.length === 0 ? (
            <EmptyState glyph="magnifyingglass" title={`No places called “${q}”`} line="Try a nearby city." style={styles.state} />
          ) : (
            <ListGroup>
              {search.places.map((p) => (
                <ListRow key={p.id} title={p.name} subtitle={[p.admin1, p.country].filter(Boolean).join(', ') || undefined} onPress={() => pickPlace(p)} />
              ))}
            </ListGroup>
          )
        ) : (
          <>
            <ListGroup>
              <ListRow
                title="Current location"
                subtitle={gpsSubtitle}
                selected={usingGps}
                busy={status === 'loading' && !location.isManual}
                onPress={useCurrent}
                accessory={
                  permission === 'denied' ? (
                    <Text variant="subhead" color="accentText">
                      Turn on
                    </Text>
                  ) : undefined
                }
              />
            </ListGroup>

            {recents.length > 0 && (
              <>
                <SectionHeader title="Recent" />
                <SwipeList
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

const styles = StyleSheet.create({
  // The same margin as the header's title and the search field above.
  body: { paddingHorizontal: SHEET_GUTTER, paddingTop: space.sm },
  state: { paddingTop: space.huge },
  searching: { alignItems: 'center', gap: space.sm },
});
