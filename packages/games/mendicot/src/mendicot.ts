import { type GameCtx, type GameDefinition, type PlayerId, shuffle } from "@fg/engine";
import { z } from "zod";
// Circular import (bot.ts uses helpers from here). Safe: mendiBot is only called at play
// time, long after both modules have finished loading.
import { mendiBot } from "./bot";

// Mendicot / Dehla Pakad: 4 players in 2 teams, catch the tens — rules in docs/PLAN.md §8.5.
// Hidden information viewFor() must never leak: other players' hands, and the last 8 cards
// of each hand while trumps are chosen. Everything on the table (tricks, the centre pile)
// was played face up, so it is public.

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];
export const suitSchema = z.enum(SUITS);

/** Rank labels from low to high. Aces are high. */
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"] as const;

/** A card id such as "S9", "H10", "DA" — suit letter, then rank label (as in the other games). */
export type Card = string;
export const cardSchema = z.string().regex(/^[SHDC]([2-9]|10|J|Q|K|A)$/, "Not a card");

export const suitOf = (card: Card): Suit => card[0] as Suit;
/** 2 … 14 (Ace). */
export const rankOf = (card: Card): number =>
  RANKS.indexOf(card.slice(1) as (typeof RANKS)[number]) + 2;
export const isTen = (card: Card): boolean => card.slice(1) === "10";

export const DECK: readonly Card[] = SUITS.flatMap((s) => RANKS.map((r) => `${s}${r}`));
export const TENS: readonly Card[] = SUITS.map((s) => `${s}10`);

export const TRICKS_PER_HAND = 13;
/** Hands in a row one team must win for a Kot. */
export const RUN_FOR_KOT = 7;

const SORT_SUITS: Suit[] = ["S", "H", "C", "D"];
export function sortCards(cards: readonly Card[]): Card[] {
  const key = (c: Card) => SORT_SUITS.indexOf(suitOf(c)) * 20 + rankOf(c);
  return [...cards].sort((a, b) => key(a) - key(b));
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** Team 0 is seats 1 & 3, team 1 is seats 2 & 4 (partners sit opposite). */
export type Team = 0 | 1;
export type Phase = "trump" | "play" | "handOver" | "over";

export interface Play {
  by: PlayerId;
  card: Card;
}

export type LogEvent =
  | { t: "trump"; by: PlayerId; suit: Suit }
  /** A finished trick. `took` is how many cards its winner took from the pile (0 if none). */
  | { t: "trick"; plays: Play[]; winner: PlayerId; took: number };

export interface HandResult {
  hand: number;
  dealerTeam: Team;
  tens: [number, number];
  tricks: [number, number];
  winner: Team;
  /** "tens": all four tens; "run": the seventh hand in a row. */
  kot: "tens" | "run" | null;
}

export interface MendiState {
  seats: PlayerId[];
  hand: number;
  phase: Phase;
  /** Seat index of this hand's dealer. The next seat names trumps and leads. */
  dealer: number;
  turn: number;
  hands: Record<PlayerId, Card[]>;
  /** The first batch of 5 — all anyone sees while trumps are being chosen. */
  firstFive: Record<PlayerId, Card[]>;
  trump: Suit | null;
  trick: Play[];
  /** Finished tricks nobody has taken yet. */
  pile: Card[];
  pileTricks: number;
  /** Who won the last trick in the current pile: winning the next one too takes the pile. */
  streak: PlayerId | null;
  /** Cards each team has taken this hand. */
  taken: [Card[], Card[]];
  tricksTaken: [number, number];
  log: LogEvent[];
  ready: PlayerId[];
  results: HandResult[];
  kots: [number, number];
  /** The team on a winning run, and how many hands in a row. */
  run: { team: Team; count: number } | null;
}

export const mendiActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("trump"), suit: suitSchema }),
  z.object({ type: z.literal("play"), card: cardSchema }),
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("finish") }),
]);
export type MendiAction = z.infer<typeof mendiActionSchema>;

