import { type GameId, games } from "@fg/games";
import { savedOptions } from "../storage";
import { badamUi } from "./badam-saat/ui";
import { connectFiveUi } from "./connect-five/ui";
import { fiveUi } from "./five-three-two/ui";
import { mendiUi } from "./mendicot/ui";
import { qwixxUi } from "./qwixx/ui";
import { sariUi } from "./saripat/ui";
import { tictactoeUi } from "./tictactoe/ui";
import type { GameUi } from "./types";

/**
 * Each game's screen, rules walkthrough, keys, house rules and so on (see GameUi), by id.
 * Every game in @fg/games needs an entry, so a misspelled or forgotten id fails the type
 * check. `null` says on purpose that a game has no screen yet: its rules can land (and be
 * tested on the server) before its UI.
 */
const gameUis: Record<GameId, GameUi | null> = {
  tictactoe: tictactoeUi,
  qwixx: qwixxUi,
  badamsaat: badamUi,
  fivethreetwo: fiveUi,
  mendicot: mendiUi,
  saripat: sariUi,
  connectfive: connectFiveUi,
};

/** The UI for a game id from the server (undefined for an unknown id or one with no screen). */
export function gameUi(gameId: string | null | undefined): GameUi | undefined {
  return gameId && Object.hasOwn(gameUis, gameId)
    ? (gameUis[gameId as GameId] ?? undefined)
    : undefined;
}

/** The games this app can show, in registry order. */
export const shownGames = Object.values(games).filter((g) => gameUi(g.id));

/** The house rules to start `gameId` with: last used here, else the app's defaults. */
export function startOptions(gameId: string): Record<string, boolean> | undefined {
  const known = gameUi(gameId)?.options;
  if (!known) return undefined;
  return { ...known.defaults, ...savedOptions(gameId) };
}
