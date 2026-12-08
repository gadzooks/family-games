import { type GameCtx, type GameDefinition, type PlayerId, shuffle } from "@fg/engine";
import { z } from "zod";
// Circular import (bot.ts uses helpers from here). Safe: badamBot is only called at play
// time, long after both modules have finished loading.
import { badamBot } from "./bot";

// Badam Saat (Sevens), family "call-out" variant — rules in docs/PLAN.md §8.3.
// Hidden information lives in two places that viewFor() must never leak:
// other players' hands (and the removed card) and the server-side hold-back record.

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

/** Index = rank (1 = Ace … 13 = King). */
export const RANK_LABELS = [
  "",
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
] as const;

/** A card id such as "S9", "H10", "DA", "CK" — suit letter, then rank label. */
export type Card = string;

export const cardSchema = z.string().regex(/^[SHDC](A|[2-9]|10|J|Q|K)$/, "Not a card");

export const makeCard = (suit: Suit, rank: number): Card => `${suit}${RANK_LABELS[rank]}`;
export const suitOf = (card: Card): Suit => card[0] as Suit;
export const rankOf = (card: Card): number =>
  RANK_LABELS.indexOf(card.slice(1) as (typeof RANK_LABELS)[number]);

/** All 52 cards, suit by suit, Ace to King. */
export const DECK: readonly Card[] = SUITS.flatMap((s) =>
  Array.from({ length: 13 }, (_, i) => makeCard(s, i + 1)),
);

/** The card that opens every round. */
export const OPENER: Card = "H7";
/** With 3 players one of these is taken out face-down so everyone gets 17 cards. */
export const END_CARDS: readonly Card[] = SUITS.flatMap((s) => [makeCard(s, 1), makeCard(s, 13)]);

/** Each card left in hand costs how far it is from 7: a 7 is free, 6/8 cost 1 … A/K cost 6. */
export const cardPoints = (card: Card): number => Math.abs(rankOf(card) - 7);
export const handPoints = (hand: readonly Card[]): number =>
  hand.reduce((sum, c) => sum + cardPoints(c), 0);

/** Sort by suit (S, H, D, C), then rank. */
export function sortCards(cards: readonly Card[]): Card[] {
  const key = (c: Card) => SUITS.indexOf(suitOf(c)) * 20 + rankOf(c);
  return [...cards].sort((a, b) => key(a) - key(b));
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** Ranks laid down in one suit: always a contiguous run that contains the 7. */
export interface Lane {
  low: number;
  high: number;
}
export type Lanes = Record<Suit, Lane | null>;

export type Phase = "play" | "give" | "roundOver" | "over";

/** Public history of the current round. A gift's card is hidden from third parties in views. */
export type LogEvent =
  | { t: "play"; by: PlayerId; card: Card }
  | { t: "pass"; by: PlayerId }
  | { t: "call"; by: PlayerId; target: PlayerId; card: Card; correct: boolean }
  | { t: "give"; from: PlayerId; to: PlayerId; card: Card | null };

export interface RoundReveal {
  round: number;
  /** Who emptied their hand. */
  winner: PlayerId;
  /** Everyone's cards at the end of the round (the winner's is empty). */
  hands: Record<PlayerId, Card[]>;
  /** The card taken out in a 3-player game, now face-up. */
  removed: Card | null;
  scores: Record<PlayerId, number>;
}

export interface BadamState {
  seats: PlayerId[];
  round: number;
  phase: Phase;
  /** Index into seats of the player whose turn it is (play phase). */
  turn: number;
  hands: Record<PlayerId, Card[]>;
  /** 3 players: the hidden K or A taken out of this round's deck. */
  removed: Card | null;
  lanes: Lanes;
  playedBy: Record<Card, PlayerId>;
  /** SECRET. Cards each player could have played when they passed this round. */
  holdbacks: Record<PlayerId, Card[]>;
  /** Who is giving whom a card after a correct call. */
  give: { target: PlayerId; waiting: PlayerId[] } | null;
  log: LogEvent[];
  /** Players who tapped "Ready" after a round. */
  ready: PlayerId[];
  roundScores: Record<PlayerId, number>[];
  totals: Record<PlayerId, number>;
  /** The last finished round, face-up. */
  lastRound: RoundReveal | null;
}

export const badamActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("play"), card: cardSchema }),
  z.object({ type: z.literal("pass") }),
  z.object({ type: z.literal("call"), target: z.string().min(1).max(64), card: cardSchema }),
  z.object({ type: z.literal("give"), card: cardSchema }),
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("finish") }),
]);
export type BadamAction = z.infer<typeof badamActionSchema>;

