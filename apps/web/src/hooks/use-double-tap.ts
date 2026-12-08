import { useRef } from "react";

/** Two taps on the same thing closer together than this count as a double tap. */
export const DOUBLE_TAP_MS = 400;

export interface Tap {
  key: string;
  at: number;
}

/** Is a tap on `key` at `now` the second half of a double tap after `last`? */
export const isDoubleTap = (last: Tap | null, key: string, now: number, windowMs = DOUBLE_TAP_MS) =>
  !!last && last.key === key && now - last.at <= windowMs;

/**
 * Double-tap detection done by hand: iOS Safari doesn't reliably fire `dblclick` on buttons,
 * so each tap reports whether it completed a double tap on the same key. A double tap
 * resets, so a third quick tap starts over rather than counting twice.
 */
export function useDoubleTap(): (key: string) => boolean {
  const last = useRef<Tap | null>(null);
  return (key) => {
    const now = performance.now();
    const double = isDoubleTap(last.current, key, now);
    last.current = double ? null : { key, at: now };
    return double;
  };
}
