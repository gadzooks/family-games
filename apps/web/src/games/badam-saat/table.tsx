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
import { type CSSProperties, useState } from "react";
import {
  CardBack,
  cardLabel,
  cardName,
  SUIT_NAMES,
  SuitIcon,
  seatColor,
  suitText,
} from "../shared/cards";
import type { BadamEvent } from "./events";

const RANKS = Array.from({ length: 13 }, (_, i) => i + 1);

/**
 * One size for every big card on the table. The height is the smallest of: five across the
 * screen width, a quarter of what's left of the screen height once the header, action bar,
 * hand and dock have their share (so table and hand fit on one phone screen), and 5.6rem.
 */
const BIG = "h-[min(19.6vw,calc(25dvh-6.9rem),5.6rem)] min-h-11 aspect-[5/7] shrink-0";

interface TableProps {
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
}

/**
 * The green felt in the middle: one row per suit. Each row shows its 7 on its own, the
 * cards below 7 stacked on the left and the cards above stacked on the right, so only the
 * end cards show in full and they can be big. Tapping a stack opens the whole suit so a
 * buried card can still be called.
 */
export function Table(props: TableProps) {
  const { view } = props;
  const [opened, setOpened] = useState<Suit | null>(null);
  const revealed = view.phase === "roundOver" || view.phase === "over";
  const removed = revealed ? view.lastRound?.removed : null;
  return (
    <section
      aria-label="Table"
      className="felt relative flex flex-col gap-1 rounded-[1.5rem] px-1.5 pt-1.5 pb-2 text-white"
    >
      <div className="flex items-center justify-between px-2 text-xs font-semibold text-white/80">
        <span>
          Round <strong className="text-white">{view.round}</strong>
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
      {SUITS.map((suit) =>
        opened === suit && view.lanes[suit] ? (
          <LaneDetail key={suit} suit={suit} {...props} onClose={() => setOpened(null)} />
        ) : (
          <SuitLane key={suit} suit={suit} {...props} onOpen={() => setOpened(suit)} />
        ),
      )}
    </section>
  );
}

/** A suit as three piles: low stack, the 7, high stack — with the next slot glowing either side. */
function SuitLane({
  suit,
  view,
  events,
  nameOf,
  callable,
  picked,
  onPick,
  mine,
  onSlot,
  onOpen,
}: TableProps & { suit: Suit; onOpen(): void }) {
  const lane = view.lanes[suit];
  const opened = events.some((e) => e.type === "open" && e.suit === suit);
  const completed = events.some((e) => e.type === "complete" && e.suit === suit);
  const live = view.phase === "play" || view.phase === "give";
  const slot = (rank: number) => {
    if (rank < 1 || rank > 13) return <span className={BIG} />;
    const card = makeCard(suit, rank);
    return (
      <Slot
        card={card}
        glow={live && isPlayable(view.lanes, card)}
        mine={mine.includes(card)}
        onTap={() => onSlot(card)}
      />
    );
  };
  // Cards from the 7 outward on each side; the last one is on top of its stack.
  const low = lane ? RANKS.filter((r) => r >= lane.low && r < 7).reverse() : [];
  const high = lane ? RANKS.filter((r) => r > 7 && r <= lane.high) : [];
  const seven = makeCard(suit, 7);
  const sevenBy = view.playedBy[seven];
  return (
    <div
      className="relative flex items-center justify-center gap-1.5 overflow-hidden rounded-2xl bg-black/10 px-1 py-1"
      data-lane={suit}
    >
      {lane ? slot(lane.low - 1) : <span className={BIG} />}
      <Stack
        suit={suit}
        ranks={low}
        side="low"
        view={view}
        events={events}
        nameOf={nameOf}
        onOpen={onOpen}
      />
      {lane && sevenBy ? (
        <span className="relative">
          <PlayedCard
            card={seven}
            by={sevenBy}
            view={view}
            events={events}
            nameOf={nameOf}
            callable={callable(seven)}
            picked={picked === seven}
            onTap={() => onPick(seven)}
            big
          />
          {opened && <PipBurst suit={suit} />}
        </span>
      ) : mine.includes(seven) || (live && isPlayable(view.lanes, seven)) ? (
        slot(7)
      ) : (
        <Locked suit={suit} />
      )}
      <Stack
        suit={suit}
        ranks={high}
        side="high"
        view={view}
        events={events}
        nameOf={nameOf}
        onOpen={onOpen}
      />
      {lane ? slot(lane.high + 1) : <span className={BIG} />}
      {completed && (
        <span className="gold-sweep pointer-events-none absolute inset-0 motion-safe:animate-gold-sweep" />
      )}
    </div>
  );
}