/** What one player is allowed to see. */
export interface BadamView {
  /** The viewer, or null if they have no seat (then `hand` is empty). */
  me: PlayerId | null;
  seats: PlayerId[];
  round: number;
  phase: Phase;
  turn: number;
  hand: Card[];
  handCounts: Record<PlayerId, number>;
  /** True in a 3-player round: one end card is face-down out of play. */
  hasRemoved: boolean;
  lanes: Lanes;
  playedBy: Record<Card, PlayerId>;
  /** The viewer's own hold-backs (they know them anyway) — lets the UI warn them. */
  myHoldbacks: Card[];
  give: { target: PlayerId; waiting: PlayerId[] } | null;
  log: LogEvent[];
  ready: PlayerId[];
  roundScores: Record<PlayerId, number>[];
  totals: Record<PlayerId, number>;
  lastRound: RoundReveal | null;
}

// ---------------------------------------------------------------------------
// Pure helpers (also used by the UI and bots)
// ---------------------------------------------------------------------------

export const emptyLanes = (): Lanes => ({ S: null, H: null, D: null, C: null });

/**
 * Can this card go on the table now? A 7 opens its suit — but nothing else may be played
 * until 7♥ has opened the round. Otherwise extend an open suit by one at either end.
 */
export function isPlayable(lanes: Lanes, card: Card): boolean {
  if (!lanes.H) return card === OPENER;
  const lane = lanes[suitOf(card)];
  const rank = rankOf(card);
  if (!lane) return rank === 7;
  return rank === lane.low - 1 || rank === lane.high + 1;
}

/** The table after `card` goes down (it must be playable). */
export function withCard(lanes: Lanes, card: Card): Lanes {
  const suit = suitOf(card);
  const rank = rankOf(card);
  const lane = lanes[suit];
  return {
    ...lanes,
    [suit]: lane
      ? { low: Math.min(lane.low, rank), high: Math.max(lane.high, rank) }
      : { low: rank, high: rank },
  };
}

export const legalCards = (lanes: Lanes, hand: readonly Card[]): Card[] =>
  hand.filter((c) => isPlayable(lanes, c));

export const currentPlayer = (s: { seats: PlayerId[]; turn: number }): PlayerId =>
  s.seats[s.turn] as PlayerId;

/** Has this (target, card) pair already been called this round? */
export const alreadyCalled = (log: readonly LogEvent[], target: PlayerId, card: Card): boolean =>
  log.some((e) => e.t === "call" && e.target === target && e.card === card);

/** Lowest total wins; ties share it. */
export function leaders(totals: Record<PlayerId, number>): PlayerId[] {
  const best = Math.min(...Object.values(totals));
  return Object.keys(totals).filter((p) => totals[p] === best);
}

/** Deal a fresh round. The holder of 7♥ starts. */
function deal(seats: PlayerId[], ctx: GameCtx): Pick<BadamState, "hands" | "removed" | "turn"> {
  let deck: Card[] = [...DECK];
  let removed: Card | null = null;
  if (seats.length === 3) {
    removed = END_CARDS[Math.floor(ctx.random() * END_CARDS.length)] as Card;
    deck = deck.filter((c) => c !== removed);
  }
  const shuffled = shuffle(deck, ctx.random);
  const hands: Record<PlayerId, Card[]> = {};
  seats.forEach((p, i) => {
    hands[p] = sortCards(shuffled.filter((_, k) => k % seats.length === i));
  });
  const turn = seats.findIndex((p) => hands[p]?.includes(OPENER));
  return { hands, removed, turn };
}

