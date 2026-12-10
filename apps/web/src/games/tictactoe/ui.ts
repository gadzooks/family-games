import type { GameUi } from "../types";
import { TicTacToeBoard } from ".";

export const tictactoeUi: GameUi = {
  Board: TicTacToeBoard,
  blurb: "Three in a row",
  introKind: "board",
  undoLabel: (a) => (a.type === "place" ? "Placing your mark" : null),
};
