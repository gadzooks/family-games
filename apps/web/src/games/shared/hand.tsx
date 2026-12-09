import type { CSSProperties } from "react";
import { type Card, CardFace, cardName, rankLabel, type Suit, suitOf } from "./cards";

/** Suits alternate black and red, so neighbouring suits never look alike. */
const FAN_ORDER: Suit[] = ["S", "H", "C", "D"];
/** Card width in px (CardFace is w-[3.25rem]). */
const CARD_W = 52;
/** How far a playable card stands up out of the fan, and a selected one. */
const LIFT_PX = 18;
const SELECT_PX = 28;
/** The whole fan turns through at most this many degrees, end to end. */
const MAX_FAN_DEG = 20;
/** How far the outermost cards dip, for the arc of a hand held in your fingers. */
const ARC_DROP_PX = 10;

/** Rank order within a suit: Aces low (Badam Saat), or high (trick-taking games). */
const ACE_LOW = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const ACE_HIGH = [...ACE_LOW.slice(1), "A"];

/**
 * Cards in fan order: suit by suit (♠ ♥ ♣ ♦ unless `suits` says otherwise), low to high.
 * A trick-taking game passes its trumps first so they sit together at the left.
 */
export const fanOrder = (
  cards: readonly Card[],
  { aceHigh = false, suits = FAN_ORDER }: { aceHigh?: boolean; suits?: readonly Suit[] } = {},
): Card[] => {
  const ranks = aceHigh ? ACE_HIGH : ACE_LOW;
  return [...cards].sort(
    (a, b) =>
      suits.indexOf(suitOf(a)) - suits.indexOf(suitOf(b)) ||
      ranks.indexOf(rankLabel(a)) - ranks.indexOf(rankLabel(b)),
  );
};

/**
 * Your cards as one fan, the way you'd hold them: overlapping so each card's corner shows,
 * turned slightly about the bottom and dipping at the ends. When it's your turn the cards
 * you can play stand up out of the fan and glow, and the rest dim; when it isn't, the whole
 * hand rests greyed out. A tap selects (the action bar confirms), and a double tap plays at
 * once (the board decides which).
 */
export function Hand({
  cards,
  playable,
  mode,
  selected,
  onSelect,
  aceHigh = false,
  suits,
  trump = null,
  mark,
}: {
  cards: Card[];
  /** Fan order (see fanOrder): Aces high, and the suit order, e.g. trumps first. */
  aceHigh?: boolean;
  suits?: readonly Suit[];
  /** Trumps, if the game has them: those cards get a blue border and a ★. */
  trump?: Suit | null;
  /** A small badge on some cards (e.g. Connect 5's Jacks), with words for screen readers. */
  mark?: (card: Card) => { glyph: string; label: string } | null;
  /** Cards that could go on the table right now. */
  playable: Card[];
  /** play: your turn; give: you owe someone a card; idle: nothing to do. */
  mode: "play" | "give" | "idle";
  selected: Card | null;
  onSelect(card: Card): void;
}) {
  if (cards.length === 0) return null;
  const fan = fanOrder(cards, { aceHigh, ...(suits ? { suits } : {}) });
  const n = fan.length;
  const mid = (n - 1) / 2;
  const degPer = n > 1 ? Math.min(3, MAX_FAN_DEG / (n - 1)) : 0;
  // Spread across the screen (reaching into the page's side padding): each card steps along
  // by whatever fits, but never more than a card and a bit (a short hand sits in the middle).
  const step = `min(${CARD_W + 6}px, calc((min(100vw, 28rem) - 2.25rem - ${CARD_W}px) / ${Math.max(1, n - 1)}))`;
  const tappable = mode !== "idle";
  return (
    <section
      aria-label="Your hand"
      className={`relative h-[7rem] shrink-0 transition ${mode === "idle" ? "opacity-60 saturate-[0.6]" : ""}`}
      data-hand=""
      data-mode={mode}
    >
      {fan.map((card, i) => {
        // Two decks (Connect 5) can put the same card in a hand twice: key each copy apart.
        const copy = fan.slice(0, i).filter((c) => c === card).length;
        const badge = mark?.(card) ?? null;
        const up = mode === "play" && playable.includes(card);
        const dim = mode === "play" && !up;
        const isSelected = selected === card;
        const isTrump = trump !== null && suitOf(card) === trump;
        const k = i - mid;
        const drop = mid > 0 ? (k * k * ARC_DROP_PX) / (mid * mid) : 0;
        const lift = isSelected ? SELECT_PX : up ? LIFT_PX : 0;
        const style: CSSProperties = {
          left: `calc(50% + ${k} * ${step} - ${CARD_W / 2}px)`,
          transform: `translateY(${drop - lift}px) rotate(${k * degPer}deg)`,
          transformOrigin: "50% 100%",
        };
        return (
          <button
            type="button"
            key={copy ? `${card}-${copy}` : card}
            disabled={!tappable}
            aria-pressed={isSelected}
            aria-label={`${cardName(card)}${isTrump ? " (trumps)" : ""}${badge ? ` (${badge.label})` : ""}${up ? ", playable" : ""}`}
            onClick={() => onSelect(card)}
            style={style}
            className={`absolute bottom-1 touch-manipulation rounded-lg transition-transform duration-150 ${
              tappable ? "" : "cursor-default"
            }`}
            data-card={card}
          >
            <CardFace
              card={card}
              className={`${
                isSelected ? "ring-3 ring-ink" : up ? "shadow-lg shadow-sun/60 ring-3 ring-sun" : ""
              } ${dim ? "brightness-[0.88]" : ""} ${isTrump ? "inset-ring-[3px] inset-ring-lake" : ""}`}
            />
            {badge && !isTrump && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-[0.7rem] text-white shadow ring-2 ring-white"
              >
                {badge.glyph}
              </span>
            )}
            {isTrump && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-lake text-[0.7rem] text-white shadow ring-2 ring-white"
              >
                ★
              </span>
            )}
          </button>
        );
      })}
    </section>
  );
}
