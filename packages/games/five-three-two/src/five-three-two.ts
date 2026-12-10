import { type GameCtx, type GameDefinition, type PlayerId, shuffle } from "@fg/engine";
import { z } from "zod";
// Circular import (bot.ts uses helpers from here). Safe: fiveBot is only called at play
// time, long after both modules have finished loading.
import { fiveBot } from "./bot";

// 5-3-2 (Teen-Do-Paanch), a 3-player trick-taking game with targets — rules in
// docs/PLAN.md §8.4. Hidden information viewFor() must never leak: other players' hands,
// the second batch of cards while trumps are chosen, the face-down order a puller picks
// from, and which cards changed hands in a pull (only the two players involved see that).

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];
export const suitSchema = z.enum(SUITS);

/** Rank labels from low to high. Aces are high in this game. */
export const RANKS = ["7", "8", "9", "10", "J", "Q", "K", "A"] as const;

/** A card id such as "S9", "H10", "DA" — suit letter, then rank label (same as Badam Saat). */
export type Card = string;

export const cardSchema = z.string().regex(/^[SHDC]([7-9]|10|J|Q|K|A)$/, "Not a card");

export const suitOf = (card: Card): Suit => card[0] as Suit;
/** 7 … 14 (Ace). */
export const rankOf = (card: Card): number =>
  RANKS.indexOf(card.slice(1) as (typeof RANKS)[number]) + 7;

/** The 30-card pack: 8 to Ace in every suit, plus the 7 of hearts and the 7 of spades. */
export const DECK: readonly Card[] = [
  ...SUITS.flatMap((s) => RANKS.slice(1).map((r) => `${s}${r}`)),
  "H7",
  "S7",
];

export const TRICKS_PER_ROUND = 10;

/** Suits alternate black and red so neighbouring suits never look alike; low to high. */
const SORT_SUITS: Suit[] = ["S", "H", "C", "D"];
export function sortCards(cards: readonly Card[]): Card[] {
  const key = (c: Card) => SORT_SUITS.indexOf(suitOf(c)) * 20 + rankOf(c);
  return [...cards].sort((a, b) => key(a) - key(b));
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export type Phase = "trump" | "pull" | "play" | "roundOver" | "over";

export interface Play {
  by: PlayerId;
  card: Card;
}

/** One card to pull: `taker` won extra tricks last round, `victim` fell short. */
export interface PullStep {
  taker: PlayerId;
  victim: PlayerId;
}

/** Public history of the current round. Pull cards are hidden from third parties in views. */
export type LogEvent =
  | { t: "trump"; by: PlayerId; suit: Suit }
  | { t: "take"; taker: PlayerId; victim: PlayerId; card: Card | null }
  | { t: "give"; from: PlayerId; to: PlayerId; card: Card | null }
  | { t: "trick"; plays: Play[]; winner: PlayerId };

export interface RoundResult {
  round: number;
  targets: Record<PlayerId, number>;
  tricks: Record<PlayerId, number>;
  /** tricks − target */
  scores: Record<PlayerId, number>;
}

export interface FiveState {
  seats: PlayerId[];
  round: number;
  phase: Phase;
  /** Seat index of this round's dealer (target 2). The next seat has 5, the one after 3. */
  dealer: number;
  /** Seat index of the player to play (play phase). */
  turn: number;
  hands: Record<PlayerId, Card[]>;
  /** The first batch of 5 — all anyone sees while trumps are being chosen. */
  firstFive: Record<PlayerId, Card[]>;
  trump: Suit | null;
  /**
   * Pulls still to make this round. `faceDown` is SECRET: the first victim's hand in a random
   * order, which the taker picks from blind. `taken` is the card just taken (to give one back).
   */
  pull: { steps: PullStep[]; faceDown: Card[]; taken: Card | null } | null;
  /** The trick on the table, in play order. */
  trick: Play[];
  tricks: Record<PlayerId, number>;
  log: LogEvent[];
  ready: PlayerId[];
  roundScores: Record<PlayerId, number>[];
  totals: Record<PlayerId, number>;
  lastRound: RoundResult | null;
}

export const fiveActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("trump"), suit: suitSchema }),
  z.object({ type: z.literal("take"), index: z.number().int().min(0).max(20) }),
  z.object({ type: z.literal("give"), card: cardSchema }),
  z.object({ type: z.literal("play"), card: cardSchema }),
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("finish") }),
]);
export type FiveAction = z.infer<typeof fiveActionSchema>;

