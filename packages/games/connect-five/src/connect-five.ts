import { type GameCtx, type GameDefinition, type PlayerId, shuffle } from "@fg/engine";
import { z } from "zod";
// Circular import (bot.ts uses helpers from here). Safe: c5Bot is only called at play
// time, long after both modules have finished loading.
import { c5Bot } from "./bot";

// Connect 5: play a card, cover one of its two spaces on a 10×10 board, make lines of five.
// Rules in docs/PLAN.md §8.7. Hidden information viewFor() must never leak: other players'
// hands and the order of the draw pile. The board, the lines and the discards are public.

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const SUITS = ["S", "H", "C", "D"] as const;
export type Suit = (typeof SUITS)[number];
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;

/** A card id such as "S9", "H10", "DJ" — suit letter, then rank label (as in the other games). */
export type Card = string;
export const cardSchema = z.string().regex(/^[SHDC]([2-9]|10|J|Q|K|A)$/, "Not a card");

export const suitOf = (card: Card): Suit => card[0] as Suit;
export const isJack = (card: Card): boolean => card.slice(1) === "J";
/** Two-eyed Jacks are wild: cover any open space. */
export const isTwoEyed = (card: Card): boolean => card === "DJ" || card === "CJ";
/** One-eyed Jacks remove an opponent's chip. */
export const isOneEyed = (card: Card): boolean => card === "HJ" || card === "SJ";

/** Two full decks: 104 cards. */
export const DECK: readonly Card[] = [0, 1].flatMap(() =>
  SUITS.flatMap((s) => RANKS.map((r) => `${s}${r}`)),
);

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

export const SIZE = 10;
export const CELLS = SIZE * SIZE;
/** Free spaces: they count as everyone's chip. */
export const CORNERS: readonly number[] = [0, SIZE - 1, CELLS - SIZE, CELLS - 1];
export const isCorner = (cell: number): boolean => CORNERS.includes(cell);
/**
 * The family's printed board, row by row from the top ("*" is a free corner). Every
 * non-Jack card appears exactly twice; a unit test checks that.
 */
const LAYOUT = [
  "*  D6 D7 D8 D9 D10 DQ DK DA *",
  "D5 H3 H2 S2 S3 S4 S5 S6 S7 CA",
  "D4 H4 DK DA CA CK CQ C10 S8 CK",
  "D3 H5 DQ HQ H10 H9 H8 C9 S9 CQ",
  "D2 H6 D10 HK H3 H2 H7 C8 S10 C10",
  "SA H7 D9 HA H4 H5 H6 C7 SQ C9",
  "SK H8 D8 C2 C3 C4 C5 C6 SK C8",
  "SQ H9 D7 D6 D5 D4 D3 D2 SA C7",
  "S10 H10 HQ HK HA C2 C3 C4 C5 C6",
  "*  S9 S8 S7 S6 S5 S4 S3 S2 *",
];

/** What each space shows; null marks a corner. */
export const BOARD: readonly (Card | null)[] = LAYOUT.flatMap((row) =>
  row.split(/\s+/).map((c) => (c === "*" ? null : c)),
);

/** The other space showing the same card (a corner is its own twin). */
export function twinOf(cell: number): number {
  const card = BOARD[cell];
  if (!card) return cell;
  return BOARD.findIndex((c, i) => c === card && i !== cell);
}

/** The two spaces a card covers (none for a Jack). */
export function cellsFor(card: Card): number[] {
  const out: number[] = [];
  BOARD.forEach((c, i) => {
    if (c === card) out.push(i);
  });
  return out;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** Team index: seat % teams. With 2 or 3 players every player is their own team. */
export type Team = number;
/** A chip on each space: the team that owns it, or null when open (corners stay null). */
export type Chips = (Team | null)[];

export interface Line {
  team: Team;
  /** Five cells in order along the line. */
  cells: number[];
}

export type C5Event =
  | { t: "play"; by: PlayerId; card: Card; cell: number }
  | { t: "remove"; by: PlayerId; card: Card; cell: number; team: Team }
  | { t: "swap"; by: PlayerId; card: Card }
  | { t: "pass"; by: PlayerId }
  | { t: "line"; team: Team; cells: number[] }
  | { t: "reshuffle" };

/** How many recent events the log keeps (for the UI's "what just happened"). */
export const LOG_MAX = 12;

export interface C5State {
  seats: PlayerId[];
  teams: 2 | 3;
  /** Lines a team needs to win: 2 with two teams, 1 with three. */
  target: 1 | 2;
  handSize: number;
  hands: Record<PlayerId, Card[]>;
  deck: Card[];
  discard: Card[];
  chips: Chips;
  lines: Line[];
  /** Seat index of the player to move. */
  turn: number;
  /** The player to move has already swapped a dead card this turn. */
  swapped: boolean;
  /** The top of each player's own discard pile, face up. */
  lastPlayed: Record<PlayerId, Card | null>;
  log: C5Event[];
  winner: Team | null;
}

export const c5ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("swap"), card: cardSchema }),
  z.object({
    type: z.literal("play"),
    card: cardSchema,
    cell: z
      .number()
      .int()
      .min(0)
      .max(CELLS - 1),
  }),
  z.object({ type: z.literal("pass") }),
]);
export type C5Action = z.infer<typeof c5ActionSchema>;

