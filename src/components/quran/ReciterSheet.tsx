import { SymbolView } from 'expo-symbols';
import React from 'react';
import { ScrollView } from 'react-native';

import { ListGroup, ListRow } from '../../design/List';
import { useTheme } from '../../design/theme';
import { useRecitation } from '../../recitation/RecitationProvider';
import { RECITERS } from '../../recitation/reciters';
import { TOUCH_TARGET } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { ReciterPicture } from './ReciterPicture';

/** The reciters, each with their face and where they're from, the chosen one ticked. */
export const ReciterSheet = React.memo(function ReciterSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const r = useRecitation();
  return (
    <Sheet visible={visible} onClose={onClose} title="Reciter" size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge }}>
        <ListGroup dividerInset={t.spacing.lg + TOUCH_TARGET + t.spacing.md}>
          {RECITERS.map((x) => {
            const chosen = x.id === r.reciter.id;
            return (
              <ListRow
                key={x.id}
                leading={<ReciterPicture reciter={x} size={TOUCH_TARGET} />}
                title={x.name}
                subtitle={x.origin}
                selected={chosen}
                accessory={chosen ? <SymbolView name="checkmark" size={16} weight="semibold" tintColor={t.c.accentText} /> : <></>}
                onPress={() => {
                  if (!chosen) r.setReciter(x.id);
                  onClose();
                }}
              />
            );
          })}
        </ListGroup>
      </ScrollView>
    </Sheet>
  );
});
