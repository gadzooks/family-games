import { useRef } from "react";

/** Two taps closer together than this count as a double tap. */
export const DOUBLE_TAP_MS = 400;

export interface Tap {
  key: string;
  at: number;
}

/**
 * If a tap at `now` completes a double tap, the key of the first tap; otherwise null.
 * The second tap's own target doesn't matter: the first tap can change the layout (a card
 * lifts, the action bar changes), so a finger that doesn't move may land on a neighbour.
 */
export const doubleTapOf = (last: Tap | null, now: number, windowMs = DOUBLE_TAP_MS) =>
  last && now - last.at <= windowMs ? last.key : null;

/**
 * Double-tap detection done by hand: iOS Safari doesn't reliably fire `dblclick` on buttons.
 * Each tap returns the key of the first tap if it completes a double tap, else null.
 * A double tap resets, so a third quick tap starts over rather than counting twice.
 */
export function useDoubleTap(): (key: string) => string | null {
  const last = useRef<Tap | null>(null);
  return (key) => {
    const now = performance.now();
    const first = doubleTapOf(last.current, now);
    last.current = first === null ? { key, at: now } : null;
    return first;
  };
}

/**
 * The pick-to-play rule the card boards share: a tap selects a card and the action bar
 * confirms it, but a double tap (or, with quick play, any tap) plays it at once. Returns,
 * for each tap, the card to play right now (the first tap's card, if `playable`), or null
 * when the tap should just select.
 */
export function useTapToPlay(quickPlay: boolean) {
  const doubleTap = useDoubleTap();
  return (card: string, playable: readonly string[]): string | null => {
    const first = quickPlay ? card : doubleTap(card);
    return first !== null && playable.includes(first) ? first : null;
  };
}
