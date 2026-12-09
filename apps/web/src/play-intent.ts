import { getGame } from "@fg/games";

/**
 * What the player picked on the home page, carried to the new room in the router's
 * location state (not the URL, so a reload or shared link doesn't replay it).
 *   solo: fill the table with computers and start straight away.
 *   otherwise: just pre-select the game in the lobby and wait for others.
 */
export interface PlayIntent {
  gameId: string;
  solo?: boolean;
}

export function readPlayIntent(state: unknown): PlayIntent | null {
  if (!state || typeof state !== "object") return null;
  const { gameId, solo } = state as Partial<PlayIntent>;
  return typeof gameId === "string" && getGame(gameId) ? { gameId, solo: solo === true } : null;
}

/** Seats for a solo game: you plus computers, up to 4 (a full card table). */
export function soloSeats(gameId: string): number {
  const def = getGame(gameId);
  return def ? Math.max(def.minPlayers, Math.min(def.maxPlayers, 4)) : 0;
}
