// @fg/games — the only place the server learns about concrete games.
// To add a game: add its package as a dependency and list it here.
import type { AnyGameDefinition } from "@fg/engine";
import { badamSaat } from "@fg/game-badam-saat";
import { qwixx } from "@fg/game-qwixx";
import { tictactoe } from "@fg/game-tictactoe";

export const games = {
  tictactoe,
  qwixx,
  badamsaat: badamSaat,
} as const satisfies Record<string, AnyGameDefinition>;

export type GameId = keyof typeof games;

export function isGameId(id: string): id is GameId {
  return Object.hasOwn(games, id);
}

/** Look up a game by id (e.g. from a client's `start` message). */
export function getGame(id: string): AnyGameDefinition | undefined {
  return isGameId(id) ? games[id] : undefined;
}