function newRound(prev: BadamState, round: number, ctx: GameCtx): BadamState {
  return {
    ...prev,
    ...deal(prev.seats, ctx),
    round,
    phase: "play",
    lanes: emptyLanes(),
    playedBy: {},
    holdbacks: Object.fromEntries(prev.seats.map((p) => [p, []])),
    give: null,
    log: [],
    ready: [],
  };
}

/**
 * Score the round that `winner` just won, then show the summary. There's no fixed number
 * of rounds: from the summary, players deal another round or finish the game.
 */
function endRound(s: BadamState, winner: PlayerId): BadamState {
  const scores: Record<PlayerId, number> = {};
  const totals: Record<PlayerId, number> = {};
  for (const p of s.seats) {
    scores[p] = handPoints(s.hands[p] ?? []);
    totals[p] = (s.totals[p] ?? 0) + (scores[p] as number);
  }
  return {
    ...s,
    phase: "roundOver",
    give: null,
    ready: [],
    roundScores: [...s.roundScores, scores],
    totals,
    lastRound: { round: s.round, winner, hands: s.hands, removed: s.removed, scores },
  };
}

const nextTurn = (s: BadamState): number => (s.turn + 1) % s.seats.length;

// ---------------------------------------------------------------------------
// Game definition
// ---------------------------------------------------------------------------

