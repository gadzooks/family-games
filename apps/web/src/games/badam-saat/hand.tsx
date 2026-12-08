import { type Card, rankOf, type Suit, suitOf } from "@fg/game-badam-saat";
import type { CSSProperties } from "react";
import { CardFace, cardName } from "./cards";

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

export const fanOrder = (cards: readonly Card[]): Card[] =>
  [...cards].sort(
    (a, b) => FAN_ORDER.indexOf(suitOf(a)) - FAN_ORDER.indexOf(suitOf(b)) || rankOf(a) - rankOf(b),
  );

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
}: {
  cards: Card[];
  /** Cards that could go on the table right now. */
  playable: Card[];
  /** play: your turn; give: you owe someone a card; idle: nothing to do. */
  mode: "play" | "give" | "idle";
  selected: Card | null;
  onSelect(card: Card): void;
}) {
  if (cards.length === 0) return null;
  const fan = fanOrder(cards);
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
        const up = mode === "play" && playable.includes(card);
        const dim = mode === "play" && !up;
        const isSelected = selected === card;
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
            key={card}
            disabled={!tappable}
            aria-pressed={isSelected}
            aria-label={`${cardName(card)}${up ? ", playable" : ""}`}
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
              } ${dim ? "brightness-[0.88]" : ""}`}
            />
          </button>
        );
      })}
    </section>
  );
}