export interface MendiView {
  me: PlayerId | null;
  seats: PlayerId[];
  hand: number;
  phase: Phase;
  dealer: number;
  turn: number;
  trump: Suit | null;
  cards: Card[];
  handCounts: Record<PlayerId, number>;
  trick: Play[];
  pile: Card[];
  pileTricks: number;
  streak: PlayerId | null;
  /** Tens each team has taken this hand. */
  tens: [Card[], Card[]];
  tricksTaken: [number, number];
  log: LogEvent[];
  ready: PlayerId[];
  results: HandResult[];
  kots: [number, number];
  run: { team: Team; count: number } | null;
}

// ---------------------------------------------------------------------------
// Pure helpers (also used by the UI and bots)
// ---------------------------------------------------------------------------

const seatAt = (seats: readonly PlayerId[], i: number): PlayerId =>
  seats[((i % seats.length) + seats.length) % seats.length] as PlayerId;

export const teamOfSeat = (i: number): Team => (i % 2) as Team;
export const teamOf = (seats: readonly PlayerId[], p: PlayerId): Team =>
  teamOfSeat(seats.indexOf(p));
export const partnerOf = (seats: readonly PlayerId[], p: PlayerId): PlayerId =>
  seatAt(seats, seats.indexOf(p) + 2);
export const teamMembers = (seats: readonly PlayerId[], team: Team): PlayerId[] =>
  seats.filter((_, i) => teamOfSeat(i) === team);

/** The player who names trumps and leads first: the seat after the dealer. */
export const trumpMaker = (s: { seats: PlayerId[]; dealer: number }): PlayerId =>
  seatAt(s.seats, s.dealer + 1);
export const currentPlayer = (s: { seats: PlayerId[]; turn: number }): PlayerId =>
  seatAt(s.seats, s.turn);

export function legalCards(hand: readonly Card[], trick: readonly Play[]): Card[] {
  const led = trick[0];
  if (!led) return [...hand];
  const follow = hand.filter((c) => suitOf(c) === suitOf(led.card));
  return follow.length ? follow : [...hand];
}

export function beats(a: Card, b: Card, led: Suit, trump: Suit | null): boolean {
  const sa = suitOf(a);
  const sb = suitOf(b);
  if (sa === sb) return rankOf(a) > rankOf(b);
  if (sa === trump) return true;
  if (sb === trump) return false;
  return sa === led && sb !== led;
}

export function trickWinner(trick: readonly Play[], trump: Suit | null): Play {
  const led = suitOf((trick[0] as Play).card);
  return trick.reduce((best, p) => (beats(p.card, best.card, led, trump) ? p : best));
}

/** Tens a team needs to win the hand: the dealing team 3, the other team 2. */
export const tensNeeded = (team: Team, dealerTeam: Team): number => (team === dealerTeam ? 3 : 2);

/** Who won a hand, given each team's tens. */
export function handWinner(tens: [number, number], dealerTeam: Team): Team {
  const other = (1 - dealerTeam) as Team;
  return tens[other] >= tensNeeded(other, dealerTeam) ? other : dealerTeam;
}

/** The next dealer after a hand (seat index). */
export function nextDealer(dealer: number, result: HandResult): number {
  if (result.winner === result.dealerTeam) return (dealer + 1) % 4;
  // The other team won: the same dealer deals again — or, after a Kot on tens, their partner.
  return result.kot === "tens" ? (dealer + 2) % 4 : dealer;
}

/** Ranking: most Kots, then most hands won. Returns the leading team(s). */
export function leadingTeams(s: { kots: [number, number]; results: HandResult[] }): Team[] {
  const wins = (t: Team) => s.results.filter((r) => r.winner === t).length;
  const key = (t: Team) => s.kots[t] * 1000 + wins(t);
  if (key(0) === key(1)) return [0, 1];
  return [key(0) > key(1) ? 0 : 1];
}

// ---------------------------------------------------------------------------
// Hand flow
// ---------------------------------------------------------------------------

function newHand(prev: MendiState, hand: number, dealer: number, ctx: GameCtx): MendiState {
  const deck = shuffle(DECK, ctx.random);
  const hands: Record<PlayerId, Card[]> = {};
  const firstFive: Record<PlayerId, Card[]> = {};
  // 5 each first (trumps are named on those), then 8 each.
  for (let k = 0; k < 4; k++) {
    const p = seatAt(prev.seats, dealer + 1 + k);
    const first = deck.slice(k * 5, k * 5 + 5);
    const rest = deck.slice(20 + k * 8, 20 + k * 8 + 8);
    firstFive[p] = sortCards(first);
    hands[p] = sortCards([...first, ...rest]);
  }
  return {
    ...prev,
    hand,
    phase: "trump",
    dealer,
    turn: (dealer + 1) % 4,
    hands,
    firstFive,
    trump: null,
    trick: [],
    pile: [],
    pileTricks: 0,
    streak: null,
    taken: [[], []],
    tricksTaken: [0, 0],
    log: [],
    ready: [],
  };
}

