// How long a computer player waits before moving, shared by the server's Durable Object and
// the phone's local room (solo play offline). Pure: the caller passes in its randomness.

import { getGame } from "@fg/games";
import { dueBots, fastPace, type RoomState } from "./room";

/** How long a computer player "thinks" before moving, so humans can follow along. */
export const BOT_THINK_MS = { min: 900, max: 1800 };
/** With "fast computers" on for everyone seated, bots wait this fraction of the usual time. */
export const FAST_PACE = 0.25;

/** The game's own pacing hint (GameDefinition.botPauseMs) for the change prev → next. */
function gamePause(prev: RoomState | null | undefined, next: RoomState): number {
  const a = prev?.game;
  const b = next.game;
  if (!a || !b || a.id !== b.id) return 0;
  return getGame(b.id)?.botPauseMs?.(a.state, b.state) ?? 0;
}

/**
 * How long until the next computer should move after `prev → room`, or null if no computer
 * is due. Runs game code (activePlayers, botPauseMs), so callers run it before saving.
 * `fastScale` replaces FAST_PACE when everyone seated asked for fast computers.
 */
export function botWaitMs(
  room: RoomState,
  prev: RoomState | null | undefined,
  random: () => number,
  fastScale = FAST_PACE,
): number | null {
  if (dueBots(room).length === 0) return null;
  const think = BOT_THINK_MS.min + random() * (BOT_THINK_MS.max - BOT_THINK_MS.min);
  const pause = gamePause(prev, room);
  return (think + pause) * (fastPace(room) ? fastScale : 1);
}
