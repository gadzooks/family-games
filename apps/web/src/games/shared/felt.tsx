import type { CSSProperties, ReactNode } from "react";
import {
  type Card,
  cardName,
  rankLabel,
  SUIT_NAMES,
  SUITS,
  type Suit,
  SuitIcon,
  suitOf,
  suitText,
} from "./cards";

// Pieces of the green felt shared by the trick-taking games (5-3-2, Mendicot).

/**
 * The felt's height during play: whatever is left of the screen once the header, the
 * one-line action bar, the hand and the dock have their share, so it all fits on a phone.
 */
export const FELT_H = "h-[clamp(15rem,calc(100dvh-23.5rem),26rem)]";

/** "Trumps ♥" — always on screen, big, so nobody has to remember. */
export function TrumpBadge({ trump }: { trump: Suit | null }) {
  return (
    <span
      className="flex items-center gap-2 rounded-full keep-light bg-white/95 py-1 pr-1 pl-3 text-ink shadow-md"
      role="img"
      data-trump={trump ?? ""}
      aria-label={trump ? `Trumps: ${SUIT_NAMES[trump]}` : "Trumps not chosen yet"}
    >
      <span className="text-xs font-bold tracking-wide uppercase">Trumps</span>
      <span
        key={trump ?? "none"}
        className="flex size-9 items-center justify-center rounded-full bg-paper ring-2 ring-sun motion-safe:animate-suit-burst"
      >
        {trump ? (
          <SuitIcon suit={trump} className={`size-6 ${suitText(trump)}`} />
        ) : (
          <span className="font-display text-xl font-black text-ink/40">?</span>
        )}
      </span>
    </span>
  );
}

/** A big face-up card for the table. Its size comes from the parent's height. */
export function BigCard({
  card,
  className = "",
  style,
}: {
  card: Card;
  className?: string;
  style?: CSSProperties;
}) {
  const suit = suitOf(card);
  return (
    <span
      role="img"
      aria-label={cardName(card)}
      data-card={card}
      style={style}
      className={`relative flex aspect-[5/7] flex-col rounded-xl keep-light bg-white p-1.5 shadow-lg ring-1 ring-ink/15 ${suitText(suit)} ${className}`}
    >
      <span className="font-display text-[clamp(1.1rem,6vw,2rem)] leading-none font-black tracking-tighter">
        {rankLabel(card)}
      </span>
      <SuitIcon suit={suit} className="absolute bottom-[14%] left-1/2 w-1/2 -translate-x-1/2" />
    </span>
  );
}

/** Four big suit buttons, each with how many of that suit you hold. */
export function TrumpPicker({
  cards,
  canAct,
  onTrump,
  highlight = null,
  picked = null,
  onPick,
  suggested = null,
}: {
  cards: readonly Card[];
  canAct: boolean;
  /** Makes the suit trumps (after the confirm step, when there is one). */
  onTrump(suit: Suit): void;
  /** The suit picked with the keyboard (← →), outlined. */
  highlight?: string | null;
  /**
   * With `onPick`, a tap only picks a suit and the picker asks "Make ♥ trumps?" before
   * calling `onTrump`; `onPick(null)` goes back to the four suits.
   */
  picked?: Suit | null;
  onPick?(suit: Suit | null): void;
  /** The suit the game thinks is strongest, tagged "Best". */
  suggested?: Suit | null;
}) {
  if (picked && onPick) {
    const n = cards.filter((c) => suitOf(c) === picked).length;
    const name = SUIT_NAMES[picked].replace(/^./, (c) => c.toUpperCase());
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3"
        data-trump-confirm={picked}
      >
        <div className="flex items-center gap-3">
          <span className="flex size-16 items-center justify-center rounded-2xl keep-light bg-white shadow-md">
            <SuitIcon suit={picked} className={`size-10 ${suitText(picked)}`} />
          </span>
          <p className="font-display text-xl leading-tight font-black">
            Make {name} trumps?
            <span className="block text-sm font-semibold text-white/80">{n} in your hand</span>
          </p>
        </div>
        <div className="flex w-full max-w-xs gap-2">
          <button
            type="button"
            onClick={() => onPick(null)}
            className="flex-1 rounded-2xl bg-black/25 py-3 font-bold ring-2 ring-white/40 transition active:scale-95"
          >
            Change
          </button>
          <button
            type="button"
            disabled={!canAct}
            onClick={() => onTrump(picked)}
            className="flex flex-[1.4] items-center justify-center gap-1.5 rounded-2xl bg-sun py-3 font-display text-lg font-black text-night shadow-lg transition active:scale-95 disabled:opacity-50"
          >
            Yes, {name}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2">
      <p className="font-display text-lg font-black">Choose trumps</p>
      <div className="grid h-[min(100%-2.5rem,13rem)] w-full max-w-xs grid-cols-2 gap-2">
        {SUITS.map((suit) => {
          const n = cards.filter((c) => suitOf(c) === suit).length;
          return (
            <button
              type="button"
              key={suit}
              disabled={!canAct}
              onClick={() => (onPick ? onPick(suit) : onTrump(suit))}
              aria-label={`${SUIT_NAMES[suit]} (${n} in your hand)${suggested === suit ? ", suggested" : ""}`}
              className={`relative flex items-center justify-center gap-2 rounded-2xl keep-light bg-white shadow-md ring-2 transition active:scale-95 disabled:opacity-50 ${
                suggested === suit ? "ring-sun" : "ring-white/60"
              } ${highlight === suit ? "outline-4 outline-offset-2 outline-sun" : ""}`}
              data-trump-choice={suit}
              data-suggested={suggested === suit ? "" : undefined}
            >
              {suggested === suit && (
                <span className="absolute -top-2 right-2 rounded-full bg-sun px-2 py-0.5 text-[0.65rem] font-black tracking-wide text-night uppercase shadow">
                  Best
                </span>
              )}
              <SuitIcon suit={suit} className={`size-[min(2.75rem,60%)] ${suitText(suit)}`} />
              <span className="font-display text-lg font-black text-ink/60 tabular-nums">×{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A big line of text in the middle of the felt, e.g. "Ravi is choosing trumps…". */
export function FeltNote({ title, note }: { title: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center">
      <p className="font-display text-lg font-black text-balance">
        {title}
        <span className="motion-safe:animate-pulse">…</span>
      </p>
      {note && <p className="text-white/80">{note}</p>}
    </div>
  );
}
