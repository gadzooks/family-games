import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  beats,
  type Card,
  DECK,
  type FiveAction,
  type FiveState,
  type FiveView,
  fiveThreeTwo,
  givable,
  playableCards,
  playedCards,
  rankOf,
  SUITS,
  type Suit,
  suitOf,
  trickWinner,
  trumpMaker,
} from "./five-three-two";
import { lookAhead } from "./look-ahead";

// Computer players for 5-3-2. They decide from viewFor(state, bot) only — their own hand
// and what's public — so they can't peek at other hands or the face-down pull order.
//   easy:   random trumps, random legal cards.
//   medium: its strongest suit as trumps (suggestTrump); wins a trick as cheaply as it can,
//           else throws its lowest.
//   hard:   picks trumps and gives back like medium, but plays by looking ahead: it deals
//           the cards it can't see many ways (each consistent with what it knows), plays
//           every card it could play out to the end of the hand with medium's rules, and
//           picks the one that wins the most tricks on average.

const pickRandom = <T>(xs: readonly T[], ctx: GameCtx): T =>
  xs[Math.floor(ctx.random() * xs.length)] as T;

const lowest = (cards: readonly Card[]): Card =>
  [...cards].sort((a, b) => rankOf(a) - rankOf(b))[0] as Card;
const highest = (cards: readonly Card[]): Card =>
  [...cards].sort((a, b) => rankOf(b) - rankOf(a))[0] as Card;
const ofSuit = (cards: readonly Card[], s: Suit) => cards.filter((c) => suitOf(c) === s);

/**
 * How good `suit` would be as trumps with these cards: 4 a card, plus its honours
 * (J 1, Q 2, K 3, A 4). So A K (15) beats three small ones (12), but A 9 (12) doesn't.
 */
function trumpScore(cards: readonly Card[], suit: Suit): number {
  const mine = ofSuit(cards, suit);
  return mine.reduce((n, c) => n + 4 + Math.max(0, rankOf(c) - 10), 0);
}

/**
 * The suit these cards make the best trumps (score above; on a tie the longer suit, then
 * the first in `SUITS`). The medium and hard bots choose it, and the screen suggests it.
 */
export function suggestTrump(cards: readonly Card[]): Suit {
  const rank = (s: Suit) => trumpScore(cards, s) * 100 + ofSuit(cards, s).length;
  return [...SUITS].sort((a, b) => rank(b) - rank(a))[0] as Suit;
}

function chooseTrump(hand: readonly Card[], level: BotLevel, ctx: GameCtx): Suit {
  return level === "easy" ? pickRandom(SUITS, ctx) : suggestTrump(hand);
}

/** The cheapest card to hand back (possibly the one just taken): off-trump and low. */
function chooseGive(hand: readonly Card[], trump: Suit | null): Card {
  const options = givable(hand);
  const offTrump = options.filter((c) => suitOf(c) !== trump);
  return lowest(offTrump.length ? offTrump : options);
}

/** Cards not in `hand` and not yet played: what the other two could still hold. */
function unseen(view: FiveView): Card[] {
  const gone = new Set([...playedCards(view.log, view.trick), ...view.hand]);
  return DECK.filter((c) => !gone.has(c));
}

/** Would `card`, led now, win against every card still out (trumps included)? */
function isBoss(card: Card, out: readonly Card[], trump: Suit | null): boolean {
  const s = suitOf(card);
  if (out.some((c) => suitOf(c) === s && rankOf(c) > rankOf(card))) return false;
  // An off-trump winner can still be trumped by someone void in its suit; that's a risk we
  // accept unless nobody has any trumps left.
  if (s !== trump && trump) {
    const trumpsOut = out.some((c) => suitOf(c) === trump);
    const suitOut = out.some((c) => suitOf(c) === s);
    if (trumpsOut && !suitOut) return false;
  }
  return true;
}

