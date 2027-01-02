import type { PlayerId } from "./types";

// Between rounds of a card game every seated player presses "ready", and the next round is
// dealt once they all have.

interface Waiting {
  seats: readonly PlayerId[];
  ready: readonly PlayerId[];
}

/** The players the table is still waiting for. */
export const notReady = (s: Waiting): PlayerId[] => s.seats.filter((p) => !s.ready.includes(p));

/** Checks a "ready" press: only between rounds, and once each. */
export function checkReady(s: Waiting, betweenRounds: boolean, by: PlayerId): string | null {
  if (!betweenRounds) return "Not now";
  return s.ready.includes(by) ? "Already ready" : null;
}
