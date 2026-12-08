import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  beats,
  type Card,
  currentPlayer,
  DECK,
  isTen,
  legalCards,
  type MendiAction,
  type MendiState,
  type MendiView,
  mendicot,
  type Play,
  partnerOf,
  rankOf,
  SUITS,
  type Suit,
  suitOf,
  trickWinner,
  trumpMaker,
} from "./mendicot";

// Computer players for Mendicot. They decide from viewFor(state, bot) only.
//   easy:   random trumps, random legal cards.
//   medium: plays with its partner — doesn't overtake a partner who's winning, slips a ten
//           to a partner whose card is an ace or a trump, wins cheaply, keeps its tens back.
//   hard:   also counts cards, so it knows when a card can't be beaten by anyone still to
//           play; leads those, draws trumps when it holds most of them, and only feeds a ten
//           when the trick is safe.

const pickRandom = <T>(xs: readonly T[], ctx: GameCtx): T =>
  xs[Math.floor(ctx.random() * xs.length)] as T;
const byRank = (cards: readonly Card[]) => [...cards].sort((a, b) => rankOf(a) - rankOf(b));
const ofSuit = (cards: readonly Card[], s: Suit) => cards.filter((c) => suitOf(c) === s);

/** Lowest card, keeping tens back (a ten thrown away is a ten for whoever wins). */
function cheapest(cards: readonly Card[]): Card {
  const plain = cards.filter((c) => !isTen(c));
  return byRank(plain.length ? plain : cards)[0] as Card;
}

function chooseTrump(cards: readonly Card[], level: BotLevel, ctx: GameCtx): Suit {
  if (level === "easy") return pickRandom(SUITS, ctx);
  const score = (s: Suit) =>
    ofSuit(cards, s).reduce((n, c) => n + 10 + Math.max(0, rankOf(c) - 10), 0);
  return [...SUITS].sort((a, b) => score(b) - score(a))[0] as Suit;
}

/** Cards nobody has played yet that aren't in our hand. */
function unseen(view: MendiView): Card[] {
  const gone = new Set([
    ...view.cards,
    ...view.trick.map((p) => p.card),
    ...view.log.flatMap((e) => (e.t === "trick" ? e.plays.map((p) => p.card) : [])),
  ]);
  return DECK.filter((c) => !gone.has(c));
}

/**
 * Could any card still out beat `card` in this trick? Off-trump cards can be trumped by a
 * player who is void, which we can't know — assume it's possible while trumps are out and
 * few cards of the led suit remain.
 */
function beatable(card: Card, led: Suit, trump: Suit | null, out: readonly Card[]): boolean {
  return out.some((o) => {
    if (suitOf(o) === suitOf(card)) return rankOf(o) > rankOf(card);
    if (suitOf(o) === trump && suitOf(card) !== trump) return ofSuit(out, led).length < 3;
    return false;
  });
}

function lead(view: MendiView, level: BotLevel): Card {
  const hand = view.cards;
  const trump = view.trump;
  const off = hand.filter((c) => suitOf(c) !== trump);
  if (level === "medium") {
    const aces = off.filter((c) => rankOf(c) === 14);
    return aces[0] ?? cheapest(off.length ? off : hand);
  }
  const out = unseen(view);
  const myTrumps = trump ? ofSuit(hand, trump) : [];
  const theirTrumps = trump ? ofSuit(out, trump) : [];
  // Draw trumps when we hold the top one and more than the rest of the table.
  if (myTrumps.length > theirTrumps.length && theirTrumps.length > 0) {
    const top = byRank(myTrumps).at(-1) as Card;
    if (!beatable(top, suitOf(top), trump, out)) return top;
  }
  // A side card nobody can beat — best of all a ten, which is then safe.
  const sure = off.filter((c) => !beatable(c, suitOf(c), trump, out));
  const sureTen = sure.find(isTen);
  if (sureTen) return sureTen;
  if (sure.length) return byRank(sure).at(-1) as Card;
  return cheapest(off.length ? off : hand);
}

function follow(view: MendiView, me: PlayerId, legal: Card[], level: BotLevel): Card {
  const trump = view.trump;
  const trick = view.trick;
  const led = suitOf((trick[0] as Play).card);
  const best = trickWinner(trick, trump);
  const partner = partnerOf(view.seats, me);
  const last = trick.length === 3;
  const out = level === "hard" ? unseen(view) : [];

  // Is the trick (as it stands) going to stay with whoever is winning it? An ace or a trump
  // usually does; hard also trusts a card that no unplayed card could beat.
  const holds = (card: Card) =>
    last ||
    rankOf(card) === 14 ||
    suitOf(card) === trump ||
    (level === "hard" && !beatable(card, led, trump, out));

  if (best.by === partner) {
    const tens = legal.filter(isTen);
    // Partner's winning: feed them a ten if it's safe, otherwise play low and stay out.
    if (tens.length && holds(best.card)) return tens[0] as Card;
    return cheapest(legal);
  }
  const winners = legal.filter((c) => beats(c, best.card, led, trump));
  if (winners.length) {
    // Win as cheaply as will hold; a ten that wins safely is worth playing.
    const safe = winners.filter(holds);
    const pool = safe.length ? safe : winners;
    const safeTen = safe.find(isTen);
    if (safeTen) return safeTen;
    const pick = cheapest(pool);
    // Don't spend a ten on a trick we'd probably lose anyway.
    if (!isTen(pick) || safe.includes(pick)) return pick;
  }
  return cheapest(legal);
}

export function mendiBot(
  state: MendiState,
  player: PlayerId,
  level: BotLevel,
  ctx: GameCtx,
): MendiAction | null {
  if (!mendicot.activePlayers(state).includes(player)) return null;
  const view = mendicot.viewFor(state, player);
  switch (view.phase) {
    case "trump":
      return trumpMaker(view) === player
        ? { type: "trump", suit: chooseTrump(view.cards, level, ctx) }
        : null;
    case "play": {
      if (currentPlayer(view) !== player) return null;
      const legal = legalCards(view.cards, view.trick);
      if (level === "easy") return { type: "play", card: pickRandom(legal, ctx) };
      const card = view.trick.length === 0 ? lead(view, level) : follow(view, player, legal, level);
      return { type: "play", card };
    }
    case "handOver":
      return view.ready.includes(player) ? null : { type: "ready" };
    case "over":
      return null;
  }
}