/** The pull in progress, as everyone may see it. */
export interface PullView {
  taker: PlayerId;
  victim: PlayerId;
  /** "take": the taker picks a face-down card; "give": they hand one back. */
  stage: "take" | "give";
  /** How many face-down cards there are to pick from. */
  cardsDown: number;
  /** The card just taken — only for the taker and the victim. */
  taken: Card | null;
  /** All pulls still to make, this one first. */
  steps: PullStep[];
}

/** What one player is allowed to see. */
export interface FiveView {
  /** The viewer, or null if they have no seat (then `hand` is empty). */
  me: PlayerId | null;
  seats: PlayerId[];
  round: number;
  phase: Phase;
  dealer: number;
  turn: number;
  targets: Record<PlayerId, number>;
  trump: Suit | null;
  hand: Card[];
  handCounts: Record<PlayerId, number>;
  pull: PullView | null;
  trick: Play[];
  tricks: Record<PlayerId, number>;
  log: LogEvent[];
  ready: PlayerId[];
  roundScores: Record<PlayerId, number>[];
  totals: Record<PlayerId, number>;
  lastRound: RoundResult | null;
}

// ---------------------------------------------------------------------------
// Pure helpers (also used by the UI and bots)
// ---------------------------------------------------------------------------

const seatAt = (seats: readonly PlayerId[], i: number): PlayerId =>
  seats[((i % seats.length) + seats.length) % seats.length] as PlayerId;

/** The players in role order for a round dealt by `dealer`: [5-player, 3-player, dealer]. */
export const roleOrder = (seats: readonly PlayerId[], dealer: number): PlayerId[] => [
  seatAt(seats, dealer + 1),
  seatAt(seats, dealer + 2),
  seatAt(seats, dealer),
];

/** How many tricks each player must win this round. */
export function targetsFor(seats: readonly PlayerId[], dealer: number): Record<PlayerId, number> {
  const [five, three, two] = roleOrder(seats, dealer) as [PlayerId, PlayerId, PlayerId];
  return { [five]: 5, [three]: 3, [two]: 2 };
}

/** The player who names trumps and leads first (target 5). */
export const trumpMaker = (s: { seats: PlayerId[]; dealer: number }): PlayerId =>
  seatAt(s.seats, s.dealer + 1);

export const currentPlayer = (s: { seats: PlayerId[]; turn: number }): PlayerId =>
  seatAt(s.seats, s.turn);

/** Cards from `hand` that may be played to `trick`: follow the led suit if you can. */
export function legalCards(hand: readonly Card[], trick: readonly Play[]): Card[] {
  const led = trick[0];
  if (!led) return [...hand];
  const follow = hand.filter((c) => suitOf(c) === suitOf(led.card));
  return follow.length ? follow : [...hand];
}

/**
 * Are trumps open for anyone to lead this round? They are once someone has cut (played a
 * trump on a trick led in another suit), or once the player who chose trumps (`maker`) has
 * played a trump in any finished trick. Until then only the maker may lead them (see
 * `playableCards`).
 */
export function trumpsBroken(
  log: readonly LogEvent[],
  trump: Suit | null,
  maker: PlayerId,
): boolean {
  if (!trump) return false;
  return log.some((e) => {
    if (e.t !== "trick") return false;
    const [first, ...rest] = e.plays;
    if (!first) return false;
    if (e.plays.some((p) => p.by === maker && suitOf(p.card) === trump)) return true;
    return suitOf(first.card) !== trump && rest.some((p) => suitOf(p.card) === trump);
  });
}

/**
 * The cards `player` may play now: follow the led suit if you can; and a trump may only
 * be led by the player who chose trumps, by anyone once trumps are open (someone has cut,
 * or the chooser has played a trump: `trumpsBroken`), or by a player holding nothing but
 * trumps.
 */
export function playableCards(
  s: {
    seats: PlayerId[];
    dealer: number;
    trump: Suit | null;
    log: readonly LogEvent[];
    trick: readonly Play[];
  },
  player: PlayerId,
  hand: readonly Card[],
): Card[] {
  const legal = legalCards(hand, s.trick);
  const maker = trumpMaker(s);
  if (s.trick.length || !s.trump || player === maker || trumpsBroken(s.log, s.trump, maker)) {
    return legal;
  }
  const offTrump = legal.filter((c) => suitOf(c) !== s.trump);
  return offTrump.length ? offTrump : legal;
}

/** Does `a` beat `b` (the best so far) given the led suit and trumps? */
export function beats(a: Card, b: Card, led: Suit, trump: Suit | null): boolean {
  const sa = suitOf(a);
  const sb = suitOf(b);
  if (sa === sb) return rankOf(a) > rankOf(b);
  if (sa === trump) return true;
  if (sb === trump) return false;
  return sa === led && sb !== led;
}

