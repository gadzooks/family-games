import {
  DICE_SETTLE_MS,
  freshRoll,
  type GameCtx,
  type GameDefinition,
  type PlayerId,
  rollDie,
} from "@fg/engine";
import { z } from "zod";
// Circular import (bot.ts uses helpers from here). Safe: qwixxBot is only called
// at play time, long after both modules have finished loading.
import { qwixxBot } from "./bot";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export const COLORS = ["red", "yellow", "green", "blue"] as const;
export type Color = (typeof COLORS)[number];

/** Left-to-right numbers of each row: red/yellow ascend, green/blue descend. */
const ASC = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const DESC = [...ASC].reverse();
export const ROW_NUMBERS: Record<Color, readonly number[]> = {
  red: ASC,
  yellow: ASC,
  green: DESC,
  blue: DESC,
};
/** Index of the last (lockable) cell in every row. */
export const LAST_INDEX = 10;
/** Marks needed in a row *before* its last number may be crossed off. */
export const MARKS_TO_LOCK = 5;
export const MAX_PENALTIES = 4;
export const PENALTY_POINTS = 5;

export interface Sheet {
  /** Numbers crossed off per row, in the order marked (always left to right). */
  rows: Record<Color, number[]>;
  /** Rows this player locked (each lock counts as one extra mark). */
  locks: Record<Color, boolean>;
  penalties: number;
}

export interface Dice {
  w1: number;
  w2: number;
  /** Colored dice; a locked color's die is out of the game and absent here. */
  red?: number;
  yellow?: number;
  green?: number;
  blue?: number;
}

export type Phase = "roll" | "white" | "color" | "over";

export interface QwixxState {
  seats: PlayerId[];
  activeIndex: number;
  phase: Phase;
  /** Last roll; null before the first roll of the game. */
  dice: Dice | null;
  lockedRows: Color[];
  sheets: Record<PlayerId, Sheet>;
  /** Who has marked or passed in the current white phase. */
  whiteSubmitted: PlayerId[];
  /** Did the active player cross anything off this turn? (penalty rule) */
  activeMarkedThisTurn: boolean;
  /** Locks earned in the white phase, applied together when the phase ends. */
  pendingLocks: { player: PlayerId; color: Color }[];
}

const colorSchema = z.enum(COLORS);
export const qwixxActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("roll") }),
  z.object({ type: z.literal("markWhite"), color: colorSchema }),
  z.object({ type: z.literal("passWhite") }),
  z.object({
    type: z.literal("markColor"),
    color: colorSchema,
    white: z.union([z.literal(0), z.literal(1)]),
  }),
  z.object({ type: z.literal("passColor") }),
]);
export type QwixxAction = z.infer<typeof qwixxActionSchema>;

// ---------------------------------------------------------------------------
// Pure helpers (also used by the UI for highlighting and scores)
// ---------------------------------------------------------------------------

export const activePlayer = (s: QwixxState): PlayerId => s.seats[s.activeIndex] as PlayerId;

/** Position (0..10) of a number within a color's row, or -1 if not on the row. */
export const cellIndex = (color: Color, n: number): number => ROW_NUMBERS[color].indexOf(n);

/** Index of the rightmost mark in a row, or -1 if the row is empty. */
function lastMarkedIndex(sheet: Sheet, color: Color): number {
  return Math.max(-1, ...sheet.rows[color].map((n) => cellIndex(color, n)));
}

/** Why `n` can't be crossed off in this row, or null if it can. Ignores turn/phase. */
export function markProblem(
  state: QwixxState,
  player: PlayerId,
  color: Color,
  n: number,
): string | null {
  const sheet = state.sheets[player];
  if (!sheet) return "You are not in this game";
  if (state.lockedRows.includes(color)) return `The ${color} row is locked`;
  const idx = cellIndex(color, n);
  if (idx < 0) return `${n} is not on the ${color} row`;
  if (idx <= lastMarkedIndex(sheet, color)) {
    return "Marks must go left to right — that number is behind your last mark";
  }
  if (idx === LAST_INDEX && sheet.rows[color].length < MARKS_TO_LOCK) {
    return `You need ${MARKS_TO_LOCK} marks in ${color} before taking the last number`;
  }
  return null;
}