export function lead(view: FiveView, level: BotLevel): Card {
  const hand = view.hand;
  const trump = view.trump;
  if (level === "medium") {
    const aces = hand.filter((c) => rankOf(c) === 14 && suitOf(c) !== trump);
    if (aces.length) return aces[0] as Card;
    const off = hand.filter((c) => suitOf(c) !== trump);
    return lowest(off.length ? off : hand);
  }
  const out = unseen(view);
  const myTrumps = trump ? ofSuit(hand, trump) : [];
  const theirTrumps = trump ? ofSuit(out, trump) : [];
  // Draw trumps while we hold more than the others put together and have the top one.
  if (myTrumps.length > theirTrumps.length && theirTrumps.length > 0) {
    const top = highest(myTrumps);
    if (isBoss(top, out, trump)) return top;
  }
  const bosses = hand.filter((c) => isBoss(c, out, trump));
  const offBoss = bosses.filter((c) => suitOf(c) !== trump);
  if (offBoss.length) return highest(offBoss);
  if (bosses.length && theirTrumps.length === 0) return highest(bosses);
  // Nothing sure: lead low from the longest side suit, keeping trumps for later.
  const off = hand.filter((c) => suitOf(c) !== trump);
  if (!off.length) return lowest(hand);
  const longest = [...SUITS]
    .filter((s) => s !== trump)
    .sort((a, b) => ofSuit(off, b).length - ofSuit(off, a).length)[0] as Suit;
  return lowest(ofSuit(off, longest).length ? ofSuit(off, longest) : off);
}

export function follow(view: FiveView, legal: Card[], level: BotLevel): Card {
  const trump = view.trump;
  const led = suitOf((view.trick[0] as { card: Card }).card);
  const best = trickWinner(view.trick, trump).card;
  const winners = legal.filter((c) => beats(c, best, led, trump));
  const last = view.trick.length === view.seats.length - 1;
  const dump = () => {
    const offTrump = legal.filter((c) => suitOf(c) !== trump);
    return lowest(offTrump.length ? offTrump : legal);
  };
  if (!winners.length) return dump();
  if (last || level === "medium") return lowest(winners);
  // Hard, second to play: win only with a card the last player can't beat for sure,
  // or the cheapest trump when void (they may have to follow suit and can't over-trump).
  const out = unseen(view);
  // If a couple of cards of the led suit are still out, assume the last player follows
  // suit (and so can't trump in).
  const theyFollow = ofSuit(out, led).length >= 2;
  const beatable = (c: Card) =>
    out.some((o) =>
      suitOf(o) === suitOf(c) ? rankOf(o) > rankOf(c) : suitOf(o) === trump && !theyFollow,
    );
  const safe = winners.filter((c) => !beatable(c));
  if (safe.length) return lowest(safe);
  const cheap = lowest(winners);
  // A high side card that would probably just be beaten is wasted; throw low instead.
  return rankOf(cheap) >= 13 && suitOf(cheap) !== trump ? dump() : cheap;
}

function choosePlay(view: FiveView, level: BotLevel, ctx: GameCtx): Card {
  const legal = playableCards(view, view.me as PlayerId, view.hand);
  if (level === "easy") return pickRandom(legal, ctx);
  if (level === "hard") return lookAhead(view, ctx);
  if (view.trick.length === 0) return lead(view, level);
  return follow(view, legal, level);
}

/** The bot's move now, or null if it has nothing to do. */
export function fiveBot(
  state: FiveState,
  player: PlayerId,
  level: BotLevel,
  ctx: GameCtx,
): FiveAction | null {
  if (!fiveThreeTwo.activePlayers(state).includes(player)) return null;
  const view = fiveThreeTwo.viewFor(state, player);
  switch (view.phase) {
    case "trump":
      return trumpMaker(view) === player
        ? { type: "trump", suit: chooseTrump(view.hand, level, ctx) }
        : null;
    case "pull": {
      const pull = view.pull;
      if (!pull || pull.taker !== player) return null;
      if (pull.stage === "take") {
        return { type: "take", index: Math.floor(ctx.random() * pull.cardsDown) };
      }
      const card =
        level === "easy" ? pickRandom(givable(view.hand), ctx) : chooseGive(view.hand, view.trump);
      return { type: "give", card };
    }
    case "play":
      return { type: "play", card: choosePlay(view, level, ctx) };
    case "roundOver":
      return view.ready.includes(player) ? null : { type: "ready" };
    case "over":
      return null;
  }
}
