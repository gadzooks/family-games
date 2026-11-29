import type { GameDefinition, PlayerId } from "@fg/engine";
import { z } from "zod";

export interface TicTacToeState {
  /** [first player (X), second player (O)]. */
  players: [PlayerId, PlayerId];
  /** 9 cells, row-major: 0 1 2 / 3 4 5 / 6 7 8. */
  board: (PlayerId | null)[];
  turn: PlayerId;
  winner: PlayerId | null;
  draw: boolean;
}

export const ticTacToeActionSchema = z.object({
  type: z.literal("place"),
  cell: z.number().int().min(0).max(8),
});
export type TicTacToeAction = z.infer<typeof ticTacToeActionSchema>;

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

function findWinner(board: (PlayerId | null)[]): PlayerId | null {
  for (const [a, b, c] of LINES) {
    const p = board[a];
    if (p && p === board[b] && p === board[c]) return p;
  }
  return null;
}

const isOver = (s: TicTacToeState) => s.winner !== null || s.draw;

export const tictactoe: GameDefinition<TicTacToeState, TicTacToeAction> = {
  id: "tictactoe",
  name: "Tic-tac-toe",
  openInformation: true,
  minPlayers: 2,
  maxPlayers: 2,
  actionSchema: ticTacToeActionSchema,

  // Seat order decides who goes first (players[0] is X). Ctx is unused — no randomness.
  setup(players) {
    const [x, o] = players;
    if (players.length !== 2 || !x || !o) throw new Error("Tic-tac-toe needs exactly 2 players");
    return { players: [x, o], board: Array(9).fill(null), turn: x, winner: null, draw: false };
  },

  activePlayers(state) {
    return isOver(state) ? [] : [state.turn];
  },

  validate(state, action, by) {
    if (!state.players.includes(by)) return "You are not in this game";
    if (isOver(state)) return "The game is over";
    if (state.turn !== by) return "It's not your turn";
    if (!Number.isInteger(action.cell) || action.cell < 0 || action.cell > 8) {
      return "No such cell";
    }
    if (state.board[action.cell] !== null) return "That cell is already taken";
    return null;
  },

  apply(state, action, by) {
    const board = state.board.slice();
    board[action.cell] = by;
    const winner = findWinner(board);
    const draw = winner === null && board.every((c) => c !== null);
    const [x, o] = state.players;
    const turn = winner || draw ? state.turn : by === x ? o : x;
    return { ...state, board, turn, winner, draw };
  },

  // Tic-tac-toe has no hidden information.
  viewFor(state) {
    return state;
  },

  result(state) {
    if (!isOver(state)) return { over: false };
    return { over: true, winners: state.winner ? [state.winner] : [] };
  },
};
