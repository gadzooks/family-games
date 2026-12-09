import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  BOARD,
  type C5Action,
  type C5State,
  type C5View,
  type Card,
  CELLS,
  type Chips,
  cellsFor,
  connectFive,
  currentPlayer,
  isCorner,
  isDead,
  isJack,
  isOneEyed,
  isTwoEyed,
  type Line,
  type Play,
  playsFor,
  SIZE,
  type Team,
} from "./connect-five";

// Computer players for Connect 5. They decide from viewFor(state, bot) only: the board, the
// lines and their own hand.
//   easy:   a random legal play.
//   medium: scores each space by the 5-windows through it — its own (to build) and the
//           opponents' (to block) — keeps two-eyed Jacks for a big moment, and uses a
//           one-eyed Jack only on a chip that is one away from an opponent's line.
//   hard:   the same scoring with steeper weights (a 4 is worth far more than two 3s), every
//           opponent's threat counted, removals weighed like any other move, Jacks held
//           unless they complete or stop a line. Both bots swap dead cards first.

/** Every 5-cell straight window on the board, across, down and both diagonals. */
export const WINDOWS: readonly number[][] = (() => {
  const out: number[][] = [];
  const dirs: [number, number][] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      for (const [dr, dc] of dirs) {
        const er = r + 4 * dr;
        const ec = c + 4 * dc;
        if (er < 0 || er >= SIZE || ec < 0 || ec >= SIZE) continue;
        out.push(Array.from({ length: 5 }, (_, k) => (r + k * dr) * SIZE + c + k * dc));
      }
    }
  }
  return out;
})();

/** The windows through each cell. */
const WINDOWS_AT: readonly number[][][] = Array.from({ length: CELLS }, (_, cell) =>
  WINDOWS.filter((w) => w.includes(cell)),
);

/**
 * How many of `team`'s chips (corners count) a window already holds, or -1 if it can never
 * become a new line for them: another team has a chip in it, or it shares more than one
 * cell with one of their finished lines.
 */
export function windowCount(
  chips: Chips,
  lines: readonly Line[],
  team: Team,
  window: readonly number[],
): number {
  let n = 0;
  for (const cell of window) {
    const owner = chips[cell];
    if (isCorner(cell) || owner === team) n++;
    else if (owner !== null) return -1;
  }
  const overlap = (l: Line) => l.cells.filter((c) => window.includes(c)).length;
  if (lines.some((l) => l.team === team && overlap(l) > 1)) return -1;
  return n;
}

interface Weights {
  /** Value of adding a chip to a window holding 0–4 of ours (4 → a line). */
  build: number[];
  /** Value of taking a space in a window holding 0–4 of an opponent's. */
  block: number[];
  /** What playing a Jack costs, so they're kept for when they matter. */
  twoEyed: number;
  oneEyed: number;
  /** Count the spaces the rest of the hand can cover (hard only). */
  planWithHand: boolean;
  /** How much of the next step up each held card is worth (hard only). */
  held: number;
  /** Bonus for making a four we hold the card to finish (hard only). */
  finisher: number;
}

const WEIGHTS: Record<"medium" | "hard", Weights> = {
  medium: {
    build: [1, 3, 9, 30, 500],
    block: [0, 1, 4, 20, 300],
    twoEyed: 25,
    oneEyed: 1e6,
    planWithHand: false,
    held: 0,
    finisher: 0,
  },
  // Hard plays Medium's board sense (steeper curves tested worse) plus its hand and the
  // cards it has seen.
  hard: {
    build: [1, 3, 9, 30, 500],
    block: [0, 1, 4, 20, 300],
    twoEyed: 25,
    oneEyed: 1e6,
    planWithHand: true,
    held: 0.4,
    finisher: 600,
  },
};

/** What the rest of the hand can cover next turn: these spaces, or any one with a wild. */
interface Reach {
  cells: Set<number>;
  wild: boolean;
}

/**
 * The open spaces the rest of the hand can cover (after `card` is played): hard plans with
 * the cards it holds, which nobody else can see.
 */
function reachable(view: C5View, card: Card): Reach {
  const rest = [...view.cards];
  rest.splice(rest.indexOf(card), 1);
  const cells = new Set<number>();
  for (const c of rest) {
    for (const cell of cellsFor(c)) if (view.chips[cell] === null) cells.add(cell);
  }
  return { cells, wild: rest.some(isTwoEyed) };
}

/** Copies of `card` that might be in an opponent's hand: not ours, not discarded. */
function copiesOut(view: C5View, card: Card): number {
  const seen = (cards: readonly Card[]) => cards.filter((c) => c === card).length;
  return 2 - seen(view.cards) - seen(view.discard);
}

/**
 * Rough chance that some opponent holds one of `k` unseen cards, with every card we can't
 * see (the draw pile and their hands) equally likely to be any of them.
 */
function oddsHeld(view: C5View, team: Team, k: number): number {
  if (k <= 0) return 0;
  const theirs = view.seats
    .filter((_, i) => i % view.teams !== team)
    .reduce((n, p) => n + (view.handCounts[p] ?? 0), 0);
  const unseen =
    view.deckCount + Object.values(view.handCounts).reduce((n, h) => n + h, 0) - view.cards.length;
  if (unseen <= 0) return 0;
  return 1 - (1 - Math.min(1, k / unseen)) ** theirs;
}

/** Chance an opponent can cover the open `cell` on their turn: its card or a wild. */
function oddsTheyCover(view: C5View, team: Team, cell: number): number {
  const card = BOARD[cell];
  const k = (card ? copiesOut(view, card) : 0) + copiesOut(view, "DJ") + copiesOut(view, "CJ");
  return oddsHeld(view, team, k);
}

