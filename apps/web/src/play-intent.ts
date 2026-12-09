import { getGame } from "@fg/games";
import { BOT_LEVELS, type BotLevelName } from "@fg/protocol";
import { allowedCounts } from "./player-counts";

/**
 * What the player picked on the home page, carried to the new room in the router's
 * location state (not the URL, so a reload or shared link doesn't replay it).
 *   solo: fill the table with computers (playing at `level`) and start straight away.
 *   otherwise: just pre-select the game in the lobby and wait for others.
 */
export interface PlayIntent {
  gameId: string;
  solo?: boolean;
  level?: BotLevelName;
}

export function readPlayIntent(state: unknown): PlayIntent | null {
  if (!state || typeof state !== "object") return null;
  const { gameId, solo, level } = state as Partial<PlayIntent>;
  if (typeof gameId !== "string" || !getGame(gameId)) return null;
  const known = BOT_LEVELS.find((l) => l === level);
  return { gameId, solo: solo === true, ...(known ? { level: known } : {}) };
}

/** Seats for a solo game: you plus computers, up to 4 (a full card table). */
export function soloSeats(gameId: string): number {
  const def = getGame(gameId);
  if (!def) return 0;
  const counts = allowedCounts(def);
  return [...counts].reverse().find((n) => n <= 4) ?? (counts[0] as number);
}
