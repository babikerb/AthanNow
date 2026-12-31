import React from 'react';
import { View } from 'react-native';

import { ErrorState } from '../design/EmptyState';
import { useTheme } from '../design/theme';

/**
 * Holds a tab's failure to itself: if something in it throws while drawing, that tab says so and can
 * be drawn again, and the other tabs go on as they were.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode; name: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`[${this.props.name}] failed to draw`, error);
  }

  render() {
    if (this.state.failed) return <Fallback onRetry={() => this.setState({ failed: false })} />;
    return this.props.children;
  }
}

function Fallback({ onRetry }: { onRetry: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ErrorState fill title="This screen didn't load" line="The rest of the app is fine." onRetry={onRetry} />
    </View>
  );
}

/** A tab's screen inside its own ErrorBoundary. */
export function guarded<P extends object>(Screen: React.ComponentType<P>, name: string): React.ComponentType<P> {
  const Guarded = (props: P) => (
    <ErrorBoundary name={name}>
      <Screen {...props} />
    </ErrorBoundary>
  );
  Guarded.displayName = `Guarded(${name})`;
  return Guarded;
}
