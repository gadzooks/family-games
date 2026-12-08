import { type Card, SUITS, suitOf } from "@fg/game-badam-saat";
import { CardFace, cardName } from "./cards";

/**
 * Your cards, one overlapping row per suit. When it's your turn the playable ones stand
 * up; tapping a card selects it (the action bar confirms), tapping again deselects, and a
 * double tap plays it at once (the board decides which).
 */
export function Hand({
  cards,
  playable,
  tappable,
  selected,
  onSelect,
}: {
  cards: Card[];
  /** Cards that could go on the table right now (lifted). */
  playable: Card[];
  /** Can cards be tapped at all right now (your turn, or you owe a card)? */
  tappable: boolean;
  selected: Card | null;
  onSelect(card: Card): void;
}) {
  if (cards.length === 0) return null;
  const rows = SUITS.map((s) => cards.filter((c) => suitOf(c) === s)).filter((r) => r.length);
  return (
    <section aria-label="Your hand" className="flex flex-col gap-1 pt-3" data-hand="">
      {rows.map((row) => (
        <div key={row[0]} className="flex justify-center">
          {row.map((card, i) => {
            const up = playable.includes(card);
            const isSelected = selected === card;
            return (
              <button
                type="button"
                key={card}
                disabled={!tappable}
                aria-pressed={isSelected}
                aria-label={`${cardName(card)}${up ? ", playable" : ""}`}
                onClick={() => onSelect(card)}
                className={`relative touch-manipulation rounded-lg transition-transform duration-150 ${i ? overlap(row.length) : ""} ${
                  isSelected ? "z-10 -translate-y-4" : up ? "-translate-y-2" : ""
                } ${tappable ? "hover:-translate-y-3" : "cursor-default"}`}
                data-card={card}
              >
                <CardFace
                  card={card}
                  className={
                    isSelected ? "ring-3 ring-ink" : up ? "ring-2 ring-sun shadow-sun/40" : ""
                  }
                />
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** Overlap cards more only when a suit's row is long, so the corner index stays readable. */
const overlap = (n: number) => (n > 9 ? "-ml-7" : n > 6 ? "-ml-6" : "-ml-4");
