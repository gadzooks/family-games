import type { GameCtx, GameDefinition, PlayerId } from "@fg/engine";
import { DICE_SETTLE_MS, freshRoll, rollDie } from "@fg/engine";
import { z } from "zod";
// Circular import (bot.ts uses helpers from here). Safe: sariBot is only called at play
// time, long after both modules have finished loading.
import { sariBot } from "./bot";

// Saripat (Chausar) — a race round a cross-shaped board. Rules in docs/PLAN.md §8.6.
// Nothing is hidden: every player's view is the whole state.

// ---------------------------------------------------------------------------
// Board geometry
// ---------------------------------------------------------------------------
//
// The board is drawn on a 19×19 grid: a 3×3 centre (rows/cols 8–10) and four arms of
// 3 columns × 8 squares. Arm 0 is the bottom arm; arms 1, 2, 3 follow anticlockwise
// (right, top, left), each the previous one turned a quarter.
//
// The track ("loop") is the 68 squares round the outside of the cross. Each arm owns 17
// of them: out along one side column (k = 0–7), across the tip (k = 8), back along the
// other side (k = 9–16). Loop index = 17 × arm + k. Each arm's middle column, inside the
// tip, is that arm's private home column (7 squares), ending in the centre.
//
// A token's position is counted in steps from where it enters, so the rules never need
// coordinates: -1 = off the board, 0–67 = on the loop, 68–74 = home column, 75 = home.

export const LOOP = 68;
export const ARM_LEN = 17;
export const HOME_COLUMN = 7;
/** Steps from entry to the centre. */
export const HOME = LOOP + HOME_COLUMN; // 75
export const OFF = -1;
/** Where a token enters: the first square past its own arm's tip. */
const ENTRY_K = 9;
/** Safe squares within each arm's 17: the 4th from the end of each side, and the tip. */
const SAFE_K = [4, 8, 12];

export interface Cell {
  r: number;
  c: number;
}

/** A quarter turn anticlockwise on screen: the bottom arm becomes the right arm. */
const turn = ({ r, c }: Cell): Cell => ({ r: 18 - c, c: r });
const turned = (cell: Cell, times: number): Cell => {
  let out = cell;
  for (let i = 0; i < times % 4; i++) out = turn(out);
  return out;
};

/** Grid cell of loop square `i` (0–67). */
export function loopCell(i: number): Cell {
  const arm = Math.floor(i / ARM_LEN);
  const k = i % ARM_LEN;
  const bottom =
    k < 8 ? { r: 11 + k, c: 8 } : k === 8 ? { r: 18, c: 9 } : { r: 18 - (k - 9), c: 10 };
  return turned(bottom, arm);
}

export const CENTRE: Cell = { r: 9, c: 9 };

/** Loop index a token of `arm` is on after `step` steps (0–67). */
export const loopIndex = (arm: number, step: number) => (ARM_LEN * arm + ENTRY_K + step) % LOOP;

/** Grid cell for a token of `arm` at `at` (null while off the board). */
export function cellAt(arm: number, at: number): Cell | null {
  if (at < 0) return null;
  if (at < LOOP) return loopCell(loopIndex(arm, at));
  if (at < HOME) return turned({ r: 17 - (at - LOOP), c: 9 }, arm);
  return CENTRE;
}

export const isSafe = (loopI: number) => SAFE_K.includes(loopI % ARM_LEN);
/** All 12 safe loop squares. */
export const SAFE_SQUARES = Array.from({ length: LOOP }, (_, i) => i).filter(isSafe);

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export const TOKENS = 4;

export const sariOptionsSchema = z.object({
  /** Any 6 enters a token (using that die), instead of only a double six. */
  quickStart: z.boolean().default(false),
  /** A token must capture before it may turn into its home column. */
  mustCapture: z.boolean().default(false),
  /** 4 players only: seats 1 & 3 against 2 & 4. */
  partners: z.boolean().default(false),
});
export type SariOptions = z.infer<typeof sariOptionsSchema>;
export const DEFAULT_OPTIONS: SariOptions = sariOptionsSchema.parse({});