export interface C5View {
  me: PlayerId | null;
  myTeam: Team | null;
  seats: PlayerId[];
  teams: 2 | 3;
  target: 1 | 2;
  turn: number;
  swapped: boolean;
  /** Your own hand; empty for anyone not seated. */
  cards: Card[];
  handCounts: Record<PlayerId, number>;
  deckCount: number;
  /** Every card played or swapped since the last reshuffle: all were seen face up. */
  discard: Card[];
  chips: Chips;
  lines: Line[];
  lastPlayed: Record<PlayerId, Card | null>;
  log: C5Event[];
  winner: Team | null;
}

// ---------------------------------------------------------------------------
// Pure helpers (also used by the UI and bots)
// ---------------------------------------------------------------------------

export const PLAYER_COUNTS = [2, 3, 4, 6] as const;
const HAND_SIZES: Record<number, number> = { 2: 7, 3: 6, 4: 6, 6: 5 };

export const teamCount = (players: number): 2 | 3 => (players % 3 === 0 ? 3 : 2);
export const teamOfSeat = (seat: number, teams: number): Team => seat % teams;
export const teamOf = (s: { seats: PlayerId[]; teams: number }, p: PlayerId): Team =>
  teamOfSeat(s.seats.indexOf(p), s.teams);
export const teamMembers = (s: { seats: PlayerId[]; teams: number }, team: Team): PlayerId[] =>
  s.seats.filter((_, i) => teamOfSeat(i, s.teams) === team);
export const currentPlayer = (s: { seats: PlayerId[]; turn: number }): PlayerId =>
  s.seats[s.turn] as PlayerId;

/** Cells in a finished line: their chips can't be removed. */
export function lockedCells(lines: readonly Line[]): Set<number> {
  return new Set(lines.flatMap((l) => l.cells));
}

/** A card is dead when both its spaces are covered. Jacks are never dead. */
export function isDead(chips: Chips, card: Card): boolean {
  return !isJack(card) && cellsFor(card).every((c) => chips[c] !== null);
}

/** Why `team` can't play `card` on `cell`, or null if it can. */
export function playProblem(
  chips: Chips,
  lines: readonly Line[],
  team: Team,
  card: Card,
  cell: number,
): string | null {
  if (isOneEyed(card)) {
    const owner = chips[cell];
    if (owner === null || owner === undefined) return "There's no chip there to remove";
    if (owner === team) return "You can't remove your own team's chip";
    if (lockedCells(lines).has(cell)) return "That chip is part of a finished line";
    return null;
  }
  if (isCorner(cell)) return "The corners are free for everyone";
  if (chips[cell] !== null) return "That space is taken";
  if (isTwoEyed(card)) return null;
  return BOARD[cell] === card ? null : "That space doesn't match your card";
}

export interface Play {
  card: Card;
  cell: number;
}

/** Every legal play of a hand for `team` (one per distinct card and cell). */
export function playsFor(
  chips: Chips,
  lines: readonly Line[],
  team: Team,
  hand: readonly Card[],
): Play[] {
  const out: Play[] = [];
  for (const card of new Set(hand)) {
    const cells = isJack(card) ? [...Array(CELLS).keys()] : cellsFor(card);
    for (const cell of cells) {
      if (playProblem(chips, lines, team, card, cell) === null) out.push({ card, cell });
    }
  }
  return out;
}

