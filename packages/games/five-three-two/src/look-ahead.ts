import type { GameCtx, PlayerId } from "@fg/engine";
// Circular import (bot.ts imports this file too). Safe: lead/follow are only called at
// play time, after both modules have loaded.
import { follow, lead } from "./bot";
import {
  type Card,
  DECK,
  type FiveView,
  legalCards,
  type Play,
  playableCards,
  playedCards,
  rankOf,
  type Suit,
  suitOf,
  trickWinner,
} from "./five-three-two";

// Hard's card play: "Monte Carlo" look-ahead. The bot can't see the other hands, so it
// guesses them many times (each guess fits everything it knows), plays every card it could
// play out to the end of the hand in each guess, and keeps the card that does best on average.

/** How many guesses at the hidden hands per decision, at most. */
export const SAMPLES = 80;
/**
 * Cap on hands played out per decision (guesses × candidate cards). Keeps the worst case,
 * an opening lead with 10 cards to choose from, to a few milliseconds of CPU: a Worker on
 * the free plan gets 10 ms per request, and a bot move runs inside one alarm.
 */
export const PLAYOUTS = 300;

/** Suits each player has shown they're out of (they didn't follow when it was led). */
export function voids(view: FiveView): Record<PlayerId, Set<Suit>> {
  const out: Record<PlayerId, Set<Suit>> = {};
  for (const p of view.seats) out[p] = new Set();
  const tricks = [...view.log.flatMap((e) => (e.t === "trick" ? [e.plays] : [])), view.trick];
  for (const plays of tricks) {
    const led = plays[0] && suitOf(plays[0].card);
    for (const p of plays) if (led && suitOf(p.card) !== led) out[p.by]?.add(led);
  }
  return out;
}

/**
 * Cards the bot knows someone else holds: ones it gave them, or they took from it, in a
 * pull (and haven't played since). The latest event about a card wins.
 */
function knownHoldings(view: FiveView, me: PlayerId, gone: Set<Card>): Record<PlayerId, Card[]> {
  const holder = new Map<Card, PlayerId>();
  for (const e of view.log) {
    if (e.t === "give" && e.from === me && e.card) holder.set(e.card, e.to);
    if (e.t === "take" && e.victim === me && e.card) holder.set(e.card, e.taker);
  }
  const out: Record<PlayerId, Card[]> = {};
  for (const [card, who] of holder) {
    if (gone.has(card) || who === me) continue;
    const list = out[who] ?? [];
    // Never more than they hold (they may have passed one on in a pull we didn't see).
    if (list.length < (view.handCounts[who] ?? 0)) out[who] = [...list, card];
  }
  return out;
}

/** One guess at everyone else's hand. */
export function guessHands(view: FiveView, ctx: GameCtx): Record<PlayerId, Card[]> {
  const me = view.me as PlayerId;
  const gone = new Set([...playedCards(view.log, view.trick), ...view.hand]);
  const known = knownHoldings(view, me, gone);
  const knownCards = new Set(Object.values(known).flat());
  const pool = DECK.filter((c) => !gone.has(c) && !knownCards.has(c));
  const others = view.seats.filter((p) => p !== me);
  const out = voids(view);

  for (let attempt = 0; attempt < 30; attempt++) {
    const hands: Record<PlayerId, Card[]> = {};
    const room: Record<PlayerId, number> = {};
    for (const p of others) {
      hands[p] = [...(known[p] ?? [])];
      room[p] = (view.handCounts[p] ?? 0) - hands[p].length;
    }
    // The most constrained cards first (fewest players who could hold them), in random order.
    const cards = pool
      .map((c) => ({ c, k: ctx.random() }))
      .sort((a, b) => a.k - b.k)
      .map(({ c }) => c);
    const holders = (c: Card, strict: boolean) =>
      others.filter((p) => (room[p] ?? 0) > 0 && (!strict || !out[p]?.has(suitOf(c))));
    cards.sort((a, b) => holders(a, true).length - holders(b, true).length);
    // After many failed tries, stop insisting on voids (they come from real play, but the
    // pull can move cards in ways this doesn't model).
    const strict = attempt < 25;
    let ok = true;
    for (const c of cards) {
      const can = holders(c, strict);
      if (!can.length) {
        ok = false;
        break;
      }
      const p = can[Math.floor(ctx.random() * can.length)] as PlayerId;
      hands[p]?.push(c);
      room[p] = (room[p] ?? 0) - 1;
    }
    if (ok) return hands;
  }
  // Can't happen with consistent counts; fall back to a plain deal.
  const hands: Record<PlayerId, Card[]> = {};
  let i = 0;
  for (const p of others) {
    const n = view.handCounts[p] ?? 0;
    hands[p] = pool.slice(i, i + n);
    i += n;
  }
  return hands;
}

/** Medium's choice for `player` holding `hand` at this point of the trick. */
function mediumCard(view: FiveView, hand: Card[], trick: Play[]): Card {
  const v = { ...view, hand, trick };
  return trick.length === 0 ? lead(v, "medium") : follow(v, legalCards(hand, trick), "medium");
}

/** Play the hand out from here with everyone on medium; how many more tricks `me` wins. */
function playOut(view: FiveView, hands: Record<PlayerId, Card[]>, first: Card): number {
  const me = view.me as PlayerId;
  const seats = view.seats;
  const held: Record<PlayerId, Card[]> = { ...hands, [me]: [...view.hand] };
  let trick: Play[] = [...view.trick];
  let turn = seats.indexOf(me);
  let won = 0;
  let card: Card | null = first;
  for (;;) {
    const p = seats[turn] as PlayerId;
    const hand = held[p] ?? [];
    const c = card ?? mediumCard(view, hand, trick);
    card = null;
    held[p] = hand.filter((x) => x !== c);
    trick = [...trick, { by: p, card: c }];
    if (trick.length === seats.length) {
      const w = trickWinner(trick, view.trump).by;
      if (w === me) won++;
      trick = [];
      turn = seats.indexOf(w);
      if ((held[w] ?? []).length === 0) return won;
    } else {
      turn = (turn + 1) % seats.length;
    }
  }
}

/** Hard's card: the one that wins the most tricks over many guesses at the hidden hands. */
export function lookAhead(view: FiveView, ctx: GameCtx, samples = SAMPLES): Card {
  const legal = playableCards(view, view.me as PlayerId, view.hand);
  if (legal.length === 1) return legal[0] as Card;
  const totals = new Map<Card, number>(legal.map((c) => [c, 0]));
  const guesses = Math.max(8, Math.min(samples, Math.floor(PLAYOUTS / legal.length)));
  for (let i = 0; i < guesses; i++) {
    const hands = guessHands(view, ctx);
    for (const c of legal) totals.set(c, (totals.get(c) ?? 0) + playOut(view, hands, c));
  }
  // Ties go to the lowest card (keeping high ones costs nothing).
  return [...legal].sort(
    (a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0) || rankOf(a) - rankOf(b),
  )[0] as Card;
}
