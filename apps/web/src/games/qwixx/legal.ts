import {
  activePlayer,
  COLORS,
  type Color,
  colorSum,
  markProblem,
  type QwixxAction,
  type QwixxState,
  qwixx,
  whiteSum,
} from "@fg/game-qwixx";
import { cellKey } from "./sheet";

/**
 * Which cells `me` can tap right now, and the action each tap sends.
 * Built only from the game's validate() — for highlighting; the server re-checks.
 */
export function legalCells(state: QwixxState, me: string): Map<string, QwixxAction> {
  const cells = new Map<string, QwixxAction>();
  const dice = state.dice;
  if (!dice) return cells;

  if (state.phase === "white") {
    const n = whiteSum(dice);
    for (const color of COLORS) {
      const action: QwixxAction = { type: "markWhite", color };
      if (qwixx.validate(state, action, me) === null) cells.set(cellKey(color, n), action);
    }
  } else if (state.phase === "color" && activePlayer(state) === me) {
    for (const color of COLORS) {
      for (const white of [0, 1] as const) {
        const n = colorSum(dice, color, white);
        if (n === null || cells.has(cellKey(color, n))) continue;
        const action: QwixxAction = { type: "markColor", color, white };
        if (qwixx.validate(state, action, me) === null) cells.set(cellKey(color, n), action);
      }
    }
  }
  return cells;
}

/**
 * Why tapping (`color`, `n`) does nothing for `me` right now — shown when someone taps a
 * cell that isn't highlighted. Only the exact dice sums are tappable, which isn't obvious.
 */
export function hintFor(
  state: QwixxState,
  me: string,
  color: Color,
  n: number,
  nameOf: (id: string) => string,
): string {
  const active = activePlayer(state);
  const dice = state.dice;
  if (state.phase === "over") return "The game is over";
  if (state.phase === "roll" || !dice) {
    return active === me ? "Roll the dice first" : `Waiting for ${nameOf(active)} to roll`;
  }
  if (state.sheets[me]?.rows[color].includes(n)) return "Already crossed off";

  if (state.phase === "white") {
    if (!qwixx.activePlayers(state).includes(me)) {
      return "You've used the white dice this roll — waiting for the others";
    }
    const sum = whiteSum(dice);
    if (n !== sum) return `White dice show ${sum} — tap a highlighted ${sum}, or Pass`;
    return markProblem(state, me, color, n) ?? `Tap a highlighted ${sum}, or Pass`;
  }

  // Color phase.
  if (active !== me) return `Only ${nameOf(active)} uses the colored dice now`;
  const sums = ([0, 1] as const)
    .map((w) => colorSum(dice, color, w))
    .filter((x): x is number => x !== null);
  if (sums.length === 0) return `The ${color} row is locked`;
  if (!sums.includes(n)) {
    const options = [...new Set(sums)].join(" or ");
    return `In ${color}, a white die + the ${color} die makes ${options} — or Pass`;
  }
  return markProblem(state, me, color, n) ?? "Tap a highlighted number, or Pass";
}

/**
 * Quick play: the move to make for `me` without asking, if there's one. Rolling when it's
 * your roll, and passing when no box can take the dice (the only thing left to do). Never
 * a cross: which box to cross, or whether to cross at all, is always the player's call.
 */
export function quickMove(
  state: QwixxState,
  me: string,
  legal: Map<string, QwixxAction>,
): QwixxAction | null {
  if (!state.seats.includes(me)) return null;
  if (state.phase === "roll") return activePlayer(state) === me ? { type: "roll" } : null;
  if (legal.size > 0 || !state.dice) return null;
  if (state.phase === "white" && !state.whiteSubmitted.includes(me)) return { type: "passWhite" };
  if (state.phase === "color" && activePlayer(state) === me) return { type: "passColor" };
  return null;
}