export interface Token {
  /** -1 off the board, 0–74 steps from entry, 75 home. */
  at: number;
  /** Has captured someone since it last entered ("Must capture"). */
  captured: boolean;
}

export type Die = 0 | 1;

export type SariEvent =
  | { t: "roll"; by: PlayerId; dice: [number, number] }
  | { t: "enter"; by: PlayerId; owner: PlayerId; token: number }
  | {
      t: "move";
      by: PlayerId;
      owner: PlayerId;
      token: number;
      from: number;
      to: number;
      steps: number;
    }
  | { t: "capture"; by: PlayerId; victims: { owner: PlayerId; token: number }[] }
  | { t: "lost"; by: PlayerId; dice: number[] }
  | { t: "home"; owner: PlayerId; token: number };

export interface SariState {
  seats: PlayerId[];
  /** Board arm per seat. */
  arms: number[];
  options: SariOptions;
  tokens: Record<PlayerId, Token[]>;
  /** Seat index whose turn it is. */
  turn: number;
  phase: "roll" | "move" | "over";
  /** The current roll while moving; the last roll stays in `log`. */
  dice: [number, number] | null;
  used: [boolean, boolean];
  /** Bumped on every roll, so the UI can tell a fresh roll from a repeat of the same numbers. */
  rolls: number;
  /** Recent events, oldest first. */
  log: SariEvent[];
  winners: PlayerId[];
}

/** Nothing is hidden: everyone sees the whole state. */
export type SariView = SariState;

export type SariAction =
  | { type: "roll" }
  | { type: "move"; owner: PlayerId; token: number; die: Die };

const LOG_LEN = 16;

const ARMS_BY_COUNT: Record<number, number[]> = { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] };

// ---------------------------------------------------------------------------
// Rules helpers (pure; exported for the UI and bots)
// ---------------------------------------------------------------------------

export const currentPlayer = (s: SariState) => s.seats[s.turn] as PlayerId;
const seatOf = (s: SariState, p: PlayerId) => s.seats.indexOf(p);
export const armOf = (s: SariState, p: PlayerId) => s.arms[seatOf(s, p)] as number;

/** The other member of `p`'s team, with Partners on (seats 1 & 3, 2 & 4). */
export function partnerOf(s: SariState, p: PlayerId): PlayerId | null {
  if (!s.options.partners) return null;
  return s.seats[(seatOf(s, p) + 2) % 4] ?? null;
}

const allHome = (tokens: Token[]) => tokens.every((t) => t.at === HOME);

/** Whose tokens `p` moves: their own, or their partner's once their own are all home. */
export function moverOf(s: SariState, p: PlayerId): PlayerId {
  const partner = partnerOf(s, p);
  return partner && allHome(s.tokens[p] ?? []) ? partner : p;
}

/** Can `a` capture `b`'s tokens? Not your own, and not your partner's. */
const enemies = (s: SariState, a: PlayerId, b: PlayerId) => a !== b && partnerOf(s, a) !== b;

/** Where a token at `at` ends up after `steps`, or null if it can't move that far. */
export function destination(s: SariState, token: Token, steps: number): number | null {
  if (token.at === OFF || token.at === HOME) return null;
  const mayGoHome = !s.options.mustCapture || token.captured;
  if (token.at < LOOP && !mayGoHome) return (token.at + steps) % LOOP; // round again
  const to = token.at + steps;
  return to > HOME ? null : to;
}

/** Can the die (or, without Quick start, the double six) bring a token on now? */
function canEnter(s: SariState, die: Die): boolean {
  if (!s.dice || s.used[die]) return false;
  if (s.options.quickStart) return s.dice[die] === 6;
  return s.dice[0] === 6 && s.dice[1] === 6 && !s.used[0] && !s.used[1];
}

export interface SariMove {
  owner: PlayerId;
  token: number;
  die: Die;
  /** Destination in steps from entry (0 for an entering token). */
  to: number;
}