export const badamSaat: GameDefinition<BadamState, BadamAction, BadamView> = {
  id: "badamsaat",
  name: "Badam Saat",
  minPlayers: 3,
  maxPlayers: 4,
  // Hidden hands: a watcher could read everyone's cards out over the phone.
  allowSpectators: false,
  actionSchema: badamActionSchema,

  setup(players, ctx) {
    if (players.length < 3 || players.length > 4) throw new Error("Badam Saat needs 3–4 players");
    const blank: BadamState = {
      seats: [...players],
      round: 0,
      phase: "play",
      turn: 0,
      hands: {},
      removed: null,
      lanes: emptyLanes(),
      playedBy: {},
      holdbacks: {},
      give: null,
      log: [],
      ready: [],
      roundScores: [],
      totals: Object.fromEntries(players.map((p) => [p, 0])),
      lastRound: null,
    };
    return newRound(blank, 1, ctx);
  },

  activePlayers(s) {
    switch (s.phase) {
      case "play":
        return [currentPlayer(s)];
      case "give":
        return s.give?.waiting ?? [];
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
      case "play":
      case "pass": {
        if (s.phase !== "play") return "Not now";
        if (currentPlayer(s) !== by) return "It's not your turn";
        if (action.type === "pass") {
          return s.lanes.H ? null : "Open the round with 7♥";
        }
        if (!hand.includes(action.card)) return "You don't have that card";
        return isPlayable(s.lanes, action.card) ? null : "That card can't go down yet";
      }
      case "call": {
        if (s.phase !== "play") return "You can only call during play";
        if (action.target === by) return "You can't call yourself";
        if (!s.seats.includes(action.target)) return "That player isn't in this game";
        // Only a card the target has put on the table can be called. Otherwise a free call
        // would let anyone probe which cards somebody is still sitting on.
        if (s.playedBy[action.card] !== action.target) {
          return "You can only call a card they've played";
        }
        if (alreadyCalled(s.log, action.target, action.card)) {
          return "Someone already called that card";
        }
        return null;
      }
      case "give": {
        if (s.phase !== "give" || !s.give?.waiting.includes(by)) return "You don't owe a card";
        return hand.includes(action.card) ? null : "You don't have that card";
      }
      case "ready": {
        if (s.phase !== "roundOver") return "Not now";
        return s.ready.includes(by) ? "Already ready" : null;
      }
      case "finish":
        // Anyone at the table can call it a night between rounds.
        return s.phase === "roundOver" ? null : "You can end the game between rounds";
    }
  },

  apply(s, action, by, ctx) {
    const hand = s.hands[by] ?? [];
    switch (action.type) {
      case "play": {
        const { card } = action;
        const after: BadamState = {
          ...s,
          hands: { ...s.hands, [by]: hand.filter((c) => c !== card) },
          lanes: withCard(s.lanes, card),
          playedBy: { ...s.playedBy, [card]: by },
          log: [...s.log, { t: "play", by, card }],
        };
        if (after.hands[by]?.length === 0) return endRound(after, by);
        return { ...after, turn: nextTurn(after) };
      }
      case "pass": {
        // Record every card that could have gone down — the evidence a call is checked against.
        const known = s.holdbacks[by] ?? [];
        const fresh = legalCards(s.lanes, hand).filter((c) => !known.includes(c));
        return {
          ...s,
          holdbacks: { ...s.holdbacks, [by]: [...known, ...fresh] },
          log: [...s.log, { t: "pass", by }],
          turn: nextTurn(s),
        };
      }
      case "call": {
        const { target, card } = action;
        const correct = (s.holdbacks[target] ?? []).includes(card);
        const log: LogEvent[] = [...s.log, { t: "call", by, target, card, correct }];
        // A wrong call costs nothing (family rule for now) — add a penalty here if it's abused.
        if (!correct) return { ...s, log };
        // Everyone except the target owes them a card. Someone down to their last card is
        // let off — giving it away would hand them the round.
        const waiting = s.seats.filter((p) => p !== target && (s.hands[p]?.length ?? 0) > 1);
        if (waiting.length === 0) return { ...s, log };
        return { ...s, log, phase: "give", give: { target, waiting } };
      }
      case "give": {
        const give = s.give as NonNullable<BadamState["give"]>;
        const { card } = action;
        const waiting = give.waiting.filter((p) => p !== by);
        return {
          ...s,
          hands: {
            ...s.hands,
            [by]: hand.filter((c) => c !== card),
            [give.target]: sortCards([...(s.hands[give.target] ?? []), card]),
          },
          log: [...s.log, { t: "give", from: by, to: give.target, card }],
          phase: waiting.length === 0 ? "play" : "give",
          give: waiting.length === 0 ? null : { ...give, waiting },
        };
      }
      case "ready": {
        const ready = [...s.ready, by];
        if (ready.length < s.seats.length) return { ...s, ready };
        return newRound(s, s.round + 1, ctx);
      }
      case "finish":
        return { ...s, phase: "over", ready: [] };
    }
  },

  viewFor(s, player) {
    const seated = s.seats.includes(player);
    const handCounts = Object.fromEntries(s.seats.map((p) => [p, s.hands[p]?.length ?? 0]));
    return {
      me: seated ? player : null,
      seats: s.seats,
      round: s.round,
      phase: s.phase,
      turn: s.turn,
      hand: seated ? (s.hands[player] ?? []) : [],
      handCounts,
      hasRemoved: s.removed !== null,
      lanes: s.lanes,
      playedBy: s.playedBy,
      myHoldbacks: seated ? (s.holdbacks[player] ?? []) : [],
      give: s.give,
      // Only the giver and the receiver learn which card changed hands.
      log: s.log.map((e) =>
        e.t === "give" && e.from !== player && e.to !== player ? { ...e, card: null } : e,
      ),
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
    return badamBot(state, player, level, ctx);
  },

  skipAction(s, player) {
    switch (s.phase) {
      case "play": {
        if (currentPlayer(s) !== player) return null;
        // Play the costliest card that fits (7♥ first of all). Passing for an absent player
        // would record hold-backs against them and could stall the round on their cards.
        const legal = legalCards(s.lanes, s.hands[player] ?? []);
        const best = [...legal].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
        return best ? { type: "play", card: best } : { type: "pass" };
      }
      case "give": {
        // Hand over the most expensive card — the kindest choice for the absent player.
        const hand = s.hands[player] ?? [];
        const worst = [...hand].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
        return worst ? { type: "give", card: worst } : null;
      }
      case "roundOver":
        return s.ready.includes(player) ? null : { type: "ready" };
      case "over":
        return null;
    }
  },
};