/** Edges of the cards beneath a stack's top card, peeking out towards the 7. */
const EDGE_PX = 4;
const MAX_EDGES = 3;

function Stack({
  suit,
  ranks,
  side,
  view,
  events,
  nameOf,
  onOpen,
}: {
  suit: Suit;
  /** From the 7 outward; the last one is on top. */
  ranks: number[];
  side: "low" | "high";
  view: BadamView;
  events: BadamEvent[];
  nameOf(id: string): string;
  onOpen(): void;
}) {
  const top = ranks.at(-1);
  const edges = Math.min(ranks.length - 1, MAX_EDGES);
  // Room for the edges on the side facing the 7, so the lanes line up whatever their size.
  const gap = { [side === "low" ? "marginRight" : "marginLeft"]: MAX_EDGES * EDGE_PX };
  if (top === undefined) return <span className={BIG} style={gap} />;
  const card = makeCard(suit, top);
  const by = view.playedBy[card] ?? "";
  const toward = side === "low" ? 1 : -1;
  const label = `${SUIT_NAMES[suit]} ${side === "low" ? "below" : "above"} 7: ${ranks
    .map((r) => RANK_LABELS[r])
    .join(", ")}. Top card played by ${nameOf(by)}. Tap to see them all.`;
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className="relative touch-manipulation"
      style={gap}
      data-stack={`${suit}-${side}`}
    >
      {Array.from({ length: edges }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: identical card edges.
          key={i}
          aria-hidden="true"
          className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-ink/15"
          style={{ transform: `translateX(${toward * EDGE_PX * (edges - i)}px)` }}
        />
      ))}
      <PlayedCard card={card} by={by} view={view} events={events} nameOf={nameOf} big />
    </button>
  );
}