/** Sum of the two white dice. */
export const whiteSum = (d: Dice): number => d.w1 + d.w2;

/** Number available for a color-phase mark using white die `white` and the color's die. */
export function colorSum(d: Dice, color: Color, white: 0 | 1): number | null {
  const c = d[color];
  if (c === undefined) return null;
  return (white === 0 ? d.w1 : d.w2) + c;
}

/** Marks in a row for scoring: crossed numbers plus one for a lock. */
export const rowCount = (sheet: Sheet, color: Color): number =>
  sheet.rows[color].length + (sheet.locks[color] ? 1 : 0);

/** 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78 */
export const triangle = (n: number): number => (n * (n + 1)) / 2;

export interface ScoreBreakdown {
  rows: Record<Color, number>;
  penalties: number;
  total: number;
}

export function scoreSheet(sheet: Sheet): ScoreBreakdown {
  const rows = Object.fromEntries(COLORS.map((c) => [c, triangle(rowCount(sheet, c))])) as Record<
    Color,
    number
  >;
  const penalties = -PENALTY_POINTS * sheet.penalties;
  const total = COLORS.reduce((sum, c) => sum + rows[c], 0) + penalties;
  return { rows, penalties, total };
}

// ---------------------------------------------------------------------------
// State transitions
// ---------------------------------------------------------------------------

const emptySheet = (): Sheet => ({
  rows: { red: [], yellow: [], green: [], blue: [] },
  locks: { red: false, yellow: false, green: false, blue: false },
  penalties: 0,
});

/** Copy-on-write update of one player's sheet. */
function withMark(state: QwixxState, player: PlayerId, color: Color, n: number): QwixxState {
  const sheet = state.sheets[player] as Sheet;
  return {
    ...state,
    sheets: {
      ...state.sheets,
      [player]: { ...sheet, rows: { ...sheet.rows, [color]: [...sheet.rows[color], n] } },
    },
  };
}

function lockRows(state: QwixxState, locks: { player: PlayerId; color: Color }[]): QwixxState {
  const sheets = { ...state.sheets };
  const lockedRows = [...state.lockedRows];
  for (const { player, color } of locks) {
    const sheet = sheets[player] as Sheet;
    sheets[player] = { ...sheet, locks: { ...sheet.locks, [color]: true } };
    if (!lockedRows.includes(color)) lockedRows.push(color);
  }
  return { ...state, sheets, lockedRows };
}

/** Once everyone has acted on the white sum: apply the white-phase locks, go to color phase. */
function maybeEndWhite(state: QwixxState): QwixxState {
  if (state.whiteSubmitted.length < state.seats.length) return state;
  return { ...lockRows(state, state.pendingLocks), pendingLocks: [], phase: "color" };
}

/** After the color phase: penalty, end-of-game check, then pass the dice. */
function endTurn(state: QwixxState): QwixxState {
  let s = state;
  if (!s.activeMarkedThisTurn) {
    const id = activePlayer(s);
    const sheet = s.sheets[id] as Sheet;
    s = { ...s, sheets: { ...s.sheets, [id]: { ...sheet, penalties: sheet.penalties + 1 } } };
  }
  const tooManyPenalties = Object.values(s.sheets).some((sh) => sh.penalties >= MAX_PENALTIES);
  if (tooManyPenalties || s.lockedRows.length >= 2) return { ...s, phase: "over" };
  return { ...s, phase: "roll", activeIndex: (s.activeIndex + 1) % s.seats.length };
}

function rollDice(state: QwixxState, ctx: GameCtx): Dice {
  const dice: Dice = { w1: rollDie(ctx), w2: rollDie(ctx) };
  for (const c of COLORS) if (!state.lockedRows.includes(c)) dice[c] = rollDie(ctx);
  return dice;
}

// ---------------------------------------------------------------------------
// Game definition
// ---------------------------------------------------------------------------

