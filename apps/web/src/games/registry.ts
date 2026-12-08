import { BadamBoard } from "./badam-saat";
import { badamRules } from "./badam-saat/how-to-play";
import { FiveBoard } from "./five-three-two";
import { fiveRules } from "./five-three-two/how-to-play";
import { MendiBoard } from "./mendicot";
import { mendiRules } from "./mendicot/how-to-play";
import { QwixxBoard } from "./qwixx";
import { qwixxRules } from "./qwixx/how-to-play";
import { TicTacToeBoard } from "./tictactoe";
import type { AnyGameComponent, RuleStep } from "./types";

/** UI component per gameId. Rules come from @fg/games; this is only presentation. */
export const gameComponents: Record<string, AnyGameComponent> = {
  tictactoe: TicTacToeBoard,
  qwixx: QwixxBoard,
  badamsaat: BadamBoard,
  fivethreetwo: FiveBoard,
  mendicot: MendiBoard,
};

/** "How to play" walkthrough per gameId, for games that have one. */
export const gameRules: Partial<Record<string, RuleStep[]>> = {
  qwixx: qwixxRules,
  badamsaat: badamRules,
  fivethreetwo: fiveRules,
  mendicot: mendiRules,
};

/**
 * Games whose board shows the players itself, in its own quieter way: the room's row of
 * name chips is hidden while one of these is being played (it comes back between games).
 */
export const ownSeats: ReadonlySet<string> = new Set(["badamsaat", "fivethreetwo", "mendicot"]);