/** Who is winning `trick` so far (non-empty). */
export function trickWinner(trick: readonly Play[], trump: Suit | null): Play {
  const led = suitOf((trick[0] as Play).card);
  return trick.reduce((best, p) => (beats(p.card, best.card, led, trump) ? p : best));
}

/**
 * Who pulls from whom, given each player's tricks − target last round (they always sum to
 * 0). Pullers go 5-player, 3-player, dealer; each pulls from the dealer first, then the
 * 3-player, then the 5-player (pagat's order).
 */
export function pullSchedule(
  seats: readonly PlayerId[],
  dealer: number,
  diff: Record<PlayerId, number>,
): PullStep[] {
  const roles = roleOrder(seats, dealer);
  const owed = Object.fromEntries(roles.map((p) => [p, Math.max(0, -(diff[p] ?? 0))]));
  const victimsOrder = [...roles].reverse();
  const steps: PullStep[] = [];
  for (const taker of roles) {
    for (let n = 0; n < (diff[taker] ?? 0); n++) {
      const victim = victimsOrder.find((v) => (owed[v] ?? 0) > 0);
      if (!victim) break;
      owed[victim] = (owed[victim] ?? 0) - 1;
      steps.push({ taker, victim });
    }
  }
  return steps;
}

/**
 * Cards the taker may give back (`hand` already includes the card just taken): any card,
 * the taken one included, as long as it doesn't empty its suit — at least 1 must stay.
 * With 11 cards in 4 suits some suit always has 2+, so there's always a legal give-back.
 */
export function givable(hand: readonly Card[]): Card[] {
  const count = (s: Suit) => hand.filter((c) => suitOf(c) === s).length;
  return hand.filter((c) => count(suitOf(c)) >= 2);
}

/** How long bots hold off after a trick is won (see `botPauseMs`). */
export const TRICK_PAUSE_MS = 3200;

/** Highest total wins; ties share it. */
export function leaders(totals: Record<PlayerId, number>): PlayerId[] {
  const best = Math.max(...Object.values(totals));
  return Object.keys(totals).filter((p) => totals[p] === best);
}

/** Cards already played this round (from the public log and the trick on the table). */
export function playedCards(log: readonly LogEvent[], trick: readonly Play[]): Card[] {
  return [
    ...log.flatMap((e) => (e.t === "trick" ? e.plays.map((p) => p.card) : [])),
    ...trick.map((p) => p.card),
  ];
}

// ---------------------------------------------------------------------------
// Round flow
// ---------------------------------------------------------------------------

function newRound(prev: FiveState, round: number, dealer: number, ctx: GameCtx): FiveState {
  const deck = shuffle(DECK, ctx.random);
  const hands: Record<PlayerId, Card[]> = {};
  const firstFive: Record<PlayerId, Card[]> = {};
  // Deal in role order: 5 each first (the trump-maker decides on those), then the other 5.
  roleOrder(prev.seats, dealer).forEach((p, i) => {
    const first = deck.slice(i * 5, i * 5 + 5);
    const second = deck.slice(15 + i * 5, 15 + i * 5 + 5);
    firstFive[p] = sortCards(first);
    hands[p] = sortCards([...first, ...second]);
  });
  return {
    ...prev,
    round,
    phase: "trump",
    dealer,
    turn: (dealer + 1) % prev.seats.length,
    hands,
    firstFive,
    trump: null,
    pull: null,
    trick: [],
    tricks: Object.fromEntries(prev.seats.map((p) => [p, 0])),
    log: [],
    ready: [],
  };
}

/** Start the pull at the head of `steps` (the victim's cards are laid face down), or play. */
function nextPull(s: FiveState, steps: PullStep[], ctx: GameCtx): FiveState {
  const step = steps[0];
  if (!step) return { ...s, phase: "play", pull: null, turn: (s.dealer + 1) % s.seats.length };
  const faceDown = shuffle(s.hands[step.victim] ?? [], ctx.random);
  return { ...s, phase: "pull", pull: { steps, faceDown, taken: null } };
}

function endRound(s: FiveState): FiveState {
  const targets = targetsFor(s.seats, s.dealer);
  const scores: Record<PlayerId, number> = {};
  const totals: Record<PlayerId, number> = {};
  for (const p of s.seats) {
    scores[p] = (s.tricks[p] ?? 0) - (targets[p] ?? 0);
    totals[p] = (s.totals[p] ?? 0) + (scores[p] as number);
  }
  return {
    ...s,
    phase: "roundOver",
    ready: [],
    roundScores: [...s.roundScores, scores],
    totals,
    lastRound: { round: s.round, targets, tricks: s.tricks, scores },
  };
}

