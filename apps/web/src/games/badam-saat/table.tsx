import {
  type BadamView,
  type Card,
  isPlayable,
  type Lane,
  makeCard,
  RANK_LABELS,
  SUITS,
  type Suit,
  suitOf,
} from "@fg/game-badam-saat";
import type { CSSProperties } from "react";
import { CardBack, cardLabel, cardName, SUIT_NAMES, SuitIcon, seatColor, suitText } from "./cards";
import type { BadamEvent } from "./events";

const RANKS = Array.from({ length: 13 }, (_, i) => i + 1);

/** The green felt in the middle: one lane per suit, building out from its 7. */
export function Table({
  view,
  events,
  nameOf,
  callable,
  picked,
  onPick,
  mine,
  onSlot,
}: {
  view: BadamView;
  /** The latest change's events, to animate (empty once they've played). */
  events: BadamEvent[];
  nameOf(id: string): string;
  /** Can this played card be called on right now? */
  callable(card: Card): boolean;
  picked: Card | null;
  onPick(card: Card): void;
  /** Cards from my hand that fit right now: their glowing slots can be tapped to play them. */
  mine: Card[];
  onSlot(card: Card): void;
}) {
  const revealed = view.phase === "roundOver" || view.phase === "over";
  const removed = revealed ? view.lastRound?.removed : null;
  return (
    <section
      aria-label="Table"
      className="felt relative flex flex-col gap-1.5 rounded-[1.75rem] px-3 pt-3 pb-4 text-white"
    >
      <div className="flex items-center justify-between px-1 text-xs font-semibold text-white/75">
        <span>
          Round <strong className="text-white">{view.round}</strong> of {view.rounds}
        </span>
        {!view.lanes.H && <span className="text-sun">7♥ opens the round</span>}
        {(view.hasRemoved || removed) && (
          <span className="flex items-center gap-1.5" title="One king or ace is out this round">
            {removed ? "Out this round" : "1 card out"}
            {removed ? (
              <span
                className={`flex h-7 w-5 items-center justify-center rounded bg-white text-[10px] font-black motion-safe:animate-card-flip ${suitText(suitOf(removed))}`}
                data-removed={removed}
              >
                {cardLabel(removed)}
              </span>
            ) : (
              <CardBack className="h-7 w-5" />
            )}
          </span>
        )}
      </div>
      {SUITS.map((suit) => (
        <SuitLane
          key={suit}
          suit={suit}
          lane={view.lanes[suit]}
          view={view}
          events={events}
          nameOf={nameOf}
          callable={callable}
          picked={picked}
          onPick={onPick}
          mine={mine}
          onSlot={onSlot}
        />
      ))}
    </section>
  );
}

function SuitLane({
  suit,
  lane,
  view,
  events,
  nameOf,
  callable,
  picked,
  onPick,
  mine,
  onSlot,
}: {
  suit: Suit;
  lane: Lane | null;
  view: BadamView;
  events: BadamEvent[];
  nameOf(id: string): string;
  callable(card: Card): boolean;
  picked: Card | null;
  onPick(card: Card): void;
  mine: Card[];
  onSlot(card: Card): void;
}) {
  const opened = events.some((e) => e.type === "open" && e.suit === suit);
  const completed = events.some((e) => e.type === "complete" && e.suit === suit);
  const live = view.phase === "play" || view.phase === "give";
  return (
    <div
      className="relative flex items-center gap-2 overflow-hidden rounded-xl bg-black/10 p-1"
      data-lane={suit}
    >
      <Emblem suit={suit} open={!!lane} burst={opened} />
      <div className="grid flex-1 grid-cols-13 gap-px">
        {RANKS.map((rank) => {
          const card = makeCard(suit, rank);
          const by = view.playedBy[card];
          const onTable = !!lane && rank >= lane.low && rank <= lane.high;
          if (!onTable || !by) {
            const next = live && isPlayable(view.lanes, card);
            if (mine.includes(card)) {
              return (
                <button
                  type="button"
                  key={rank}
                  aria-label={`Play ${cardName(card)}`}
                  onClick={() => onSlot(card)}
                  className="flex h-9 touch-manipulation items-center justify-center rounded-[5px] bg-sun/40 text-[10px] font-black text-white ring-2 ring-sun motion-safe:animate-slot-glow"
                  data-slot={card}
                >
                  {RANK_LABELS[rank]}
                </button>
              );
            }
            return (
              <span
                key={rank}
                className={`flex h-9 items-center justify-center rounded-[5px] text-[10px] font-bold ${
                  next
                    ? "bg-white/15 text-white/80 ring-1 ring-sun/70 motion-safe:animate-slot-glow"
                    : "text-white/20 ring-1 ring-white/10"
                }`}
              >
                {RANK_LABELS[rank]}
              </span>
            );
          }
          return (
            <PlayedCard
              key={rank}
              card={card}
              by={by}
              view={view}
              events={events}
              nameOf={nameOf}
              callable={callable(card)}
              picked={picked === card}
              onPick={() => onPick(card)}
            />
          );
        })}
      </div>
      {completed && (
        <span className="gold-sweep pointer-events-none absolute inset-0 motion-safe:animate-gold-sweep" />
      )}
    </div>
  );
}