/** Every legal play for `player` right now. */
export const legalPlays = (s: C5State, player: PlayerId): Play[] =>
  playsFor(s.chips, s.lines, teamOf(s, player), s.hands[player] ?? []);

const DIRECTIONS: readonly [number, number][] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];
const onBoard = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;

/**
 * The new lines `team` makes by having just placed a chip on `cell` (already in `chips`).
 * Along each direction, take the run of the team's chips and corners through the cell and
 * accept 5-cell windows containing it, from one end. A window counts only if it shares at
 * most one cell with each of the team's lines so far, so a run of 9 makes two lines.
 */
export function findNewLines(
  chips: Chips,
  lines: readonly Line[],
  team: Team,
  cell: number,
): number[][] {
  const owns = (r: number, c: number) =>
    onBoard(r, c) && (isCorner(r * SIZE + c) || chips[r * SIZE + c] === team);
  const found: number[][] = [];
  const ours = lines.filter((l) => l.team === team).map((l) => l.cells);
  for (const [dr, dc] of DIRECTIONS) {
    let r = Math.floor(cell / SIZE);
    let c = cell % SIZE;
    while (owns(r - dr, c - dc)) {
      r -= dr;
      c -= dc;
    }
    const run: number[] = [];
    while (owns(r, c)) {
      run.push(r * SIZE + c);
      r += dr;
      c += dc;
    }
    for (let start = 0; start + 5 <= run.length; start++) {
      const window = run.slice(start, start + 5);
      if (!window.includes(cell)) continue;
      const shared = (l: number[]) => l.filter((x) => window.includes(x)).length;
      if ([...ours, ...found].every((l) => shared(l) <= 1)) found.push(window);
    }
  }
  return found;
}

export const linesOf = (lines: readonly Line[], team: Team): number =>
  lines.filter((l) => l.team === team).length;

// ---------------------------------------------------------------------------
// Turn flow
// ---------------------------------------------------------------------------

const withLog = (log: C5Event[], ...events: C5Event[]): C5Event[] =>
  [...log, ...events].slice(-LOG_MAX);

function removeOne(hand: readonly Card[], card: Card): Card[] {
  const i = hand.indexOf(card);
  return [...hand.slice(0, i), ...hand.slice(i + 1)];
}

/**
 * Draw one card into `player`'s hand. When the draw pile is empty the discards are shuffled
 * into a new one; if there's nothing left at all, the hand simply stays a card short.
 */
function draw(s: C5State, player: PlayerId, ctx: GameCtx): C5State {
  let { deck, discard, log } = s;
  if (deck.length === 0 && discard.length > 0) {
    deck = shuffle(discard, ctx.random);
    discard = [];
    log = withLog(log, { t: "reshuffle" });
  }
  const [card, ...rest] = deck;
  if (card === undefined) return { ...s, deck, discard, log };
  const hands = { ...s.hands, [player]: [...(s.hands[player] ?? []), card] };
  return { ...s, hands, deck: rest, discard, log };
}

/** Discard `card` from `player`'s hand onto their face-up pile. */
function discardCard(s: C5State, player: PlayerId, card: Card): C5State {
  return {
    ...s,
    hands: { ...s.hands, [player]: removeOne(s.hands[player] ?? [], card) },
    discard: [...s.discard, card],
    lastPlayed: { ...s.lastPlayed, [player]: card },
  };
}

const nextTurn = (s: C5State): C5State => ({
  ...s,
  turn: (s.turn + 1) % s.seats.length,
  swapped: false,
});

/** The action taken for a player who has gone offline: a plain card first, Jacks last. */
function fallbackAction(s: C5State, player: PlayerId): C5Action {
  const plays = legalPlays(s, player);
  const plain = plays.find((p) => !isJack(p.card)) ?? plays[0];
  if (plain) return { type: "play", ...plain };
  const dead = (s.hands[player] ?? []).find((c) => isDead(s.chips, c));
  if (dead && !s.swapped) return { type: "swap", card: dead };
  return { type: "pass" };
}

// ---------------------------------------------------------------------------
// Game definition
// ---------------------------------------------------------------------------

