// The Mendicot "How to play" walkthrough: one short card per rule, with tiny looping demos
// built from the same card faces as the real table. No game state, no server.

import { useFrames } from "../../hooks/use-frames";
import { type Card, CardBack, CardFace } from "../shared/cards";
import type { RuleStep } from "../types";
import { TenChip } from "./table";

const DISC: Record<string, string> = {
  You: "bg-lake",
  Ravi: "bg-berry",
  Asha: "bg-leaf",
  Kiran: "bg-sun",
};

function Disc({ name, ring = false }: { name: string; ring?: boolean }) {
  return (
    <span className="flex flex-col items-center gap-0.5">
      <span
        className={`flex size-10 items-center justify-center rounded-full font-display text-xs font-black text-white ${DISC[name]} ${
          ring ? "ring-3 ring-sun" : ""
        }`}
      >
        {name === "You" ? "You" : name[0]}
      </span>
      <span className="text-xs font-semibold">{name}</span>
    </span>
  );
}

/** You and your partner across the table; turns go round to the right. */
const TEAMS = [900, 900, 900, 900];
function TeamsDemo() {
  const { frame } = useFrames(TEAMS);
  const order = ["You", "Ravi", "Asha", "Kiran"];
  const on = order[frame];
  return (
    <div className="grid grid-cols-3 grid-rows-3 place-items-center gap-1">
      <span className="col-start-2 row-start-1">
        <Disc name="Asha" ring={on === "Asha"} />
      </span>
      <span className="col-start-1 row-start-2">
        <Disc name="Kiran" ring={on === "Kiran"} />
      </span>
      <span className="col-start-2 row-start-2 rounded-full bg-lake/15 px-2 py-0.5 text-xs font-bold text-lake">
        You + Asha
      </span>
      <span className="col-start-3 row-start-2">
        <Disc name="Ravi" ring={on === "Ravi"} />
      </span>
      <span className="col-start-2 row-start-3">
        <Disc name="You" ring={on === "You"} />
      </span>
    </div>
  );
}

const TRICK = [800, 800, 800, 800, 2000];
/** Hearts led; Asha (partner) wins with the ace; you drop your 10♥ on it. */
function TrickDemo() {
  const { frame } = useFrames(TRICK);
  const plays: [string, Card][] = [
    ["Kiran", "H4"],
    ["You", "H10"],
    ["Ravi", "H9"],
    ["Asha", "HA"],
  ];
  return (
    <div className="flex justify-center gap-1.5">
      {plays.map(([name, card], i) => (
        <span key={name} className="flex flex-col items-center gap-1">
          {i < frame ? (
            <CardFace
              card={card}
              className={`motion-safe:animate-card-in ${frame === 4 && name === "Asha" ? "ring-3 ring-sun" : ""}`}
            />
          ) : (
            <span className="h-[4.75rem] w-[3.25rem] rounded-lg border-2 border-dashed border-ink/20" />
          )}
          <span className="text-sm font-semibold">
            {frame === 4 && name === "Asha" ? "🏆 " : ""}
            {name}
          </span>
        </span>
      ))}
    </div>
  );
}

const PILE = [1300, 1300, 2000];
/** Won tricks wait in the middle; the same player winning twice in a row takes them all. */
function PileDemo() {
  const { frame } = useFrames(PILE);
  const tricks = frame === 0 ? 1 : 2;
  return (
    <div className="flex items-center justify-center gap-4">
      <div className="flex flex-col items-center gap-1">
        {frame < 2 ? (
          <>
            <span className="relative h-[4.75rem] w-[3.25rem]">
              {Array.from({ length: tricks }, (_, i) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: a decorative stack.
                  key={i}
                  className="absolute inset-0 motion-safe:animate-card-in"
                  style={{ translate: `${i * 4}px ${-i * 4}px` }}
                >
                  <CardBack className="size-full rounded-lg shadow" />
                </span>
              ))}
            </span>
            <span className="text-sm font-semibold">
              Pile · {tricks} trick{tricks > 1 ? "s" : ""}
            </span>
          </>
        ) : (
          <span className="h-[4.75rem] w-[3.25rem] rounded-lg border-2 border-dashed border-ink/20" />
        )}
      </div>
      <span className="text-sm font-bold">
        {frame === 0 && "Ravi wins one 🔥"}
        {frame === 1 && "Ravi wins again…"}
        {frame === 2 && "…and takes it all!"}
      </span>
    </div>
  );
}

const TENS_FRAMES = [700, 700, 700, 2000];
function TensDemo() {
  const { frame } = useFrames(TENS_FRAMES);
  const tens: Card[] = ["H10", "S10", "D10", "C10"];
  return (
    <div className="flex justify-center gap-1.5">
      {tens.map((t, i) =>
        i <= frame ? (
          <TenChip key={t} card={t} className="h-10 px-2 text-xl motion-safe:animate-card-in" />
        ) : (
          <span key={t} className="h-10 w-12 rounded-md border-2 border-dashed border-ink/20" />
        ),
      )}
      {frame === 3 && <span className="self-center text-2xl">👑</span>}
    </div>
  );
}

export const mendiRules: RuleStep[] = [
  {
    title: "Two teams",
    body: "Four players. Your partner sits across from you — you win and lose together. Turns go round to the right.",
    Demo: TeamsDemo,
  },
  {
    title: "Catch the tens",
    body: (
      <>
        The whole game is about the <strong>four tens</strong>. The dealing team needs{" "}
        <strong>3</strong> of them to win the hand, the other team just <strong>2</strong>. All four
        is a <strong>Kot</strong> 👑 — and so is winning 7 hands in a row.
      </>
    ),
    Demo: TensDemo,
  },
  {
    title: "Trumps",
    body: "Everyone first gets 5 cards. The player after the dealer looks at theirs and taps the suit they're strongest in. Then 8 more cards arrive, 13 in all.",
  },
  {
    title: "Follow suit",
    body: (
      <>
        Play a card of the suit that was led if you can — the cards you may play glow. If you can't,
        play anything. The <strong>highest trump</strong> wins, otherwise the highest of the suit
        led. If your partner is winning, it's a good moment to drop a ten!
      </>
    ),
    Demo: TrickDemo,
  },
  {
    title: "The pile in the middle",
    body: (
      <>
        Won tricks don't go to anyone yet — they wait in a <strong>pile</strong>. When the{" "}
        <strong>same player wins two tricks in a row</strong>, their team takes the whole pile, tens
        and all. Watch for the 🔥. The last trick takes whatever is left.
      </>
    ),
    Demo: PileDemo,
  },
  {
    title: "Winning",
    body: "Play as many hands as you like. The team with the most Kots wins, then the most hands won. Tap 📋 Scores any time.",
  },
];
