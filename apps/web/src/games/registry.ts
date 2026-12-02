import { QwixxBoard } from "./qwixx";
import { qwixxRules } from "./qwixx/how-to-play";
import { TicTacToeBoard } from "./tictactoe";
import type { AnyGameComponent, RuleStep } from "./types";

/** UI component per gameId. Rules come from @fg/games; this is only presentation. */
export const gameComponents: Record<string, AnyGameComponent> = {
  tictactoe: TicTacToeBoard,
  qwixx: QwixxBoard,
};

/** "How to play" walkthrough per gameId, for games that have one. */
export const gameRules: Partial<Record<string, RuleStep[]>> = {
  qwixx: qwixxRules,
};
