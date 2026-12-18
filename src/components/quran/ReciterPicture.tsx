import React, { useState } from 'react';
import { Image, Text as RNText, View } from 'react-native';

import { FadeIn } from '../../design/Skeleton';
import { useTheme } from '../../design/theme';
import { useReciterPicture } from '../../recitation/reciterPictures';
import type { Reciter } from '../../recitation/reciters';
import { arabicStyle, radius } from '../../theme/theme';

/** The first letter of the reciter's family name, without its "the". */
const initial = (r: Reciter) => r.arabic.split(' ').pop()!.replace(/^ال/, '').charAt(0);

/**
 * A reciter's face in a circle. The first letter of their name in Arabic stands in its place until the
 * picture has loaded (it fades in over it), and stays if there's none or no connection.
 */
export function ReciterPicture({ reciter, size }: { reciter: Reciter; size: number }) {
  const t = useTheme();
  const url = useReciterPicture(reciter);
  const [loaded, setLoaded] = useState<string | null>(null);
  const circle = { width: size, height: size, borderRadius: radius.pill };
  return (
    // The name beside it says who it is.
    <View accessible={false} accessibilityElementsHidden style={[circle, { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface3 }]}>
      <RNText allowFontScaling={false} style={{ ...arabicStyle('small'), color: t.c.textSecondary }}>
        {initial(reciter)}
      </RNText>
      {url ? (
        <FadeIn key={url} when={loaded === url} style={[circle, { position: 'absolute', overflow: 'hidden', backgroundColor: t.c.surface3 }]}>
          <Image source={{ uri: url }} onLoad={() => setLoaded(url)} resizeMode="cover" style={{ width: size, height: size }} />
        </FadeIn>
      ) : null}
    </View>
  );
}
