// Computer players for Qwixx. Pure: same inputs (and same ctx.random) → same move.
//
// The bot only *chooses* among actions; the server still runs its choice through
// validate() and apply() like a human's. Every candidate here is also checked with
// qwixx.validate(), so a bot can never get stuck sending something illegal.

import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  activePlayer,
  COLORS,
  type Color,
  cellIndex,
  colorSum,
  LAST_INDEX,
  MAX_PENALTIES,
  markProblem,
  PENALTY_POINTS,
  type QwixxAction,
  type QwixxState,
  qwixx,
  ROW_NUMBERS,
  rowCount,
  type Sheet,
  scoreSheet,
  whiteSum,
} from "./qwixx";

/** A possible cross: which row, which number, and the action that makes it. */
interface Mark {
  color: Color;
  n: number;
  action: QwixxAction;
}

export function qwixxBot(
  state: QwixxState,
  player: PlayerId,
  level: BotLevel,
  ctx: GameCtx,
): QwixxAction | null {
  const legal = (a: QwixxAction) => qwixx.validate(state, a, player) === null;

  if (legal({ type: "roll" })) return { type: "roll" };

  const white = legal({ type: "passWhite" });
  const color = legal({ type: "passColor" });
  if (!white && !color) return null; // nothing for this player to do right now

  const marks = white ? whiteMarks(state, player) : colorMarks(state, player);
  const pass: QwixxAction = white ? { type: "passWhite" } : { type: "passColor" };
  const choice =
    level === "easy"
      ? easy(state, player, marks, ctx)
      : level === "medium"
        ? medium(state, player, marks)
        : hard(state, player, marks);
  const action = choice?.action ?? pass;
  return legal(action) ? action : pass;
}

// ---------------------------------------------------------------------------
// Candidate marks
// ---------------------------------------------------------------------------

function whiteMarks(state: QwixxState, player: PlayerId): Mark[] {
  if (!state.dice) return [];
  const n = whiteSum(state.dice);
  return COLORS.filter((c) => markProblem(state, player, c, n) === null).map((c) => ({
    color: c,
    n,
    action: { type: "markWhite", color: c },
  }));
}

function colorMarks(state: QwixxState, player: PlayerId): Mark[] {
  const out: Mark[] = [];
  const dice = state.dice;
  if (!dice) return out;
  for (const c of COLORS) {
    for (const w of [0, 1] as const) {
      const n = colorSum(dice, c, w);
      if (n === null || markProblem(state, player, c, n) !== null) continue;
      if (out.some((m) => m.color === c && m.n === n)) continue; // both whites give the same sum
      out.push({ color: c, n, action: { type: "markColor", color: c, white: w } });
    }
  }
  return out;
}

/** How many open cells a mark would jump over (they can never be crossed later). */
function skipped(sheet: Sheet, m: Mark): number {
  const last = Math.max(-1, ...sheet.rows[m.color].map((x) => cellIndex(m.color, x)));
  return cellIndex(m.color, m.n) - last - 1;
}

// ---------------------------------------------------------------------------
// Easy: a random mark that doesn't skip too much, often passing (and not minding
// penalties). Beatable, but not silly.
// ---------------------------------------------------------------------------

function easy(state: QwixxState, player: PlayerId, marks: Mark[], ctx: GameCtx): Mark | null {
  const sheet = state.sheets[player] as Sheet;
  const ok = marks.filter((m) => skipped(sheet, m) <= 2);
  if (ok.length === 0 || ctx.random() < 0.35) return null;
  return ok[Math.floor(ctx.random() * ok.length)] ?? null;
}

// ---------------------------------------------------------------------------
// Medium: greedy, only small skips, avoids penalties when it can.
// ---------------------------------------------------------------------------

function medium(state: QwixxState, player: PlayerId, marks: Mark[]): Mark | null {
  const sheet = state.sheets[player] as Sheet;
  const ranked = [...marks].sort(
    (a, b) =>
      skipped(sheet, a) - skipped(sheet, b) || rowCount(sheet, b.color) - rowCount(sheet, a.color),
  );
  const lock = marks.find((m) => cellIndex(m.color, m.n) === LAST_INDEX);
  if (lock) return lock;
  const maxSkip = progress(state) > 0.5 ? 2 : 1;
  const best = ranked[0];
  if (best && skipped(sheet, best) <= maxSkip) return best;
  // Last chance to avoid a penalty this turn: take the least-bad mark.
  if (facesPenalty(state, player)) return best ?? null;
  return null;
}

// ---------------------------------------------------------------------------
// Hard: scores every option (with one step of lookahead for the roller).
// ---------------------------------------------------------------------------