function endHand(s: MendiState): MendiState {
  const dealerTeam = teamOfSeat(s.dealer);
  const tens = s.taken.map((cards) => cards.filter(isTen).length) as [number, number];
  const winner = handWinner(tens, dealerTeam);
  const kots: [number, number] = [s.kots[0], s.kots[1]];
  const run = { team: winner, count: s.run?.team === winner ? s.run.count + 1 : 1 };
  let kot: HandResult["kot"] = null;
  if (tens[winner] === 4) kot = "tens";
  else if (run.count >= RUN_FOR_KOT) kot = "run";
  if (kot) kots[winner] += 1;
  const result: HandResult = {
    hand: s.hand,
    dealerTeam,
    tens,
    tricks: s.tricksTaken,
    winner,
    kot,
  };
  return {
    ...s,
    phase: "handOver",
    ready: [],
    results: [...s.results, result],
    kots,
    // Either kind of Kot starts the run count again.
    run: kot ? null : run,
  };
}

/** Put a finished trick in the pile; its winner takes the pile on a second win in a row. */
function finishTrick(s: MendiState, trick: Play[]): MendiState {
  const winner = trickWinner(trick, s.trump).by;
  const team = teamOf(s.seats, winner);
  const pile = [...s.pile, ...trick.map((p) => p.card)];
  // The last trick of the hand (everyone is out of cards) takes whatever is left.
  const last = s.seats.every((p) => (s.hands[p]?.length ?? 0) === 0);
  const takes = last || s.streak === winner;
  const taken: [Card[], Card[]] = [s.taken[0], s.taken[1]];
  const tricksTaken: [number, number] = [s.tricksTaken[0], s.tricksTaken[1]];
  if (takes) {
    taken[team] = [...taken[team], ...pile];
    tricksTaken[team] += s.pileTricks + 1;
  }
  return {
    ...s,
    trick: [],
    pile: takes ? [] : pile,
    pileTricks: takes ? 0 : s.pileTricks + 1,
    // After a take the next trick starts a fresh pile, which needs two more wins in a row.
    streak: takes ? null : winner,
    taken,
    tricksTaken,
    log: [...s.log, { t: "trick", plays: trick, winner, took: takes ? pile.length : 0 }],
    turn: s.seats.indexOf(winner),
  };
}

// ---------------------------------------------------------------------------
// Game definition
// ---------------------------------------------------------------------------

