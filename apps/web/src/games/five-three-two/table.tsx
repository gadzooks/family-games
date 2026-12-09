import { type FiveView, type Suit, suitOf, trumpMaker } from "@fg/game-five-three-two";
import { type CSSProperties, useEffect, useState } from "react";
import { CardBack, SuitIcon, seatColor, suitText } from "../shared/cards";
import { BigCard, FELT_H, FeltNote, TrumpBadge, TrumpPicker } from "../shared/felt";
import { isCut, seatsAround, tableTrick } from "./logic";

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
  /** What's picked with the keyboard: a suit, or `take:<i>` for a face-down card. */
  cursor?: string | null;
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

/** Where the left and right players' name tags sit. */
const TAGS = { left: "top-0 left-[5%]", right: "top-0 right-[5%]" } as const;

/** How far each card in the trick sits along from the one before, in card widths. */
const STEP = 0.55;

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

/**
 * The trick being played — or, between tricks, the one just won, with its winner. The cards
 * overlap in the order they were played, so the first (the suit to follow) is underneath
 * at the left; each one still shows its rank and suit, with its player's name below. A
 * trump played on another suit (a cut) flashes gold as it lands.
 */
function Trick({ view, me, nameOf }: TableProps) {
  const seats = seatsAround(view.seats, me);
  // The last trick of a round never sweeps: it waits for the player's tap (see index.tsx).
  const swept = useTrickSwept(view);
  const { plays, winner } = swept ? { plays: [], winner: null } : tableTrick(view);
  const waiting = view.phase === "play" ? view.seats[view.turn] : null;
  const n = view.seats.length;
  // The pile is as wide as n cards stepped along; each card's left edge in % of that.
  const span = 1 + STEP * (n - 1);
  const leftOf = (i: number) => `${((i * STEP) / span) * 100}%`;
  // A card slides in from its player's side of the table.
  const from = (id: string) =>
    id === seats.bottom
      ? ["0px", "70px"]
      : id === seats.left
        ? ["-70px", "-10px"]
        : ["70px", "-10px"];
  const next = !winner && waiting && plays.length < n ? plays.length : null;
  return (
    <div className="absolute inset-0" data-trick={winner ? "done" : "live"}>
      {(["left", "right"] as const).map((spot) => {
        const id = seats[spot];
        const turn = waiting === id && !plays.some((p) => p.by === id);
        return (
          <span
            key={spot}
            className={`absolute z-10 flex max-w-[40%] items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-sm font-bold ${TAGS[spot]} ${
              turn ? "ring-2 ring-sun" : ""
            }`}
          >
            <span className={`size-2.5 shrink-0 rounded-full ${seatColor(view.seats, id)}`} />
            <span className="truncate">{nameOf(id)}</span>
          </span>
        );
      })}
      <div className="absolute inset-x-0 top-[15%] bottom-0 flex justify-center">
        <div className="relative h-full" style={{ aspectRatio: `${(5 / 7) * span} / 1.2` }}>
          {plays.map((play, i) => {
            const won = winner === play.by;
            const cut = isCut(plays, i, view.trump);
            const [fx, fy] = from(play.by);
            return (
              <div
                key={play.card}
                className="absolute top-0 h-[80%]"
                style={{ left: leftOf(i), zIndex: i + 1, rotate: `${(i - (n - 1) / 2) * 4}deg` }}
                data-trick-card={i}
                data-cut={cut ? "" : undefined}
              >
                <BigCard
                  card={play.card}
                  className={`h-full motion-safe:animate-card-in ${
                    winner
                      ? won
                        ? "ring-4 ring-sun"
                        : "brightness-75"
                      : cut
                        ? "ring-3 ring-sun"
                        : ""
                  }`}
                  style={{ "--from-x": fx, "--from-y": fy } as CSSProperties}
                />
                {cut && <CutFlash trump={view.trump} />}
                <span
                  className={`absolute top-[calc(100%+0.3rem)] left-0 flex items-center gap-1 rounded-full bg-black/35 px-1.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                    i < plays.length - 1 ? "max-w-[55%]" : "max-w-[110%]"
                  }`}
                >
                  <span
                    className={`size-2 shrink-0 rounded-full ${seatColor(view.seats, play.by)}`}
                  />
                  <span className="truncate">{nameOf(play.by)}</span>
                </span>
                {i === 0 && (
                  <span className="absolute -top-3 left-1 z-10 flex items-center gap-0.5 rounded-full bg-white px-2 py-0.5 text-xs font-black text-ink shadow ring-1 ring-ink/15">
                    Led
                    <SuitIcon
                      suit={suitOf(play.card)}
                      className={`size-3 ${suitText(suitOf(play.card))}`}
                    />
                  </span>
                )}
              </div>
            );
          })}
          {next !== null && (
            <span
              className="absolute top-0 block aspect-[5/7] h-[80%] rounded-xl border-2 border-dashed border-sun motion-safe:animate-slot-glow"
              style={{ left: leftOf(next), zIndex: 0 }}
            />
          )}
        </div>
      </div>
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

/** A cut: gold rings pulse out from the card as it lands, and a "Cut!" tag pops up. */
function CutFlash({ trump }: { trump: Suit | null }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-1 rounded-2xl border-4 border-sun opacity-0 motion-safe:animate-cut-ring"
      />
      <span className="absolute -top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-sun px-2 py-0.5 font-display text-xs font-black whitespace-nowrap text-ink shadow-lg ring-2 ring-white motion-safe:animate-banner-pop motion-safe:[animation-delay:250ms]">
        ✂ Cut!
        {trump && <SuitIcon suit={trump} className={`size-3.5 ${suitText(trump)}`} />}
      </span>
    </>
  );
}

/** The trump choice: suit buttons for the 5-player, a waiting note for the others. */
function TrumpChoice({ view, me, nameOf, canAct, onTrump, cursor }: TableProps) {
  const maker = trumpMaker(view);
  if (maker !== me) {
    return (
      <FeltNote
        title={`${nameOf(maker)} is choosing trumps`}
        note="They must win 5 tricks this round"
      />
    );
  }
  return <TrumpPicker cards={view.hand} canAct={canAct} onTrump={onTrump} highlight={cursor} />;
}

/** A pull: the short player's cards face down, for the taker to pick one; then the give-back. */
function PullArea({ view, me, nameOf, canAct, onTake, cursor }: TableProps) {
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
                className={`absolute top-0 touch-manipulation rounded-lg transition hover:-translate-y-2 disabled:cursor-default disabled:hover:translate-y-0 ${
                  cursor === `take:${i}`
                    ? "-translate-y-2 outline-4 outline-offset-2 outline-sun"
                    : ""
                }`}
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
