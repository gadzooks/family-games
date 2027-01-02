import {
  type FiveView,
  type Suit,
  suggestTrump,
  suitOf,
  trumpMaker,
} from "@fg/game-five-three-two";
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
  /** The suit tapped while choosing trumps, waiting for "Yes" (see `TrumpPicker`). */
  trumpPick?: Suit | null;
  onPickTrump?(suit: Suit | null): void;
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
      className={`felt relative isolate flex shrink-0 flex-col rounded-[1.5rem] p-2 text-white ${FELT_H}`}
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

/**
 * The trick's layout, in fractions of the pile box. Cards are CARD_H of its height and
 * CARD_W of its width (5:7 cards); the side cards overlap yours by about a quarter of a card.
 */
const CARD_H = 0.74;
const PILE_ASPECT = 1.3;
const CARD_W = (CARD_H * 5) / 7 / PILE_ASPECT;

interface Spot {
  x: number;
  y: number;
  rotate: number;
  /** Where the card slides in from (its player's side). */
  from: [string, string];
  /** Where its name chip sits: under the edge no other card covers. */
  chip: string;
}

const SPOTS: Record<"left" | "right" | "bottom", Spot> = {
  left: { x: 0, y: 0, rotate: -7, from: ["-70px", "-10px"], chip: "left-0 max-w-[74%]" },
  right: { x: 1 - CARD_W, y: 0, rotate: 7, from: ["70px", "-10px"], chip: "right-0 max-w-[74%]" },
  bottom: {
    x: (1 - CARD_W) / 2,
    y: 1 - CARD_H,
    rotate: 0,
    from: ["0px", "70px"],
    chip: "left-1/2 max-w-[110%] -translate-x-1/2",
  },
};

/** How long a won trick stays on the felt before it's swept away for the next lead. */
const TRICK_SHOW_MS = 4500;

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
 * The trick being played — or, between tricks, the one just won, with its winner. Each card
 * sits toward the player who played it (left player up-left, right player up-right, you
 * below in the middle), overlapping in the order they were played so the first one — the
 * suit to follow — is underneath (named in the "Led" pill in the corner). A trump played on another suit (a cut)
 * flashes gold as it lands.
 */
function Trick({ view, me, nameOf }: TableProps) {
  const seats = seatsAround(view.seats, me);
  // The last trick of a round never sweeps: it waits for the player's tap (see index.tsx).
  const swept = useTrickSwept(view);
  const { plays, winner } = swept ? { plays: [], winner: null } : tableTrick(view);
  const waiting = view.phase === "play" ? view.seats[view.turn] : null;
  const spotOf = (id: string): Spot =>
    id === seats.left ? SPOTS.left : id === seats.right ? SPOTS.right : SPOTS.bottom;
  const box = (spot: Spot): CSSProperties => ({
    left: `${spot.x * 100}%`,
    top: `${spot.y * 100}%`,
    width: `${CARD_W * 100}%`,
    height: `${CARD_H * 100}%`,
  });
  const lead = plays[0];
  const slotFor = !winner && waiting && !plays.some((p) => p.by === waiting) ? waiting : null;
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
      <div className="absolute inset-x-0 top-[19%] bottom-7 flex justify-center">
        <div className="relative h-full" style={{ aspectRatio: `${PILE_ASPECT} / 1` }}>
          {slotFor && (
            <span
              className="absolute block rounded-xl border-2 border-dashed border-sun motion-safe:animate-slot-glow"
              style={{ ...box(spotOf(slotFor)), rotate: `${spotOf(slotFor).rotate}deg`, zIndex: 0 }}
            />
          )}
          {plays.map((play, i) => {
            const spot = spotOf(play.by);
            const won = winner === play.by;
            const cut = isCut(plays, i, view.trump);
            return (
              <div
                key={play.card}
                className="absolute"
                style={{ ...box(spot), zIndex: i + 1, rotate: `${spot.rotate}deg` }}
                data-trick-card={i}
                data-trick-by={play.by}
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
                  style={{ "--from-x": spot.from[0], "--from-y": spot.from[1] } as CSSProperties}
                />
                {cut && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-1 rounded-2xl border-4 border-sun opacity-0 motion-safe:animate-cut-ring"
                  />
                )}
                {/* The name sits under the card's outer edge, which no other card covers. */}
                <span
                  className={`absolute top-[calc(100%+0.3rem)] flex items-center gap-1 rounded-full bg-black/35 px-1.5 py-0.5 text-xs font-bold whitespace-nowrap ${spot.chip}`}
                >
                  <span
                    className={`size-2 shrink-0 rounded-full ${seatColor(view.seats, play.by)}`}
                  />
                  <span className="truncate">{play.by === me ? "You" : nameOf(play.by)}</span>
                </span>
              </div>
            );
          })}
          {/* "Cut!" rides above every card, so a later card can't hide it. */}
          {plays.map((play, i) => {
            if (!isCut(plays, i, view.trump)) return null;
            return (
              <div
                key={`tag-${play.card}`}
                className="pointer-events-none absolute z-30"
                style={box(spotOf(play.by))}
              >
                <CutTag trump={view.trump} />
              </div>
            );
          })}
        </div>
      </div>
      {/* The suit to follow, in the felt's empty corner: on a card it hid ranks. */}
      {lead && (
        <span
          data-led=""
          className="absolute bottom-1.5 left-3 z-30 flex max-w-[38%] items-center gap-1 rounded-full keep-light bg-white px-2 py-0.5 text-xs font-black text-ink shadow ring-1 ring-ink/15"
        >
          Led
          <SuitIcon suit={suitOf(lead.card)} className={`size-3 ${suitText(suitOf(lead.card))}`} />
          <span className="truncate font-bold text-ink/60">
            {lead.by === me ? "You" : nameOf(lead.by)}
          </span>
        </span>
      )}
      {winner && (
        <span
          className={`absolute -top-2.5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1 font-display text-lg font-black whitespace-nowrap shadow-xl ring-4 motion-safe:animate-banner-pop ${
            winner === me
              ? "keep-light bg-sun text-ink ring-white"
              : "keep-light bg-white text-ink ring-sun"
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

/** A cut: a "Cut!" tag with the trump suit pops up over the card. */
function CutTag({ trump }: { trump: Suit | null }) {
  return (
    <span className="absolute -top-3 right-1 flex items-center gap-0.5 rounded-full bg-sun px-2 py-0.5 font-display text-xs font-black whitespace-nowrap text-night shadow-lg ring-2 ring-white motion-safe:animate-banner-pop motion-safe:[animation-delay:250ms]">
      ✂ Cut!
      {trump && <SuitIcon suit={trump} className={`size-3.5 ${suitText(trump)}`} />}
    </span>
  );
}

/** The trump choice: suit buttons for the 5-player, a waiting note for the others. */
function TrumpChoice({
  view,
  me,
  nameOf,
  canAct,
  onTrump,
  cursor,
  trumpPick,
  onPickTrump,
}: TableProps) {
  const maker = trumpMaker(view);
  if (maker !== me) {
    return (
      <FeltNote
        title={`${nameOf(maker)} is choosing trumps`}
        note="They must win 5 tricks this round"
      />
    );
  }
  return (
    <TrumpPicker
      cards={view.hand}
      canAct={canAct}
      onTrump={onTrump}
      highlight={cursor}
      picked={trumpPick}
      onPick={onPickTrump}
      suggested={suggestTrump(view.hand)}
    />
  );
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