/** Every legal move for the player whose turn it is (empty unless dice are waiting). */
export function legalMoves(s: SariState): SariMove[] {
  if (s.phase !== "move" || !s.dice) return [];
  const owner = moverOf(s, currentPlayer(s));
  const moves: SariMove[] = [];
  const tokens = s.tokens[owner] ?? [];
  for (const die of [0, 1] as const) {
    if (s.used[die]) continue;
    tokens.forEach((t, i) => {
      if (t.at === OFF) {
        // Without Quick start the double six enters on "both dice": offered on die 0 only.
        if (canEnter(s, die) && (s.options.quickStart || die === 0)) {
          moves.push({ owner, token: i, die, to: 0 });
        }
        return;
      }
      const to = destination(s, t, (s.dice as [number, number])[die]);
      if (to !== null) moves.push({ owner, token: i, die, to });
    });
  }
  return moves;
}

/** Tokens of other teams sitting on loop square `loopI` (none on safe squares). */
function victimsAt(s: SariState, by: PlayerId, loopI: number) {
  if (isSafe(loopI)) return [];
  const out: { owner: PlayerId; token: number }[] = [];
  for (const owner of s.seats) {
    if (!enemies(s, by, owner)) continue;
    (s.tokens[owner] ?? []).forEach((t, i) => {
      if (t.at >= 0 && t.at < LOOP && loopIndex(armOf(s, owner), t.at) === loopI) {
        out.push({ owner, token: i });
      }
    });
  }
  return out;
}

/** Winners now: a player (or team) with every token home. */
function findWinners(s: SariState): PlayerId[] {
  for (const p of s.seats) {
    const partner = partnerOf(s, p);
    const team = partner ? [p, partner] : [p];
    if (team.every((q) => allHome(s.tokens[q] ?? []))) return team;
  }
  return [];
}

const withLog = (log: SariEvent[], ...events: SariEvent[]) => [...log, ...events].slice(-LOG_LEN);

/** Hand the dice to the next seat. */
const nextTurn = (s: SariState): SariState => ({
  ...s,
  turn: (s.turn + 1) % s.seats.length,
  phase: "roll",
  dice: null,
  used: [false, false],
});

/** After a roll or a move: end the turn if no die can be used any more. */
function settle(s: SariState): SariState {
  if (s.phase === "over" || legalMoves(s).length > 0) return s;
  const left = s.dice
    ? ([0, 1] as const).filter((d) => !s.used[d]).map((d) => s.dice?.[d] as number)
    : [];
  const log = left.length ? withLog(s.log, { t: "lost", by: currentPlayer(s), dice: left }) : s.log;
  return nextTurn({ ...s, log });
}

// ---------------------------------------------------------------------------
// Game definition
// ---------------------------------------------------------------------------

export const sariActionSchema: z.ZodType<SariAction> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("roll") }),
  z.object({
    type: z.literal("move"),
    owner: z.string().min(1).max(50),
    token: z
      .number()
      .int()
      .min(0)
      .max(TOKENS - 1),
    die: z.union([z.literal(0), z.literal(1)]),
  }),
]);