/** Chance an opponent can lift a chip: an unseen one-eyed Jack. */
const oddsTheyRemove = (view: C5View, team: Team): number =>
  oddsHeld(view, team, copiesOut(view, "HJ") + copiesOut(view, "SJ"));

/** Value of putting `team`'s chip on an open `cell` (`reach`: what our hand covers next). */
function placeValue(
  view: C5View,
  team: Team,
  cell: number,
  w: Weights,
  reach: Reach | null,
): number {
  let v = 0;
  const ourLines = view.lines.filter((l) => l.team === team).length;
  // Spaces that would finish one of our lines next turn, with a card we already hold.
  const finishers = new Set<number>();
  for (const window of WINDOWS_AT[cell] ?? []) {
    const ours = windowCount(view.chips, view.lines, team, window);
    if (ours >= 0) {
      // A line that wins the game is worth everything.
      if (ours === 4 && ourLines + 1 >= view.target) v += 1e7;
      v += w.build[ours] ?? 0;
      if (reach && ours < 4) {
        const open = window.filter((c) => c !== cell && view.chips[c] === null && !isCorner(c));
        // Each other empty space we already hold a card for brings the line a step nearer.
        const held = open.filter((c) => reach.cells.has(c)).length;
        const step = (w.build[ours + 1] ?? 0) - (w.build[ours] ?? 0);
        v += held * step * w.held;
        const last = open[0];
        if (ours === 3 && last !== undefined && (reach.wild || reach.cells.has(last))) {
          finishers.add(last);
        }
      }
    }
    for (let t = 0; t < view.teams; t++) {
      if (t === team) continue;
      const theirs = windowCount(view.chips, view.lines, t, window);
      if (theirs < 0) continue;
      // Counting cards: a four whose last space they can't cover is less urgent to block.
      const urgency = reach && theirs === 4 ? 0.2 + 0.8 * oddsTheyCover(view, team, cell) : 1;
      v += (w.block[theirs] ?? 0) * urgency;
    }
  }
  if (reach && finishers.size > 0) {
    // A four we can finish goes through unless they cover its last space or lift a chip;
    // with two such spaces they can stop only one.
    const remove = oddsTheyRemove(view, team);
    const stop = [...finishers].map((c) => 1 - (1 - oddsTheyCover(view, team, c)) * (1 - remove));
    const blocked = finishers.size > 1 ? Math.min(...stop) * Math.max(...stop) : (stop[0] ?? 1);
    v += w.finisher * (1 - blocked);
  }
  return v;
}

/** Value of lifting an opponent's chip off `cell`: their windows through it come apart. */
function removeValue(view: C5View, team: Team, cell: number, w: Weights): number {
  const owner = view.chips[cell] as Team;
  let v = 0;
  for (const window of WINDOWS_AT[cell] ?? []) {
    const theirs = windowCount(view.chips, view.lines, owner, window);
    if (theirs >= 1) v += w.block[theirs] ?? 0;
  }
  // The space is open again — a little worth for us if it opens our own windows.
  const opened = [...view.chips];
  opened[cell] = null;
  for (const window of WINDOWS_AT[cell] ?? []) {
    const ours = windowCount(opened, view.lines, team, window);
    if (ours >= 0) v += (w.build[ours] ?? 0) / 4;
  }
  return v;
}

function playValue(view: C5View, team: Team, play: Play, w: Weights): number {
  if (isOneEyed(play.card)) {
    const v = removeValue(view, team, play.cell, w);
    // Medium only removes a chip that stands in a window one short of a line.
    const urgent = v >= (w.block[4] ?? 0);
    return urgent ? v : v - w.oneEyed;
  }
  const reach = w.planWithHand ? reachable(view, play.card) : null;
  const v = placeValue(view, team, play.cell, w, reach);
  // Spending a wild is fine when it makes or stops a line; otherwise it costs.
  if (isTwoEyed(play.card) && v < (w.block[4] ?? 0)) return v - w.twoEyed;
  return v;
}

const pickRandom = <T>(xs: readonly T[], ctx: GameCtx): T =>
  xs[Math.floor(ctx.random() * xs.length)] as T;

/** What the bot does when nothing can be played: swap a dead card, else pass. */
function stuck(view: C5View): C5Action {
  const dead = view.cards.find((c) => isDead(view.chips, c));
  return dead && !view.swapped ? { type: "swap", card: dead } : { type: "pass" };
}

export function c5Bot(
  state: C5State,
  player: PlayerId,
  level: BotLevel,
  ctx: GameCtx,
): C5Action | null {
  if (state.winner !== null || currentPlayer(state) !== player) return null;
  const view = connectFive.viewFor(state, player);
  const team = view.myTeam as Team;
  const plays = playsFor(view.chips, view.lines, team, view.cards);
  if (level === "easy") {
    return plays.length ? { type: "play", ...pickRandom(plays, ctx) } : stuck(view);
  }
  // A dead card is a wasted slot in the hand: swap it before anything else.
  const dead = view.cards.find((c) => isDead(view.chips, c));
  if (dead && !view.swapped) return { type: "swap", card: dead };
  if (!plays.length) return stuck(view);

  const w = WEIGHTS[level];
  let best: Play | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const play of plays) {
    // A whisker of noise breaks ties between equal spaces, so bots don't all play alike.
    const score = playValue(view, team, play, w) + ctx.random() * 0.5;
    if (score > bestScore) {
      best = play;
      bestScore = score;
    }
  }
  const pick = best as Play;
  // Never waste a turn on a removal that's worth less than nothing: place a chip instead.
  if (bestScore < 0 && isJack(pick.card)) {
    const plain = plays.filter((p) => !isJack(p.card));
    if (plain.length) return { type: "play", ...pickRandom(plain, ctx) };
  }
  return { type: "play", ...pick };
}