/** A card on the table, with a dot in the colour of whoever played it. */
function PlayedCard({
  card,
  by,
  view,
  events,
  nameOf,
  callable,
  picked,
  onPick,
}: {
  card: Card;
  by: string;
  view: BadamView;
  events: BadamEvent[];
  nameOf(id: string): string;
  callable: boolean;
  picked: boolean;
  onPick(): void;
}) {
  const fresh = events.find((e) => e.type === "play" && e.card === card);
  // My cards come up from my hand below; everyone else's drop in from the seats above.
  const style = {
    "--from-y": fresh && fresh.type === "play" && fresh.by === view.me ? "70px" : "-70px",
  } as CSSProperties;
  const call = [...view.log]
    .reverse()
    .find((e) => e.t === "call" && e.card === card && e.target === by);
  const verdict = call?.t === "call" ? (call.correct ? "✓" : "✗") : null;
  const label = `${cardName(card)}, played by ${nameOf(by)}${
    verdict ? (verdict === "✓" ? ", called correctly" : ", called wrongly") : ""
  }${callable ? " — tap to call" : ""}`;
  const face = (
    <>
      <span
        className={`font-display text-[11px] leading-none font-black ${suitText(suitOf(card))}`}
      >
        {card.slice(1)}
      </span>
      <span className={`size-1.5 rounded-full ${seatColor(view.seats, by)}`} />
      {verdict && (
        <span
          className={`absolute -top-1 -right-1 flex size-3 items-center justify-center rounded-full text-[8px] font-black text-white ${
            verdict === "✓" ? "bg-leaf" : "bg-berry"
          }`}
        >
          {verdict}
        </span>
      )}
    </>
  );
  const look = `relative flex h-9 flex-col items-center justify-evenly rounded-[5px] bg-white shadow-sm ${
    fresh ? "motion-safe:animate-card-in" : ""
  } ${picked ? "z-10 -translate-y-1 ring-2 ring-sun" : ""}`;
  return callable ? (
    <button
      type="button"
      aria-label={label}
      aria-pressed={picked}
      onClick={onPick}
      className={`${look} transition hover:-translate-y-0.5`}
      style={style}
      data-card={card}
    >
      {face}
    </button>
  ) : (
    <span role="img" aria-label={label} className={look} style={style} data-card={card}>
      {face}
    </span>
  );
}

/** The suit medallion at the start of a lane: dim and locked until its 7 opens it. */
function Emblem({ suit, open, burst }: { suit: Suit; open: boolean; burst: boolean }) {
  return (
    <span
      className={`relative flex size-9 shrink-0 items-center justify-center rounded-full ${
        open ? "bg-paper shadow-md ring-2 ring-sun/70" : "bg-white/10 ring-1 ring-white/15"
      } ${burst ? "motion-safe:animate-suit-burst" : ""}`}
      title={`${SUIT_NAMES[suit]}${open ? "" : " — waiting for its 7"}`}
    >
      <SuitIcon suit={suit} className={`size-6 ${open ? suitText(suit) : "text-white/30"}`} />
      {!open && (
        <span className="absolute -right-0.5 -bottom-0.5 text-[10px]" aria-hidden="true">
          🔒
        </span>
      )}
      {burst && <PipBurst suit={suit} />}
    </span>
  );
}

const BURST_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/** Eight little suit pips flying out of a freshly opened emblem. */
function PipBurst({ suit }: { suit: Suit }) {
  return (
    <span className="pointer-events-none absolute inset-0 motion-reduce:hidden" aria-hidden="true">
      {BURST_ANGLES.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const style = {
          "--dx": `${Math.cos(rad) * 34}px`,
          "--dy": `${Math.sin(rad) * 34}px`,
        } as CSSProperties;
        return (
          <span
            key={deg}
            className="absolute top-1/2 left-1/2 -mt-1.5 -ml-1.5 text-sun animate-pip-burst"
            style={style}
          >
            <SuitIcon suit={suit} className="size-3" />
          </span>
        );
      })}
    </span>
  );
}