export const connectFive: GameDefinition<C5State, C5Action, C5View> = {
  id: "connectfive",
  name: "Connect 5",
  minPlayers: 2,
  maxPlayers: 6,
  playerCounts: PLAYER_COUNTS,
  allowSpectators: false,
  actionSchema: c5ActionSchema,

  setup(players, ctx) {
    const handSize = HAND_SIZES[players.length];
    if (!handSize) throw new Error("Connect 5 needs 2, 3, 4 or 6 players");
    const teams = teamCount(players.length);
    const deck = shuffle(DECK, ctx.random);
    const hands: Record<PlayerId, Card[]> = {};
    players.forEach((p, i) => {
      // Dealt one at a time round the table, as at a real table.
      hands[p] = Array.from({ length: handSize }, (_, k) => deck[k * players.length + i] as Card);
    });
    return {
      seats: [...players],
      teams,
      target: teams === 2 ? 2 : 1,
      handSize,
      hands,
      deck: deck.slice(handSize * players.length),
      discard: [],
      chips: Array(CELLS).fill(null),
      lines: [],
      turn: 0,
      swapped: false,
      lastPlayed: Object.fromEntries(players.map((p) => [p, null])),
      log: [],
      winner: null,
    };
  },

  activePlayers(s) {
    return s.winner === null ? [currentPlayer(s)] : [];
  },

  validate(s, action, by) {
    const hand = s.hands[by];
    if (!hand) return "You are not in this game";
    if (s.winner !== null) return "The game is over";
    if (currentPlayer(s) !== by) return "It's not your turn";
    switch (action.type) {
      case "swap":
        if (s.swapped) return "You can swap only one dead card a turn";
        if (!hand.includes(action.card)) return "You don't have that card";
        return isDead(s.chips, action.card) ? null : "That card can still be played";
      case "play":
        if (!hand.includes(action.card)) return "You don't have that card";
        return playProblem(s.chips, s.lines, teamOf(s, by), action.card, action.cell);
      case "pass":
        if (legalPlays(s, by).length > 0) return "You have a card you can play";
        if (!s.swapped && hand.some((c) => isDead(s.chips, c))) return "Swap your dead card first";
        return null;
    }
  },

  apply(s, action, by, ctx) {
    switch (action.type) {
      case "swap": {
        const after = discardCard(s, by, action.card);
        const logged = { ...after, log: withLog(after.log, { t: "swap", by, card: action.card }) };
        return { ...draw(logged, by, ctx), swapped: true };
      }
      case "play": {
        const { card, cell } = action;
        let next = discardCard(s, by, card);
        if (isOneEyed(card)) {
          const team = s.chips[cell] as Team;
          const chips = [...next.chips];
          chips[cell] = null;
          next = { ...next, chips, log: withLog(next.log, { t: "remove", by, card, cell, team }) };
        } else {
          const team = teamOf(s, by);
          const chips = [...next.chips];
          chips[cell] = team;
          const made = findNewLines(chips, next.lines, team, cell);
          const lines = [...next.lines, ...made.map((cells) => ({ team, cells }))];
          const log = withLog(
            next.log,
            { t: "play", by, card, cell },
            ...made.map((cells): C5Event => ({ t: "line", team, cells })),
          );
          const winner = linesOf(lines, team) >= s.target ? team : null;
          next = { ...next, chips, lines, log, winner };
        }
        return nextTurn(draw(next, by, ctx));
      }
      case "pass":
        return nextTurn({ ...s, log: withLog(s.log, { t: "pass", by }) });
    }
  },

  viewFor(s, player) {
    const seated = s.seats.includes(player);
    return {
      me: seated ? player : null,
      myTeam: seated ? teamOf(s, player) : null,
      seats: s.seats,
      teams: s.teams,
      target: s.target,
      turn: s.turn,
      swapped: s.swapped,
      cards: seated ? (s.hands[player] ?? []) : [],
      handCounts: Object.fromEntries(s.seats.map((p) => [p, s.hands[p]?.length ?? 0])),
      deckCount: s.deck.length,
      discard: s.discard,
      chips: s.chips,
      lines: s.lines,
      lastPlayed: s.lastPlayed,
      log: s.log,
      winner: s.winner,
    };
  },

  result(s) {
    if (s.winner === null) return { over: false };
    const scores = Object.fromEntries(s.seats.map((p) => [p, linesOf(s.lines, teamOf(s, p))]));
    return { over: true, winners: teamMembers(s, s.winner), scores };
  },

  bot(state, player, level, ctx) {
    return c5Bot(state, player, level, ctx);
  },

  skipAction(s, player) {
    if (s.winner !== null || currentPlayer(s) !== player) return null;
    return fallbackAction(s, player);
  },
};