/** Where the next card of a suit goes. Glows if it can go down now; tappable if it's yours. */
function Slot({
  card,
  glow,
  mine,
  onTap,
}: {
  card: Card;
  glow: boolean;
  mine: boolean;
  onTap(): void;
}) {
  const face = (
    <>
      <span className="font-display text-lg leading-none font-black">{card.slice(1)}</span>
      <SuitIcon suit={suitOf(card)} className="size-4" />
    </>
  );
  const base = `${BIG} flex flex-col items-center justify-center gap-1 rounded-lg`;
  if (mine) {
    return (
      <button
        type="button"
        aria-label={`Play ${cardName(card)}`}
        onClick={onTap}
        className={`${base} touch-manipulation bg-sun/45 text-white ring-3 ring-sun motion-safe:animate-slot-glow`}
        data-slot={card}
      >
        {face}
      </button>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${base} border-2 border-dashed ${
        glow
          ? "border-sun/70 text-white/70 motion-safe:animate-slot-glow"
          : "border-white/15 text-white/20"
      }`}
    >
      {face}
    </span>
  );
}

/** A suit whose 7 isn't down yet: its emblem, dimmed, with a padlock. */
function Locked({ suit }: { suit: Suit }) {
  return (
    <span
      className={`${BIG} relative flex items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15`}
      title={`${SUIT_NAMES[suit]} — waiting for its 7`}
    >
      <SuitIcon suit={suit} className="size-8 text-white/30" />
      <span className="absolute right-1 bottom-1 text-xs" aria-hidden="true">
        🔒
      </span>
    </span>
  );
}

/** A whole suit, small, one card per rank — opened from a stack to call a buried card. */
function LaneDetail({
  suit,
  view,
  events,
  nameOf,
  callable,
  picked,
  onPick,
  onClose,
}: TableProps & { suit: Suit; onClose(): void }) {
  const lane = view.lanes[suit] as Lane;
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-black/25 p-1.5" data-lane={suit}>
      <div className="flex items-center justify-between px-1 text-xs font-semibold text-white/80">
        <span>Tap a card to call whoever played it</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-white/15 px-3 py-1 font-bold text-white"
        >
          Close ✕
        </button>
      </div>
      <div className="grid grid-cols-13 gap-px">
        {RANKS.map((rank) => {
          const card = makeCard(suit, rank);
          const by = view.playedBy[card];
          if (rank < lane.low || rank > lane.high || !by) {
            return (
              <span
                key={rank}
                className="flex h-11 items-center justify-center rounded-[5px] text-[10px] font-bold text-white/20 ring-1 ring-white/10"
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
              onTap={() => onPick(card)}
            />
          );
        })}
      </div>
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
  callable = false,
  picked = false,
  onTap,
  big = false,
}: {
  card: Card;
  by: string;
  view: BadamView;
  events: BadamEvent[];
  nameOf(id: string): string;
  callable?: boolean;
  picked?: boolean;
  onTap?(): void;
  big?: boolean;
}) {
  const fresh = events.find((e) => e.type === "play" && e.card === card);
  // My cards come up from my hand below; everyone else's drop in from above.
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
  const suit = suitOf(card);
  const face = big ? (
    <>
      <span className="font-display text-[min(1.5rem,5.5vw)] leading-none font-black">
        {card.slice(1)}
      </span>
      <SuitIcon suit={suit} className="size-[min(1.25rem,4.5vw)]" />
      <span
        className={`absolute bottom-1 left-1 size-2.5 rounded-full ring-1 ring-white ${seatColor(view.seats, by)}`}
      />
    </>
  ) : (
    <>
      <span className="font-display text-[11px] leading-none font-black">{card.slice(1)}</span>
      <span className={`size-1.5 rounded-full ${seatColor(view.seats, by)}`} />
    </>
  );
  const look = `relative flex flex-col items-center bg-white shadow-md ${suitText(suit)} ${
    big ? `${BIG} justify-center gap-1 rounded-lg` : "h-11 justify-evenly rounded-[5px]"
  } ${fresh ? "motion-safe:animate-card-in" : ""} ${picked ? "z-10 -translate-y-1 ring-3 ring-sun" : ""}`;
  const badge = verdict && (
    <span
      className={`absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full text-[9px] font-black text-white ${
        verdict === "✓" ? "bg-leaf" : "bg-berry"
      }`}
    >
      {verdict}
    </span>
  );
  return callable && onTap ? (
    <button
      type="button"
      aria-label={label}
      aria-pressed={picked}
      onClick={onTap}
      className={`${look} touch-manipulation transition hover:-translate-y-0.5`}
      style={style}
      data-card={card}
    >
      {face}
      {badge}
    </button>
  ) : (
    <span role="img" aria-label={label} className={look} style={style} data-card={card}>
      {face}
      {badge}
    </span>
  );
}

const BURST_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/** Eight little suit pips flying out of a freshly opened 7. */
function PipBurst({ suit }: { suit: Suit }) {
  return (
    <span className="pointer-events-none absolute inset-0 motion-reduce:hidden" aria-hidden="true">
      {BURST_ANGLES.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const style = {
          "--dx": `${Math.cos(rad) * 40}px`,
          "--dy": `${Math.sin(rad) * 40}px`,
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
