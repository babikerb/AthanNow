import React, { useState } from 'react';
import { Image, View } from 'react-native';

import { FadeIn } from '../../design/Skeleton';
import { useReciterPictures } from '../../recitation/reciterPictures';
import type { Reciter } from '../../recitation/reciters';
import { radius } from '../../theme/theme';

/** A reciter's face in a circle; nothing at all, not even its room, while there are no pictures to show. */
export function ReciterPicture({ reciter, size }: { reciter: Reciter; size: number }) {
  const url = useReciterPictures()?.[reciter.id];
  const [loaded, setLoaded] = useState<string | null>(null);
  if (!url) return null;
  return (
    // The name beside it says who it is.
    <View accessible={false} accessibilityElementsHidden style={{ width: size, height: size }}>
      <FadeIn key={url} when={loaded === url}>
        <Image source={{ uri: url }} onLoad={() => setLoaded(url)} resizeMode="cover" style={{ width: size, height: size, borderRadius: radius.pill }} />
      </FadeIn>
    </View>
  );
}
