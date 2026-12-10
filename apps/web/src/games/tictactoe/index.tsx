import { type TicTacToeAction, type TicTacToeState, tictactoe } from "@fg/game-tictactoe";
import type { GameProps } from "../types";

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

/** Purely for highlighting — the server decides who actually won. */
function winningLine(board: (string | null)[]): number[] {
  return (
    LINES.find(
      ([a, b, c]) =>
        board[a as number] &&
        board[a as number] === board[b as number] &&
        board[a as number] === board[c as number],
    ) ?? []
  );
}

export function TicTacToeBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
}: GameProps<TicTacToeState, TicTacToeAction>) {
  const [x] = view.players;
  // When viewing someone else's screen, "You" would be confusing: use real names.
  const nameOf = (id: string) =>
    id === me && !readOnly ? "You" : (players.find((p) => p.id === id)?.name ?? "?");
  const line = winningLine(view.board);

  let status: string;
  if (view.winner) {
    status = view.winner === me && !readOnly ? "You win! 🎉" : `${nameOf(view.winner)} wins`;
  } else if (view.draw) status = "It's a draw";
  else if (view.turn === me) status = readOnly ? `${nameOf(me)}'s turn` : "Your turn";
  else status = `Waiting for ${nameOf(view.turn)}…`;

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="flex w-full max-w-xs items-center justify-between text-sm font-medium">
        {view.players.map((id) => (
          <span
            key={id}
            className={`flex items-center gap-2 rounded-full px-3 py-1 ${
              view.turn === id && !view.winner && !view.draw ? "bg-ink text-paper" : "text-ink/60"
            }`}
          >
            <Mark who={id === x ? "X" : "O"} small />
            {nameOf(id)}
          </span>
        ))}
      </div>

      <div className="grid w-full max-w-xs grid-cols-3 gap-2 rounded-3xl bg-ink/10 p-2">
        {view.board.map((cell, i) => {
          const action = { type: "place", cell: i } as const;
          // validate() only greys out cells; the server re-checks every move.
          const legal = canAct && tictactoe.validate(view, action, me) === null;
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: cells are fixed positions.
              key={i}
              type="button"
              disabled={!legal}
              onClick={() => sendAction(action)}
              aria-label={`Cell ${i + 1}${cell ? `, ${nameOf(cell)}` : ""}`}
              className={`flex aspect-square items-center justify-center rounded-2xl transition ${
                line.includes(i) ? "bg-sun" : "bg-paper"
              } ${legal ? "cursor-pointer hover:bg-sun/40 active:scale-95" : ""}`}
            >
              {cell && <Mark who={cell === x ? "X" : "O"} />}
            </button>
          );
        })}
      </div>

      <p className="font-display text-2xl font-bold" aria-live="polite">
        {status}
      </p>
    </div>
  );
}

function Mark({ who, small = false }: { who: "X" | "O"; small?: boolean }) {
  const size = small ? "size-4" : "size-3/5";
  return who === "X" ? (
    <svg viewBox="0 0 24 24" className={`${size} text-berry`} aria-hidden="true">
      <path
        d="M5 5l14 14M19 5L5 19"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className={`${size} text-lake`} aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="3.5" />
    </svg>
  );
}
