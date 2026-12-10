// Playing cards, as every card game in this repo spells them: suit letter, then rank label
// ("SA", "H10", "D7", "CK"). Only the shape of a card lives here. Which ranks are in the
// pack, whether aces are high, and how a hand is sorted belong to each game, and are passed
// in.

import { z } from "zod";

export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];
export const suitSchema = z.enum(SUITS);

/** A card id such as "S9", "H10", "DA": suit letter, then rank label. */
export type Card = string;

/** The thirteen rank labels, two up to ace. */
export const STANDARD_RANKS = [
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
  "A",
] as const;

export const suitOf = (card: Card): Suit => card[0] as Suit;
/** "A", "9", "10", "K". */
export const rankLabel = (card: Card): string => card.slice(1);

/** Zod schema for a card id whose rank is one of `ranks` (default: any of the thirteen). */
export function cardSchema(ranks: readonly string[] = STANDARD_RANKS) {
  return z
    .string()
    .refine(
      (c) => (SUITS as readonly string[]).includes(c.slice(0, 1)) && ranks.includes(rankLabel(c)),
      "Not a card",
    );
}

/**
 * A game's rank numbering: the card's position in `ranks` (listed low to high) plus
 * `lowest`. E.g. aces high from 2: `rankValue(STANDARD_RANKS, 2)` gives 2 … 14. A label
 * that isn't in `ranks` gives -1.
 */
export function rankValue(ranks: readonly string[], lowest: number): (card: Card) => number {
  return (card) => {
    const i = ranks.indexOf(rankLabel(card));
    return i < 0 ? -1 : i + lowest;
  };
}

/** Every rank of every suit, suit by suit, in the order given. */
export function deck(suits: readonly Suit[], ranks: readonly string[]): Card[] {
  return suits.flatMap((s) => ranks.map((r) => `${s}${r}`));
}

/** Suits alternating black and red, so neighbouring suits in a hand never look alike. */
export const SORT_SUITS: readonly Suit[] = ["S", "H", "C", "D"];

/** Sorted by suit (in `suitOrder`), then low to high by the game's `rankOf`. */
export function sortCards(
  cards: readonly Card[],
  rankOf: (card: Card) => number,
  suitOrder: readonly Suit[] = SORT_SUITS,
): Card[] {
  const key = (c: Card) => suitOrder.indexOf(suitOf(c)) * 20 + rankOf(c);
  return [...cards].sort((a, b) => key(a) - key(b));
}
