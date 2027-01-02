import {
  type Card,
  isTen,
  type MendiView,
  type Play,
  type Suit,
  trumpMaker,
} from "@fg/game-mendicot";
import type { CSSProperties } from "react";
import { CardBack, SUIT_GLYPH, seatColor, suitOf, suitText } from "../shared/cards";
import { BigCard, FELT_H, FeltNote, TrumpBadge, TrumpPicker } from "../shared/felt";
import { seatsAround, tableTrick } from "./logic";

interface TableProps {
  view: MendiView;
  /** Whose seat is at the bottom (us, normally). */
  me: string;
  nameOf(id: string): string;
  canAct: boolean;
  onTrump(suit: Suit): void;
  onScores(): void;
  /** The suit picked with the keyboard (← →) during the trump choice. */
  cursor?: string | null;
}

/**
 * The green felt: the trick in the middle with each card laid toward whoever played it —
 * your partner across from you — the centre pile in the corner, and the trump badge.
 */
export function Table(props: TableProps) {
  const { view } = props;
  return (
    <section
      aria-label="Table"
      className={`felt relative flex shrink-0 flex-col rounded-[1.5rem] p-2 text-white ${FELT_H}`}
    >
      <div className="flex items-start justify-between px-2 pt-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-white/80">
          <span>
            Hand <strong className="text-white">{view.hand}</strong>
          </span>
          <button
            type="button"
            onClick={props.onScores}
            className="rounded-full bg-white/15 px-2.5 py-1 font-bold text-white ring-1 ring-white/30 active:scale-95"
          >
            📋 Scores
          </button>
        </span>
        <TrumpBadge trump={view.trump} />
      </div>
      <div className="relative min-h-0 flex-1">
        {view.phase === "trump" ? <TrumpChoice {...props} /> : <Trick {...props} />}
      </div>
    </section>
  );
}

/** A small "10♥" chip, for the tens in the pile and the ones each team has caught. */
export function TenChip({ card, className = "" }: { card: Card; className?: string }) {
  const suit = suitOf(card);
  return (
    <span
      role="img"
      aria-label={`10 of ${suit}`}
      data-ten={card}
      className={`inline-flex h-7 items-center rounded-md keep-light bg-white px-1 font-display text-sm leading-none font-black tracking-tighter shadow ring-1 ring-ink/15 ${suitText(suit)} ${className}`}
    >
      10{SUIT_GLYPH[suit]}
    </span>
  );
}

/** Where each seat's card lands (and slides in from), and its name tag. */
const SPOTS = {
  top: {
    card: "top-0 left-1/2 -translate-x-1/2",
    tag: "top-0 left-[calc(50%+2.6rem)]",
    from: "-60px",
  },
  left: { card: "top-[14%] left-[3%] -rotate-6", tag: "top-[60%] left-[2%]", from: "-40px" },
  right: { card: "top-[14%] right-[3%] rotate-6", tag: "top-[60%] right-[2%]", from: "-40px" },
  bottom: { card: "bottom-0 left-1/2 -translate-x-1/2", tag: "", from: "70px" },
} as const;

/** The trick being played — or, between tricks, the one just won — and the pile. */
function Trick({ view, me, nameOf }: TableProps) {
  const seats = seatsAround(view.seats, me);
  const { plays, winner, took } = tableTrick(view);
  const waiting = view.phase === "play" ? view.seats[view.turn] : null;
  const cardOf = (id: string): Play | undefined => plays.find((p) => p.by === id);
  return (
    <div className="absolute inset-0" data-trick={winner ? "done" : "live"}>
      {(["top", "left", "right", "bottom"] as const).map((spot) => {
        const id = seats[spot];
        const play = cardOf(id);
        const won = winner === id;
        const turn = waiting === id && !play;
        // Won the last trick and the pile's still there: one more and they take it all.
        const hot = view.streak === id && view.pile.length > 0;
        return (
          <div key={spot}>
            {spot !== "bottom" && (
              <span
                className={`absolute z-10 flex max-w-[34%] items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-sm font-bold ${SPOTS[spot].tag} ${
                  turn ? "ring-2 ring-sun" : ""
                }`}
                data-tag={id}
              >
                <span className={`size-2.5 shrink-0 rounded-full ${seatColor(view.seats, id)}`} />
                <span className="truncate">{nameOf(id)}</span>
                {hot && (
                  <span role="img" aria-label="won the last trick">
                    🔥
                  </span>
                )}
              </span>
            )}
            <div className={`absolute h-[42%] ${SPOTS[spot].card}`} data-spot={spot}>
              {play ? (
                <BigCard
                  key={play.card}
                  card={play.card}
                  className={`h-full motion-safe:animate-card-in ${
                    winner ? (won ? "ring-4 ring-sun" : "opacity-60") : ""
                  } ${isTen(play.card) && !winner ? "ring-3 ring-sun/70" : ""}`}
                  style={{ "--from-y": SPOTS[spot].from } as CSSProperties}
                />
              ) : (
                <span
                  className={`block aspect-[5/7] h-full rounded-xl border-2 border-dashed ${
                    turn ? "border-sun motion-safe:animate-slot-glow" : "border-white/20"
                  }`}
                />
              )}
            </div>
          </div>
        );
      })}
      {winner && (
        <span
          className="absolute top-[44%] left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sun px-3 py-1 text-center font-display leading-tight font-black whitespace-nowrap text-night shadow-lg motion-safe:animate-banner-pop"
          data-trick-winner={winner}
        >
          {winner === me ? "You won it" : `${nameOf(winner)} won it`}
          {took > 0 && <span className="block text-sm">and takes the pile!</span>}
        </span>
      )}
      <Pile view={view} />
    </div>
  );
}

/** The centre pile: tricks nobody has taken yet, with any tens in them face up. */
function Pile({ view }: { view: MendiView }) {
  if (view.pileTricks === 0) return null;
  const tens = view.pile.filter(isTen);
  const n = view.pileTricks;
  return (
    <div
      role="img"
      className="absolute bottom-0 left-[2%] flex max-w-[36%] flex-col items-start gap-0.5"
      data-pile={n}
      aria-label={`Pile: ${n} trick${n > 1 ? "s" : ""}${
        tens.length ? `, with ${tens.length} ten${tens.length > 1 ? "s" : ""}` : ""
      }`}
    >
      <span className="text-xs font-bold tracking-wide text-white/85 uppercase">
        Pile · {n} trick{n > 1 ? "s" : ""}
      </span>
      <div className="flex flex-wrap items-end gap-1">
        <span className="relative h-8 w-6 shrink-0">
          {Array.from({ length: Math.min(3, n) }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a decorative stack.
              key={i}
              className="absolute inset-0"
              style={{ translate: `${i * 2}px ${-i * 2}px` }}
            >
              <CardBack className="size-full rounded-md shadow" />
            </span>
          ))}
        </span>
        {tens.map((t) => (
          <TenChip key={t} card={t} className="motion-safe:animate-card-in" />
        ))}
      </div>
    </div>
  );
}

/** The trump choice: suit buttons for the player after the dealer, a note for the rest. */
function TrumpChoice({ view, me, nameOf, canAct, onTrump, cursor }: TableProps) {
  const maker = trumpMaker(view);
  if (maker !== me) {
    return (
      <FeltNote title={`${nameOf(maker)} is choosing trumps`} note="from their first 5 cards" />
    );
  }
  return <TrumpPicker cards={view.cards} canAct={canAct} onTrump={onTrump} highlight={cursor} />;
}