export const saripat: GameDefinition<SariState, SariAction, SariView, SariOptions> = {
  id: "saripat",
  name: "Saripat",
  minPlayers: 2,
  maxPlayers: 4,
  openInformation: true,
  optionsSchema: sariOptionsSchema,
  actionSchema: sariActionSchema,
  bot: sariBot,
  // Computers wait for a fresh roll to land on screen before moving a token.
  botPauseMs: (prev, next) => (freshRoll(prev.dice, next.dice) ? DICE_SETTLE_MS : 0),

  setup(players, _ctx, options = DEFAULT_OPTIONS) {
    const opts = { ...options, partners: options.partners && players.length === 4 };
    const tokens: Record<PlayerId, Token[]> = {};
    for (const p of players) {
      tokens[p] = Array.from({ length: TOKENS }, () => ({ at: OFF, captured: false }));
    }
    return {
      seats: [...players],
      arms: ARMS_BY_COUNT[players.length] ?? players.map((_, i) => i),
      options: opts,
      tokens,
      turn: 0,
      phase: "roll",
      dice: null,
      used: [false, false],
      rolls: 0,
      log: [],
      winners: [],
    };
  },

  activePlayers: (s) => (s.phase === "over" ? [] : [currentPlayer(s)]),

  validate(s, action, by) {
    if (!s.seats.includes(by)) return "You are not in this game";
    if (s.phase === "over") return "The game is over";
    if (currentPlayer(s) !== by) return "It's not your turn";
    if (action.type === "roll") return s.phase === "roll" ? null : "Move a token first";
    if (s.phase !== "move") return "Roll the dice first";
    if (action.owner !== moverOf(s, by)) return "You can't move those tokens";
    const ok = legalMoves(s).some(
      (m) => m.owner === action.owner && m.token === action.token && m.die === action.die,
    );
    if (ok) return null;
    const t = s.tokens[action.owner]?.[action.token];
    if (s.used[action.die]) return "That die is used";
    if (t?.at === OFF) {
      return s.options.quickStart ? "A token comes in on a 6" : "A token comes in on a double six";
    }
    if (t?.at === HOME) return "That token is home";
    return "That token can't move that far";
  },

  apply(s, action, by, ctx: GameCtx) {
    if (action.type === "roll") {
      const dice: [number, number] = [rollDie(ctx), rollDie(ctx)];
      const rolled: SariState = {
        ...s,
        phase: "move",
        dice,
        used: [false, false],
        rolls: s.rolls + 1,
        log: withLog(s.log, { t: "roll", by, dice }),
      };
      return settle(rolled);
    }

    const { owner, token: i, die } = action;
    const dice = s.dice as [number, number];
    const arm = armOf(s, owner);
    const before = s.tokens[owner]?.[i] as Token;
    const entering = before.at === OFF;
    const to = entering ? 0 : (destination(s, before, dice[die]) as number);
    // Without Quick start, entering uses the whole double six.
    const used: [boolean, boolean] =
      entering && !s.options.quickStart
        ? [true, true]
        : die === 0
          ? [true, s.used[1]]
          : [s.used[0], true];

    const events: SariEvent[] = entering
      ? [{ t: "enter", by, owner, token: i }]
      : [{ t: "move", by, owner, token: i, from: before.at, to, steps: dice[die] }];

    // Captures happen only on the loop (never in a home column), off safe squares.
    const victims = to < LOOP ? victimsAt(s, owner, loopIndex(arm, to)) : [];
    const tokens: Record<PlayerId, Token[]> = { ...s.tokens };
    for (const v of victims) {
      tokens[v.owner] = (tokens[v.owner] ?? []).map((t, k) =>
        k === v.token ? { at: OFF, captured: false } : t,
      );
    }
    tokens[owner] = (tokens[owner] ?? []).map((t, k) =>
      k === i ? { at: to, captured: before.captured || victims.length > 0 } : t,
    );
    if (victims.length) events.push({ t: "capture", by, victims });
    if (to === HOME) events.push({ t: "home", owner, token: i });

    const moved: SariState = { ...s, tokens, used, log: withLog(s.log, ...events) };
    const winners = findWinners(moved);
    if (winners.length) return { ...moved, phase: "over", winners, dice: null };
    return settle(moved);
  },

  viewFor: (s) => s,

  result(s) {
    const scores: Record<PlayerId, number> = {};
    for (const p of s.seats) scores[p] = (s.tokens[p] ?? []).filter((t) => t.at === HOME).length;
    return s.phase === "over"
      ? { over: true, winners: s.winners, scores }
      : { over: false, scores };
  },

  skipAction(s, player) {
    if (currentPlayer(s) !== player) return null;
    if (s.phase === "roll") return { type: "roll" };
    const m = legalMoves(s)[0];
    return m ? { type: "move", owner: m.owner, token: m.token, die: m.die } : null;
  },
};
