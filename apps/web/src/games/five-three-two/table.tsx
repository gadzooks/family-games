import { type FiveView, type Play, type Suit, trumpMaker } from "@fg/game-five-three-two";
import { type CSSProperties, useEffect, useState } from "react";
import { CardBack, seatColor } from "../shared/cards";
import { BigCard, FELT_H, FeltNote, TrumpBadge, TrumpPicker } from "../shared/felt";
import { seatsAround, tableTrick } from "./logic";

/** Face-down card width in a pull. */
const FACE_DOWN_W = "5rem";

interface TableProps {
  view: FiveView;
  /** Whose seat is at the bottom (us, normally). */
  me: string;
  nameOf(id: string): string;
  canAct: boolean;
  onTrump(suit: Suit): void;
  onTake(index: number): void;
}

/**
 * The green felt: the trick in the middle, each card laid toward the player who played it,
 * and a big trump badge in the corner. During the trump choice it holds the four suit
 * buttons, and during a pull the face-down cards to take from.
 */
export function Table(props: TableProps) {
  const { view } = props;
  return (
    <section
      aria-label="Table"
      className={`felt relative flex shrink-0 flex-col rounded-[1.5rem] p-2 text-white ${FELT_H}`}
    >
      <div className="flex items-start justify-between px-2 pt-1">
        <span className="text-sm font-semibold text-white/80">
          Round <strong className="text-white">{view.round}</strong>
        </span>
        <TrumpBadge trump={view.trump} />
      </div>
      <div className="relative min-h-0 flex-1">
        {view.phase === "trump" ? (
          <TrumpChoice {...props} />
        ) : view.phase === "pull" ? (
          <PullArea {...props} />
        ) : (
          <Trick {...props} />
        )}
      </div>
    </section>
  );
}

/** Where a seat's card lands, and where it slides in from. */
const SPOTS = {
  left: { card: "top-[16%] left-[5%] -rotate-6", tag: "top-0 left-[5%]", from: "-40px" },
  right: { card: "top-[16%] right-[5%] rotate-6", tag: "top-0 right-[5%]", from: "-40px" },
  bottom: { card: "bottom-[2%] left-1/2 -translate-x-1/2", tag: "", from: "70px" },
} as const;

/** How long a won trick stays on the felt before it's swept away for the next lead. */
export const TRICK_SHOW_MS = 4500;

/**
 * True once the trick just won (identified by the log length) has been on show for
 * TRICK_SHOW_MS. Clearing it then makes an empty felt — and whose lead it is — obvious.
 */
function useTrickSwept(view: FiveView): boolean {
  const key = `${view.round}:${view.log.length}`;
  const [swept, setSwept] = useState<string | null>(null);
  const showing = view.phase === "play" && tableTrick(view).winner !== null;
  useEffect(() => {
    if (!showing) return;
    const t = setTimeout(() => setSwept(key), TRICK_SHOW_MS);
    return () => clearTimeout(t);
  }, [showing, key]);
  return showing && swept === key;
}

