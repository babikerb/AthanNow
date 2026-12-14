import { AccessibilityInfo, LayoutAnimation } from 'react-native';
import { motion } from '../theme/theme';

let reduce = false;
void AccessibilityInfo.isReduceMotionEnabled().then((v) => (reduce = v));
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => (reduce = v));

/**
 * The next layout change (a row added or taken away, a section coming or going) animated by the
 * system, in Core Animation, rather than jumping: things move to their new places and fade in or out.
 * Call it just before the state change. A cross-fade only, with Reduce Motion on.
 */
export function smooth(duration: number = motion.duration.standard) {
  LayoutAnimation.configureNext(
    reduce
      ? LayoutAnimation.create(duration, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity)
      : {
          duration,
          create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
          update: { type: LayoutAnimation.Types.spring, springDamping: 0.9 },
          delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        },
  );
}
