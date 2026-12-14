import { useCallback, useRef } from 'react';

/**
 * A handler that stays the same function from render to render but always runs the latest code (so
 * it sees the latest state). Given to a memoised child, it doesn't make the child redraw.
 */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}