/** The trick being played — or, between tricks, the one just won, with its winner. */
function Trick({ view, me, nameOf }: TableProps) {
  const seats = seatsAround(view.seats, me);
  // The last trick of a round never sweeps: it waits for the player's tap (see index.tsx).
  const swept = useTrickSwept(view);
  const { plays, winner } = swept ? { plays: [], winner: null } : tableTrick(view);
  const waiting = view.phase === "play" ? view.seats[view.turn] : null;
  const cardOf = (id: string): Play | undefined => plays.find((p) => p.by === id);
  return (
    <div className="absolute inset-0" data-trick={winner ? "done" : "live"}>
      {(["left", "right", "bottom"] as const).map((spot) => {
        const id = seats[spot];
        const play = cardOf(id);
        const won = winner === id;
        const turn = waiting === id && !play;
        return (
          <div key={spot}>
            {spot !== "bottom" && (
              <span
                className={`absolute z-10 flex max-w-[40%] items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-sm font-bold ${SPOTS[spot].tag} ${
                  turn ? "ring-2 ring-sun" : ""
                }`}
              >
                <span className={`size-2.5 shrink-0 rounded-full ${seatColor(view.seats, id)}`} />
                <span className="truncate">{nameOf(id)}</span>
              </span>
            )}
            <div className={`absolute h-[58%] ${SPOTS[spot].card}`} data-spot={spot}>
              {play ? (
                <BigCard
                  key={play.card}
                  card={play.card}
                  className={`h-full motion-safe:animate-card-in ${
                    winner ? (won ? "ring-4 ring-sun" : "opacity-60") : ""
                  }`}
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
          className={`absolute -top-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1 font-display text-lg font-black whitespace-nowrap shadow-xl ring-4 motion-safe:animate-banner-pop ${
            winner === me ? "bg-sun text-ink ring-white" : "bg-white text-ink ring-sun"
          }`}
          data-trick-winner={winner}
        >
          <span className={`size-4 shrink-0 rounded-full ${seatColor(view.seats, winner)}`} />
          {winner === me ? "🏆 You won the trick!" : `${nameOf(winner)} won the trick`}
        </span>
      )}
    </div>
  );
}

/** The trump choice: suit buttons for the 5-player, a waiting note for the others. */
function TrumpChoice({ view, me, nameOf, canAct, onTrump }: TableProps) {
  const maker = trumpMaker(view);
  if (maker !== me) {
    return (
      <FeltNote
        title={`${nameOf(maker)} is choosing trumps`}
        note="They must win 5 tricks this round"
      />
    );
  }
  return <TrumpPicker cards={view.hand} canAct={canAct} onTrump={onTrump} />;
}

/** A pull: the short player's cards face down, for the taker to pick one; then the give-back. */
function PullArea({ view, me, nameOf, canAct, onTake }: TableProps) {
  const pull = view.pull;
  if (!pull) return null;
  const mine = pull.taker === me;
  const from = pull.victim === me ? "your" : `${nameOf(pull.victim)}'s`;
  if (pull.stage === "take") {
    const n = pull.cardsDown;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-center font-display text-lg font-black">
          {mine
            ? `Tap one of ${from} cards`
            : `${nameOf(pull.taker)} is taking one of ${from} cards`}
        </p>
        <div
          className="relative w-full"
          style={{ height: `calc(${FACE_DOWN_W} * 1.4)` }}
          data-face-down=""
        >
          {Array.from({ length: n }, (_, i) => {
            const k = i - (n - 1) / 2;
            // Spread across the felt: each card steps along by what fits, at most most of a card.
            const step = `min(2.6rem, calc((100% - ${FACE_DOWN_W}) / ${Math.max(1, n - 1)}))`;
            return (
              <button
                type="button"
                // biome-ignore lint/suspicious/noArrayIndexKey: face-down cards are positional.
                key={i}
                disabled={!mine || !canAct}
                onClick={() => onTake(i)}
                aria-label={`Face-down card ${i + 1}`}
                className="absolute top-0 touch-manipulation transition hover:-translate-y-2 disabled:cursor-default disabled:hover:translate-y-0"
                style={{
                  width: FACE_DOWN_W,
                  left: `calc(50% + ${k} * ${step} - ${FACE_DOWN_W} / 2)`,
                  rotate: `${k * 1.5}deg`,
                  transformOrigin: "50% 100%",
                }}
              >
                <CardBack
                  className={`aspect-[5/7] rounded-xl shadow-md ${
                    mine ? "ring-2 ring-sun motion-safe:animate-slot-glow" : ""
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  const to = pull.victim === me ? "you" : nameOf(pull.victim);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <p className="text-center font-display text-lg font-black">
        {mine
          ? `You took this — now give ${to} one back`
          : `${nameOf(pull.taker)} took ${pull.victim === me ? "this" : "a card"} — one is coming back`}
      </p>
      <div className="h-[55%]">
        {pull.taken ? (
          <BigCard card={pull.taken} className="h-full motion-safe:animate-card-flip" />
        ) : (
          <CardBack className="aspect-[5/7] h-full rounded-xl shadow-md" />
        )}
      </div>
    </div>
  );
}
