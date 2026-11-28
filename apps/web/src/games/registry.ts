import { QwixxBoard } from "./qwixx";
import { TicTacToeBoard } from "./tictactoe";
import type { AnyGameComponent } from "./types";

/** UI component per gameId. Rules come from @fg/games; this is only presentation. */
export const gameComponents: Record<string, AnyGameComponent> = {
  tictactoe: TicTacToeBoard,
  qwixx: QwixxBoard,
};
