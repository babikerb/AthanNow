import React, { useState } from 'react';
import { Linking, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button } from '../design/Button';
import { Card } from '../design/Card';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { useLocation } from '../context/LocationContext';
import { space } from '../theme/theme';
import { LocationSheet } from './LocationSheet';

/**
 * Until a real place is set, every time in the app is Makkah's. Wherever times are shown this says so,
 * with the two ways out: share your location, or type your city. It goes away once either is done.
 */
export function LocationNudge({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const { isDefault, permission, status, refreshLocation } = useLocation();
  const [sheet, setSheet] = useState(false);
  if (!isDefault) return null;
  const off = permission === 'denied' || status === 'denied';
  return (
    <>
      <Card style={[{ gap: t.spacing.md }, style]} accessibilityRole="summary">
        <View style={{ gap: t.spacing.xs }}>
          <Text variant="headline">Times are for Makkah for now.</Text>
          <Text variant="subhead" color="textSecondary">
            Set where you are so your prayer times and reminders are right.
          </Text>
        </View>
        <View style={styles.actions}>
          <Button
            label={off ? 'Turn on location' : 'Use my location'}
            compact
            loading={status === 'loading'}
            onPress={() => (off ? Linking.openSettings().catch(() => {}) : refreshLocation())}
            style={styles.flex}
          />
          <Button label="Choose city" variant="secondary" compact onPress={() => setSheet(true)} style={styles.flex} />
        </View>
      </Card>
      <LocationSheet visible={sheet} onClose={() => setSheet(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
});