function hard(state: QwixxState, player: PlayerId, marks: Mark[]): Mark | null {
  const isRoller = activePlayer(state) === player;

  // The roller in the white phase can see the colored dice already, so plan both
  // phases together: maybe save the turn's mark for a better colored one.
  if (state.phase === "white" && isRoller) {
    let best: { first: Mark | null; value: number } = { first: null, value: -Infinity };
    for (const first of [null, ...marks]) {
      const after = first ? withHypotheticalMark(state, player, first) : state;
      const v1 = first ? markValue(state, player, first) : 0;
      const seconds = colorMarks(after, player); // colored dice are already visible
      let v2 = first ? 0 : -penaltyCost(state, player); // passing both phases = penalty
      for (const second of seconds) v2 = Math.max(v2, markValue(after, player, second));
      if (v1 + v2 > best.value) best = { first, value: v1 + v2 };
    }
    return best.first;
  }

  // Everyone else (and the roller in the color phase): best single mark, if worth it.
  let best: Mark | null = null;
  let bestValue = facesPenalty(state, player) ? -penaltyCost(state, player) : 0;
  for (const m of marks) {
    const v = markValue(state, player, m);
    if (v > bestValue) {
      best = m;
      bestValue = v;
    }
  }
  return best;
}

/**
 * Roughly how much a mark is worth, in points. Positive means "take it".
 * Gains: the row's next triangle step, plus extra for long rows and locks.
 * Costs: every skipped cell, weighted by how often its number is rolled
 * (skipping a 2 or 12 costs little, skipping a 7 costs a lot) and by how much
 * game is left to use it.
 */
function markValue(state: QwixxState, player: PlayerId, m: Mark): number {
  const sheet = state.sheets[player] as Sheet;
  const p = progress(state);
  const count = rowCount(sheet, m.color);
  let value = 1 + 0.35 * (count + 1) + p * 1.5;

  const idx = cellIndex(m.color, m.n);
  const last = Math.max(-1, ...sheet.rows[m.color].map((x) => cellIndex(m.color, x)));
  const cellValue = 3 * (1 - p) + 0.4;
  for (let i = last + 1; i < idx; i++) {
    value -= cellValue * sumOdds(ROW_NUMBERS[m.color][i] as number);
  }

  if (idx === LAST_INDEX) {
    // The number plus the lock: two marks' worth of points.
    value += count + 2;
    // A second locked row ends the game — great if we're winning, bad if not.
    const endsGame = state.lockedRows.length + pendingLockCount(state, m.color) >= 1;
    if (endsGame) value += margin(state, player) >= 0 ? 15 : -15;
  }
  return value;
}

/** Penalty cost, adjusted for the fact that a 4th penalty ends the game. */
function penaltyCost(state: QwixxState, player: PlayerId): number {
  const sheet = state.sheets[player] as Sheet;
  if (sheet.penalties + 1 >= MAX_PENALTIES) {
    // Ending the game while ahead even after the −5 is a win, so that's fine.
    return margin(state, player) - PENALTY_POINTS > 0 ? 0 : 30;
  }
  return PENALTY_POINTS;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Chance of rolling `n` with two dice, scaled so 7 → 1 and 2/12 → 1/6. */
const sumOdds = (n: number): number => (6 - Math.abs(n - 7)) / 6;

/** 0 at the start of the game, heading to 1 as it nears its end. */
function progress(state: QwixxState): number {
  const sheets = Object.values(state.sheets);
  const marks = Math.max(...sheets.map((s) => COLORS.reduce((t, c) => t + rowCount(s, c), 0)));
  const penalties = Math.max(...sheets.map((s) => s.penalties));
  return Math.min(
    1,
    Math.max(state.lockedRows.length * 0.55, marks / 24, penalties / MAX_PENALTIES),
  );
}

/** My score minus the best opponent's. */
function margin(state: QwixxState, player: PlayerId): number {
  const mine = scoreSheet(state.sheets[player] as Sheet).total;
  const others = state.seats
    .filter((p) => p !== player)
    .map((p) => scoreSheet(state.sheets[p] as Sheet).total);
  return mine - Math.max(...others);
}

/** Other rows (not `color`) that will lock at the end of this white phase. */
function pendingLockCount(state: QwixxState, color: Color): number {
  return new Set(state.pendingLocks.map((l) => l.color).filter((c) => c !== color)).size;
}

/** Would passing right now cost this player a penalty? (Roller, color phase, nothing marked.) */
function facesPenalty(state: QwixxState, player: PlayerId): boolean {
  return state.phase === "color" && activePlayer(state) === player && !state.activeMarkedThisTurn;
}

/** The state as if `m` were crossed now and the white phase had ended (lock applied). */
function withHypotheticalMark(state: QwixxState, player: PlayerId, m: Mark): QwixxState {
  const sheet = state.sheets[player] as Sheet;
  const locks = cellIndex(m.color, m.n) === LAST_INDEX;
  return {
    ...state,
    phase: "color",
    lockedRows: locks ? [...state.lockedRows, m.color] : state.lockedRows,
    sheets: {
      ...state.sheets,
      [player]: {
        ...sheet,
        rows: { ...sheet.rows, [m.color]: [...sheet.rows[m.color], m.n] },
        locks: locks ? { ...sheet.locks, [m.color]: true } : sheet.locks,
      },
    },
  };
}
