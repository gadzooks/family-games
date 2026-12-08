// The Badam Saat "How to play" walkthrough: one short card per rule, with tiny scripted
// demos built from the same pieces as the real table. No game state, no server.

import { type Card, cardPoints, makeCard, type Suit, suitOf } from "@fg/game-badam-saat";
import { useFrames } from "../../hooks/use-frames";
import { CardBack, CardFace, cardLabel, SuitIcon, suitText } from "../shared/cards";
import type { RuleStep } from "../types";

/** A miniature lane: the suit medallion and the run of ranks on the table. */
/** `run` is the [low, high] ranks on the table, or undefined while the suit is closed. */
function MiniLane({
  suit,
  run,
  glow = [],
}: {
  suit: Suit;
  run?: readonly [number, number];
  glow?: number[];
}) {
  const open = !!run;
  const [low, high] = run ?? [0, -1];
  return (
    <div className="felt flex items-center gap-1.5 rounded-xl p-2">
      <span
        className={`flex size-7 items-center justify-center rounded-full ${
          open ? "bg-paper ring-2 ring-sun/70 motion-safe:animate-suit-burst" : "bg-white/10"
        }`}
        key={String(open)}
      >
        <SuitIcon suit={suit} className={`size-5 ${open ? suitText(suit) : "text-white/30"}`} />
      </span>
      <div className="grid flex-1 grid-cols-13 gap-px">
        {Array.from({ length: 13 }, (_, i) => {
          const rank = i + 1;
          const card = makeCard(suit, rank);
          const on = open && rank >= low && rank <= high;
          return (
            <span
              key={rank}
              className={`flex h-7 items-center justify-center rounded text-[9px] font-black ${
                on
                  ? `bg-white motion-safe:animate-card-in ${suitText(suit)}`
                  : glow.includes(rank)
                    ? "text-white/80 ring-1 ring-sun motion-safe:animate-slot-glow"
                    : "text-white/20 ring-1 ring-white/10"
              }`}
            >
              {card.slice(1)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

const OPEN = [1200, 1800];
function OpenDemo() {
  const { frame } = useFrames(OPEN);
  return frame === 0 ? (
    <MiniLane suit="H" glow={[7]} />
  ) : (
    <MiniLane suit="H" run={[7, 7]} glow={[6, 8]} />
  );
}

const BUILD = [900, 900, 900, 900, 1600];
function BuildDemo() {
  const { frame } = useFrames(BUILD);
  const run = (
    [
      [7, 7],
      [7, 8],
      [6, 8],
      [6, 9],
      [5, 9],
    ] as const
  )[frame] ?? [7, 7];
  return <MiniLane suit="S" run={run} glow={[run[0] - 1, run[1] + 1]} />;
}

const CALL = [1400, 2200];
function CallDemo() {
  const { frame } = useFrames(CALL);
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="font-semibold">Ravi passed…</span>
        <CardFace card="D9" className="scale-75" />
        <span className="font-semibold">…then played 9♦</span>
      </div>
      {frame === 1 && (
        <span className="rotate-[-6deg] rounded-lg border-4 border-leaf bg-paper px-3 py-1 font-display text-lg font-black tracking-widest text-leaf motion-safe:animate-stamp">
          CAUGHT!
        </span>
      )}
    </div>
  );
}

const GIVE = [700, 700, 700, 1600];
function GiveDemo() {
  const { frame } = useFrames(GIVE);
  const gifts: Card[] = ["SK", "CQ", "HA"];
  return (
    <div className="flex items-center justify-center gap-1">
      {gifts.slice(0, frame).map((c) => (
        <CardFace key={c} card={c} className="motion-safe:animate-card-in" />
      ))}
      {frame < 3 && <CardBack className="h-[4.25rem] w-11 opacity-40" />}
    </div>
  );
}

function PointsDemo() {
  const cards: Card[] = ["SA", "D3", "H5", "C7", "S9", "DJ", "HK"];
  return (
    <div className="flex justify-center gap-1">
      {cards.map((c) => (
        <span key={c} className="flex flex-col items-center gap-0.5">
          <span
            className={`rounded-md bg-white px-1.5 py-1 font-display text-sm font-black ring-1 ring-ink/10 ${suitText(suitOf(c))}`}
          >
            {cardLabel(c)}
          </span>
          <span className="text-xs font-bold tabular-nums">{cardPoints(c)}</span>
        </span>
      ))}
    </div>
  );
}

export const badamRules: RuleStep[] = [
  {
    title: "Empty your hand",
    body: (
      <>
        The first to get rid of all their cards wins the round and scores 0. Everyone else scores
        what's left in their hand. Play as many rounds as you like; when you stop, the{" "}
        <strong>lowest total wins</strong>. With 3 players, one king or ace is secretly taken out
        each round.
      </>
    ),
  },
  {
    title: "7♥ starts",
    body: "Whoever holds the 7 of hearts plays it first. Any 7 opens its own suit after that.",
    Demo: OpenDemo,
  },
  {
    title: "Build up and down",
    body: "On your turn, play one card next to a suit's run — one lower or one higher — or pass. Double-tap a glowing card to play it.",
    Demo: BuildDemo,
  },
  {
    title: "Hold back… if you dare",
    body: (
      <>
        You may pass even when you could play. But if anyone spots it — say you passed and later
        played that very card — they can <strong>call you out</strong> by tapping it on the table
        (tap a pile to see every card in it). A wrong call costs nothing.
      </>
    ),
    Demo: CallDemo,
  },
  {
    title: "Caught? Take a card from everyone",
    body: "If the call is right, every other player picks a card from their hand to give you.",
    Demo: GiveDemo,
  },
  {
    title: "The ends cost the most",
    body: "Each card left costs how far it is from 7: a 7 costs nothing, a 6 or 8 costs 1, up to 6 for an ace or king. Tap 📋 Scores to see the score card.",
    Demo: PointsDemo,
  },
];
