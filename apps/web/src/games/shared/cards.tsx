// Card faces and names shared by the card games. Every game spells a card the same way —
// suit letter then rank label ("S9", "H10", "DA") — so nothing here depends on a game's rules.

import { type Card, rankLabel, SUITS, type Suit, suitOf } from "@fg/cards";

export type { Card, Suit };
export { rankLabel, SUITS, suitOf };

export const SUIT_NAMES: Record<Suit, string> = {
  S: "spades",
  H: "hearts",
  D: "diamonds",
  C: "clubs",
};
export const SUIT_GLYPH: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
export const isRed = (suit: Suit) => suit === "H" || suit === "D";
/** Text colour for a suit on a white card. */
export const suitText = (suit: Suit) => (isRed(suit) ? "text-card-red" : "text-ink");

/** "9♠", "10♥", "A♦". */
export const cardLabel = (card: Card) => `${rankLabel(card)}${SUIT_GLYPH[suitOf(card)]}`;
/** The card a move plays, as cardLabel shows it ("" when it has none). For the Undo bar. */
export const cardOf = (move: { card?: string }) => (move.card ? cardLabel(move.card) : "");
/** "9 of spades" for screen readers. */
const RANK_NAMES: Record<string, string> = { A: "ace", K: "king", Q: "queen", J: "jack" };
export const cardName = (card: Card) =>
  `${RANK_NAMES[rankLabel(card)] ?? rankLabel(card)} of ${SUIT_NAMES[suitOf(card)]}`;

/**
 * Seat colours (by seat index) — the dot on every card someone played, and their avatar,
 * so you can tell who put what down (that's what calls are based on).
 */
const SEAT_COLORS = ["bg-lake", "bg-berry", "bg-leaf", "bg-sun"] as const;
export const seatColor = (seats: readonly string[], id: string) =>
  SEAT_COLORS[Math.max(0, seats.indexOf(id)) % SEAT_COLORS.length] as string;

/** Hand-drawn suit shapes on a 100×100 canvas, filled with the current colour. */
export function SuitIcon({ suit, className = "" }: { suit: Suit; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="currentColor" aria-hidden="true">
      {suit === "H" && (
        <path d="M50 90C20 68 5 52 5 32 5 17 16 7 30 7c9 0 16 5 20 13 4-8 11-13 20-13 14 0 25 10 25 25 0 20-15 36-45 58Z" />
      )}
      {suit === "D" && <path d="M50 3Q66 30 90 50 66 70 50 97 34 70 10 50 34 30 50 3Z" />}
      {suit === "S" && (
        <path d="M50 5C80 30 95 44 95 61c0 13-10 22-22 22-8 0-15-4-19-10 1 10 5 17 13 22H33c8-5 12-12 13-22-4 6-11 10-19 10C15 83 5 74 5 61 5 44 20 30 50 5Z" />
      )}
      {suit === "C" && (
        <>
          <circle cx="50" cy="28" r="20" />
          <circle cx="27" cy="58" r="20" />
          <circle cx="73" cy="58" r="20" />
          <path d="M45 50h10c0 22 4 34 13 45H32c9-11 13-23 13-45Z" />
        </>
      )}
    </svg>
  );
}

/** A full-size card face for the hand: corner index plus a big centre pip. */
export function CardFace({ card, className = "" }: { card: Card; className?: string }) {
  const suit = suitOf(card);
  return (
    <span
      className={`relative flex h-[4.75rem] w-[3.25rem] shrink-0 flex-col rounded-lg keep-light bg-white px-0.5 py-1 text-left shadow-md ring-1 ring-ink/15 ${suitText(suit)} ${className}`}
    >
      <span className="self-start font-display text-lg leading-none font-black tracking-tighter">
        {rankLabel(card)}
      </span>
      <SuitIcon suit={suit} className="mt-0.5 size-3.5" />
      <SuitIcon suit={suit} className="absolute right-1 bottom-1 size-6 opacity-90" />
    </span>
  );
}

/** A face-down card. */
export function CardBack({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`card-back block shrink-0 rounded ${className}`} />;
}
