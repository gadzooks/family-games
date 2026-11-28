import {
  activePlayer,
  COLORS,
  colorSum,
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