export const mendicot: GameDefinition<MendiState, MendiAction, MendiView> = {
  id: "mendicot",
  name: "Mendicot",
  minPlayers: 4,
  maxPlayers: 4,
  allowSpectators: false,
  actionSchema: mendiActionSchema,

  setup(players, ctx) {
    if (players.length !== 4) throw new Error("Mendicot needs exactly 4 players");
    const blank: MendiState = {
      seats: [...players],
      hand: 0,
      phase: "trump",
      dealer: 0,
      turn: 0,
      hands: {},
      firstFive: {},
      trump: null,
      trick: [],
      pile: [],
      pileTricks: 0,
      streak: null,
      taken: [[], []],
      tricksTaken: [0, 0],
      log: [],
      ready: [],
      results: [],
      kots: [0, 0],
      run: null,
    };
    return newHand(blank, 1, Math.floor(ctx.random() * 4), ctx);
  },

  activePlayers(s) {
    switch (s.phase) {
      case "trump":
        return [trumpMaker(s)];
      case "play":
        return [currentPlayer(s)];
      case "handOver":
        return s.seats.filter((p) => !s.ready.includes(p));
      case "over":
        return [];
    }
  },

  validate(s, action, by) {
    const hand = s.hands[by];
    if (!hand) return "You are not in this game";
    switch (action.type) {
      case "trump":
        if (s.phase !== "trump") return "Trumps are already chosen";
        return trumpMaker(s) === by ? null : "The player after the dealer chooses trumps";
      case "play":
        if (s.phase !== "play") return "Not now";
        if (currentPlayer(s) !== by) return "It's not your turn";
        if (!hand.includes(action.card)) return "You don't have that card";
        return legalCards(hand, s.trick).includes(action.card) ? null : "Follow the suit led";
      case "ready":
        if (s.phase !== "handOver") return "Not now";
        return s.ready.includes(by) ? "Already ready" : null;
      case "finish":
        return s.phase === "handOver" ? null : "You can end the game between hands";
    }
  },

  apply(s, action, by, ctx) {
    switch (action.type) {
      case "trump":
        return {
          ...s,
          phase: "play",
          trump: action.suit,
          log: [...s.log, { t: "trump", by, suit: action.suit }],
          turn: s.seats.indexOf(by),
        };
      case "play": {
        const hands = { ...s.hands, [by]: (s.hands[by] ?? []).filter((c) => c !== action.card) };
        const trick = [...s.trick, { by, card: action.card }];
        if (trick.length < 4) return { ...s, hands, trick, turn: (s.turn + 1) % 4 };
        const after = finishTrick({ ...s, hands }, trick);
        return hands[by]?.length === 0 ? endHand(after) : after;
      }
      case "ready": {
        const ready = [...s.ready, by];
        if (ready.length < 4) return { ...s, ready };
        const last = s.results.at(-1);
        return newHand(s, s.hand + 1, last ? nextDealer(s.dealer, last) : s.dealer, ctx);
      }
      case "finish":
        return { ...s, phase: "over", ready: [] };
    }
  },

  restartRound(s, ctx) {
    // Results, kots and runs only change when a hand ends: same hand, same dealer, new cards.
    return s.phase === "trump" || s.phase === "play" ? newHand(s, s.hand, s.dealer, ctx) : null;
  },

  viewFor(s, player) {
    const seated = s.seats.includes(player);
    const choosing = s.phase === "trump";
    const visible = (p: PlayerId) => (choosing ? s.firstFive[p] : s.hands[p]) ?? [];
    return {
      me: seated ? player : null,
      seats: s.seats,
      hand: s.hand,
      phase: s.phase,
      dealer: s.dealer,
      turn: s.turn,
      trump: s.trump,
      cards: seated ? visible(player) : [],
      handCounts: Object.fromEntries(s.seats.map((p) => [p, visible(p).length])),
      trick: s.trick,
      pile: s.pile,
      pileTricks: s.pileTricks,
      streak: s.streak,
      tens: [s.taken[0].filter(isTen), s.taken[1].filter(isTen)],
      tricksTaken: s.tricksTaken,
      log: s.log,
      ready: s.ready,
      results: s.results,
      kots: s.kots,
      run: s.run,
    };
  },

  result(s) {
    if (s.phase !== "over") return { over: false };
    const teams = leadingTeams(s);
    const winners = teams.length === 2 ? [] : teamMembers(s.seats, teams[0] as Team);
    const scores = Object.fromEntries(s.seats.map((p) => [p, s.kots[teamOf(s.seats, p)]]));
    return { over: true, winners, scores };
  },

  bot(state, player, level, ctx) {
    return mendiBot(state, player, level, ctx);
  },

  skipAction(s, player) {
    switch (s.phase) {
      case "trump": {
        if (trumpMaker(s) !== player) return null;
        const first = s.firstFive[player] ?? [];
        const count = (x: Suit) => first.filter((c) => suitOf(c) === x).length;
        return { type: "trump", suit: [...SUITS].sort((a, b) => count(b) - count(a))[0] as Suit };
      }
      case "play": {
        if (currentPlayer(s) !== player) return null;
        const legal = legalCards(s.hands[player] ?? [], s.trick);
        // Lowest card, but never throw a ten away if anything else will do.
        const order = [...legal].sort(
          (a, b) => Number(isTen(a)) - Number(isTen(b)) || rankOf(a) - rankOf(b),
        );
        return order[0] ? { type: "play", card: order[0] } : null;
      }
      case "handOver":
        return s.ready.includes(player) ? null : { type: "ready" };
      case "over":
        return null;
    }
  },
};