// ---------------------------------------------------------------------------
// Game definition
// ---------------------------------------------------------------------------

export const fiveThreeTwo: GameDefinition<FiveState, FiveAction, FiveView> = {
  id: "fivethreetwo",
  name: "5-3-2",
  minPlayers: 3,
  maxPlayers: 3,
  // Hidden hands: a watcher could read everyone's cards out over the phone.
  allowSpectators: false,
  actionSchema: fiveActionSchema,

  setup(players, ctx) {
    if (players.length !== 3) throw new Error("5-3-2 needs exactly 3 players");
    const blank: FiveState = {
      seats: [...players],
      round: 0,
      phase: "trump",
      dealer: 0,
      turn: 0,
      hands: {},
      firstFive: {},
      trump: null,
      pull: null,
      trick: [],
      tricks: {},
      log: [],
      ready: [],
      roundScores: [],
      totals: Object.fromEntries(players.map((p) => [p, 0])),
      lastRound: null,
    };
    // The first dealer is drawn at random; after that the deal moves one seat each round.
    return newRound(blank, 1, Math.floor(ctx.random() * players.length), ctx);
  },

  activePlayers(s) {
    switch (s.phase) {
      case "trump":
        return [trumpMaker(s)];
      case "pull":
        return s.pull?.steps[0] ? [s.pull.steps[0].taker] : [];
      case "play":
        return [currentPlayer(s)];
      case "roundOver":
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
        return trumpMaker(s) === by ? null : "The 5-trick player chooses trumps";
      case "take":
      case "give": {
        const step = s.pull?.steps[0];
        if (s.phase !== "pull" || !s.pull || !step) return "Not now";
        if (step.taker !== by) return "It's not your pull";
        if (action.type === "take") {
          if (s.pull.taken !== null) return "Give a card back first";
          return action.index < s.pull.faceDown.length ? null : "Pick one of the cards";
        }
        if (s.pull.taken === null) return "Take a card first";
        if (!hand.includes(action.card)) return "You don't have that card";
        return givable(hand).includes(action.card) ? null : "Keep at least 1 card of that suit";
      }
      case "play":
        if (s.phase !== "play") return "Not now";
        if (currentPlayer(s) !== by) return "It's not your turn";
        if (!hand.includes(action.card)) return "You don't have that card";
        if (!legalCards(hand, s.trick).includes(action.card)) return "Follow the suit led";
        return playableCards(s, by, hand).includes(action.card)
          ? null
          : "Trumps can't be led until someone cuts or the trump chooser plays one";
      case "ready":
        if (s.phase !== "roundOver") return "Not now";
        return s.ready.includes(by) ? "Already ready" : null;
      case "finish":
        return s.phase === "roundOver" ? null : "You can end the game between rounds";
    }
  },

  apply(s, action, by, ctx) {
    const hand = s.hands[by] ?? [];
    switch (action.type) {
      case "trump": {
        const after: FiveState = {
          ...s,
          trump: action.suit,
          log: [...s.log, { t: "trump", by, suit: action.suit }],
        };
        // Settle last round's extra and missing tricks before play starts.
        const steps = s.lastRound ? pullSchedule(s.seats, s.dealer, s.lastRound.scores) : [];
        return nextPull(after, steps, ctx);
      }
      case "take": {
        const pull = s.pull as NonNullable<FiveState["pull"]>;
        const { victim } = pull.steps[0] as PullStep;
        const card = pull.faceDown[action.index] as Card;
        return {
          ...s,
          hands: {
            ...s.hands,
            [victim]: (s.hands[victim] ?? []).filter((c) => c !== card),
            [by]: sortCards([...hand, card]),
          },
          pull: { ...pull, faceDown: [], taken: card },
          log: [...s.log, { t: "take", taker: by, victim, card }],
        };
      }
      case "give": {
        const pull = s.pull as NonNullable<FiveState["pull"]>;
        const { victim } = pull.steps[0] as PullStep;
        const after: FiveState = {
          ...s,
          hands: {
            ...s.hands,
            [by]: hand.filter((c) => c !== action.card),
            [victim]: sortCards([...(s.hands[victim] ?? []), action.card]),
          },
          log: [...s.log, { t: "give", from: by, to: victim, card: action.card }],
        };
        return nextPull(after, pull.steps.slice(1), ctx);
      }
      case "play": {
        const trick = [...s.trick, { by, card: action.card }];
        const hands = { ...s.hands, [by]: hand.filter((c) => c !== action.card) };
        if (trick.length < s.seats.length) {
          return { ...s, hands, trick, turn: (s.turn + 1) % s.seats.length };
        }
        const winner = trickWinner(trick, s.trump).by;
        const after: FiveState = {
          ...s,
          hands,
          trick: [],
          tricks: { ...s.tricks, [winner]: (s.tricks[winner] ?? 0) + 1 },
          log: [...s.log, { t: "trick", plays: trick, winner }],
          turn: s.seats.indexOf(winner),
        };
        return hands[by]?.length === 0 ? endRound(after) : after;
      }
      case "ready": {
        const ready = [...s.ready, by];
        if (ready.length < s.seats.length) return { ...s, ready };
        // The deal moves on one seat: last round's 5-player deals now.
        return newRound(s, s.round + 1, (s.dealer + 1) % s.seats.length, ctx);
      }
      case "finish":
        return { ...s, phase: "over", ready: [] };
    }
  },

  // A finished trick stays on the table for everyone; bots wait so people can see who won
  // it (with the bots' own think time that's ~4–5 s) before the next lead clears it.
  botPauseMs(prev, next) {
    const won = next.log.length > prev.log.length && next.log.at(-1)?.t === "trick";
    return won && next.phase === "play" ? TRICK_PAUSE_MS : 0;
  },

  restartRound(s, ctx) {
    // Totals and lastRound (which drives the pulls) only change when a round ends, so a
    // fresh deal of this round with the same dealer replays it from the trump call.
    return s.phase === "roundOver" || s.phase === "over"
      ? null
      : newRound(s, s.round, s.dealer, ctx);
  },

  viewFor(s, player) {
    const seated = s.seats.includes(player);
    const choosing = s.phase === "trump";
    const visible = (p: PlayerId) => (choosing ? s.firstFive[p] : s.hands[p]) ?? [];
    const step = s.pull?.steps[0];
    const inPull = (a: PlayerId, b: PlayerId) => player === a || player === b;
    return {
      me: seated ? player : null,
      seats: s.seats,
      round: s.round,
      phase: s.phase,
      dealer: s.dealer,
      turn: s.turn,
      targets: targetsFor(s.seats, s.dealer),
      trump: s.trump,
      hand: seated ? visible(player) : [],
      handCounts: Object.fromEntries(s.seats.map((p) => [p, visible(p).length])),
      pull:
        s.pull && step
          ? {
              taker: step.taker,
              victim: step.victim,
              stage: s.pull.taken === null ? "take" : "give",
              cardsDown: s.pull.faceDown.length,
              taken: inPull(step.taker, step.victim) ? s.pull.taken : null,
              steps: s.pull.steps,
            }
          : null,
      trick: s.trick,
      tricks: s.tricks,
      log: s.log.map((e) => {
        if (e.t === "take" && !inPull(e.taker, e.victim)) return { ...e, card: null };
        if (e.t === "give" && !inPull(e.from, e.to)) return { ...e, card: null };
        return e;
      }),
      ready: s.ready,
      roundScores: s.roundScores,
      totals: s.totals,
      lastRound: s.lastRound,
    };
  },

  result(s) {
    if (s.phase !== "over") return { over: false };
    return { over: true, winners: leaders(s.totals), scores: s.totals };
  },

  bot(state, player, level, ctx) {
    return fiveBot(state, player, level, ctx);
  },

  skipAction(s, player) {
    // Stand in for an absent player with the simplest sensible move.
    const hand = s.hands[player] ?? [];
    switch (s.phase) {
      case "trump": {
        if (trumpMaker(s) !== player) return null;
        const first = s.firstFive[player] ?? [];
        const longest = [...SUITS].sort(
          (a, b) =>
            first.filter((c) => suitOf(c) === b).length -
            first.filter((c) => suitOf(c) === a).length,
        )[0] as Suit;
        return { type: "trump", suit: longest };
      }
      case "pull": {
        if (!s.pull || s.pull.steps[0]?.taker !== player) return null;
        if (s.pull.taken === null) return { type: "take", index: 0 };
        const low = [...givable(hand)].sort((a, b) => rankOf(a) - rankOf(b))[0];
        return low ? { type: "give", card: low } : null;
      }
      case "play": {
        if (currentPlayer(s) !== player) return null;
        const low = [...playableCards(s, player, hand)].sort((a, b) => rankOf(a) - rankOf(b))[0];
        return low ? { type: "play", card: low } : null;
      }
      case "roundOver":
        return s.ready.includes(player) ? null : { type: "ready" };
      case "over":
        return null;
    }
  },
};