export const qwixx: GameDefinition<QwixxState, QwixxAction> = {
  id: "qwixx",
  name: "Qwixx",
  openInformation: true,
  minPlayers: 2,
  maxPlayers: 5,
  actionSchema: qwixxActionSchema,

  // Seat order decides who rolls first (seats[0]). No randomness until the first roll.
  setup(players) {
    if (players.length < 2 || players.length > 5) throw new Error("Qwixx needs 2–5 players");
    return {
      seats: [...players],
      activeIndex: 0,
      phase: "roll",
      dice: null,
      lockedRows: [],
      sheets: Object.fromEntries(players.map((p) => [p, emptySheet()])),
      whiteSubmitted: [],
      activeMarkedThisTurn: false,
      pendingLocks: [],
    };
  },

  activePlayers(state) {
    switch (state.phase) {
      case "roll":
      case "color":
        return [activePlayer(state)];
      case "white":
        return state.seats.filter((p) => !state.whiteSubmitted.includes(p));
      case "over":
        return [];
    }
  },

  validate(state, action, by) {
    if (!state.seats.includes(by)) return "You are not in this game";
    if (state.phase === "over") return "The game is over";
    const isActive = activePlayer(state) === by;

    switch (action.type) {
      case "roll":
        if (state.phase !== "roll") return "The dice have already been rolled";
        return isActive ? null : "It's not your turn to roll";

      case "markWhite":
      case "passWhite":
        if (state.phase !== "white" || !state.dice) return "It's not the white-dice phase";
        if (state.whiteSubmitted.includes(by))
          return "You've already used the white dice this roll";
        if (action.type === "passWhite") return null;
        return markProblem(state, by, action.color, whiteSum(state.dice));

      case "markColor":
      case "passColor": {
        if (state.phase !== "color" || !state.dice) {
          return state.phase === "white"
            ? "Wait until everyone has used the white dice"
            : "It's not the color phase";
        }
        if (!isActive) return "Only the player who rolled can use the colored dice";
        if (action.type === "passColor") return null;
        const n = colorSum(state.dice, action.color, action.white);
        if (n === null) return `The ${action.color} die is out of the game`;
        return markProblem(state, by, action.color, n);
      }
    }
  },

  apply(state, action, by, ctx) {
    switch (action.type) {
      case "roll":
        return {
          ...state,
          dice: rollDice(state, ctx),
          phase: "white",
          whiteSubmitted: [],
          activeMarkedThisTurn: false,
          pendingLocks: [],
        };

      case "markWhite": {
        const n = whiteSum(state.dice as Dice);
        let s = withMark(state, by, action.color, n);
        if (cellIndex(action.color, n) === LAST_INDEX) {
          s = { ...s, pendingLocks: [...s.pendingLocks, { player: by, color: action.color }] };
        }
        if (by === activePlayer(state)) s = { ...s, activeMarkedThisTurn: true };
        return maybeEndWhite({ ...s, whiteSubmitted: [...s.whiteSubmitted, by] });
      }

      case "passWhite":
        return maybeEndWhite({ ...state, whiteSubmitted: [...state.whiteSubmitted, by] });

      case "markColor": {
        const n = colorSum(state.dice as Dice, action.color, action.white) as number;
        let s = { ...withMark(state, by, action.color, n), activeMarkedThisTurn: true };
        // Only the active player acts now, so a color-phase lock applies immediately.
        if (cellIndex(action.color, n) === LAST_INDEX)
          s = lockRows(s, [{ player: by, color: action.color }]);
        return endTurn(s);
      }

      case "passColor":
        return endTurn(state);
    }
  },

  // An absent player: roll for them if it's their roll, otherwise pass.
  skipAction(state, player) {
    const candidates: QwixxAction[] = [
      { type: "roll" },
      { type: "passWhite" },
      { type: "passColor" },
    ];
    return candidates.find((a) => qwixx.validate(state, a, player) === null) ?? null;
  },

  // Computer players (see bot.ts).
  bot(state, player, level, ctx) {
    return qwixxBot(state, player, level, ctx);
  },

  // Computers wait for a fresh roll to land on screen before crossing anything off.
  botPauseMs(prev, next) {
    return freshRoll(prev.dice, next.dice) ? DICE_SETTLE_MS : 0;
  },

  // Qwixx has no hidden information; every sheet is public.
  viewFor(state) {
    return state;
  },

  result(state) {
    if (state.phase !== "over") return { over: false };
    const scores = Object.fromEntries(
      state.seats.map((p) => [p, scoreSheet(state.sheets[p] as Sheet).total]),
    );
    const best = Math.max(...Object.values(scores));
    return { over: true, scores, winners: state.seats.filter((p) => scores[p] === best) };
  },
};
