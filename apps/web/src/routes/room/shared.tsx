// Small helpers shared by the room screen's pieces.

import { getGame } from "@fg/games";
import type { StateMessage } from "@fg/protocol";

/** Is `me` watching rather than seated? */
export const isSpectator = (state: StateMessage, me: string) =>
  state.room.spectators.some((p) => p.id === me);

/** Can the client show this game from another player's seat? (Nothing hidden.) */
export const canViewAs = (state: StateMessage) =>
  state.room.status !== "lobby" && !!getGame(state.gameId ?? "")?.openInformation;

/**
 * Which seat the game area shows: the chosen perspective, else our own seat. A spectator
 * who hasn't picked anyone follows whoever the game is waiting on (or the first seat).
 */
export function shownSeat(state: StateMessage, me: string, perspective: string | null): string {
  if (perspective && canViewAs(state)) return perspective;
  if (!isSpectator(state, me) || !canViewAs(state)) return me;
  return state.activePlayers?.[0] ?? state.gamePlayers?.[0] ?? me;
}

export function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      {children}
    </div>
  );
}
