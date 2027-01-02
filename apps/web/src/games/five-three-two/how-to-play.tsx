// The 5-3-2 "How to play" walkthrough: one short card per rule, with tiny looping demos
// built from the same card faces as the real table. No game state, no server.

import { useFrames } from "../../hooks/use-frames";
import { type Card, CardBack, CardFace, SUITS, SuitIcon, suitText } from "../shared/cards";
import type { RuleStep } from "../types";

const NAMES = ["Asha", "Ravi", "Kiran"];
const DISC = ["bg-lake", "bg-berry", "bg-leaf"];

/** Each round the targets move one seat on. */
const ROLES = [1800, 1800, 1800];
function RolesDemo() {
  const { frame } = useFrames(ROLES);
  const targets = [5, 3, 2].map((_, i) => [5, 3, 2][(i + 3 - frame) % 3] as number);
  return (
    <div className="flex justify-center gap-4">
      {NAMES.map((name, i) => (
        <span key={name} className="flex flex-col items-center gap-1">
          <span
            className={`flex size-11 items-center justify-center rounded-full font-display text-xl font-black text-white ${DISC[i]}`}
          >
            {targets[i]}
          </span>
          <span className="text-sm font-semibold">{name}</span>
        </span>
      ))}
    </div>
  );
}

const TRUMP = [900, 900, 1800];
function TrumpDemo() {
  const { frame } = useFrames(TRUMP);
  const hand: Card[] = ["SA", "S9", "SJ", "HK", "D8"];
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex gap-1">
        {hand.map((c) => (
          <CardFace key={c} card={c} className="scale-90" />
        ))}
      </div>
      <div className="flex gap-1.5">
        {SUITS.map((s) => (
          <span
            key={s}
            className={`flex size-10 items-center justify-center rounded-xl keep-light bg-white ring-2 transition ${
              frame === 2 && s === "S" ? "scale-110 ring-sun" : "ring-ink/10"
            }`}
          >
            <SuitIcon suit={s} className={`size-6 ${suitText(s)}`} />
          </span>
        ))}
      </div>
    </div>
  );
}

const TRICK = [900, 900, 900, 2000];
/** Hearts led; Ravi follows with the ace; Kiran has no hearts and trumps with a spade. */
function TrickDemo() {
  const { frame } = useFrames(TRICK);
  const plays: [string, Card][] = [
    ["Asha", "H9"],
    ["Ravi", "HA"],
    ["Kiran", "S8"],
  ];
  return (
    <div className="flex justify-center gap-2">
      {plays.map(([name, card], i) => (
        <span key={name} className="flex flex-col items-center gap-1">
          {i < frame ? (
            <CardFace
              card={card}
              className={`motion-safe:animate-card-in ${frame === 3 && i === 2 ? "ring-3 ring-sun" : ""}`}
            />
          ) : (
            <span className="h-[4.75rem] w-[3.25rem] rounded-lg border-2 border-dashed border-ink/20" />
          )}
          <span className="text-sm font-semibold">
            {frame === 3 && i === 2 ? "🏆 " : ""}
            {name}
          </span>
        </span>
      ))}
    </div>
  );
}

const PULL = [1200, 1200, 1800];
/** Take one face down, then give one back. */
function PullDemo() {
  const { frame } = useFrames(PULL);
  return (
    <div className="flex items-center justify-center gap-3">
      <div className="flex">
        {[0, 1, 2, 3].map((i) =>
          frame >= 1 && i === 2 ? (
            <CardFace key={i} card="HK" className="-mx-2 -translate-y-3 ring-3 ring-sun" />
          ) : (
            <CardBack key={i} className="-mx-2 h-[4.75rem] w-[3.25rem] rounded-lg" />
          ),
        )}
      </div>
      <span className="text-2xl">{frame === 2 ? "⇠" : "⇢"}</span>
      {frame === 2 ? (
        <CardFace card="C8" className="motion-safe:animate-card-in" />
      ) : (
        <span className="h-[4.75rem] w-[3.25rem] rounded-lg border-2 border-dashed border-ink/20" />
      )}
    </div>
  );
}

export const fiveRules: RuleStep[] = [
  {
    title: "Win your tricks",
    body: (
      <>
        Three players, 30 cards (8 to ace of every suit, plus 7♥ and 7♠). Aces are high. Each round
        you must win a set number of tricks: <strong>5, 3 or 2</strong>. Together that's all 10.
      </>
    ),
  },
  {
    title: "5, 3 and 2 take turns",
    body: "Your target is on your disc at the bottom of the screen, with the tricks you've won so far. Each round the targets move one seat on.",
    Demo: RolesDemo,
  },
  {
    title: "The 5 player picks trumps",
    body: "Everyone first gets 5 cards. The player who needs 5 tricks looks at theirs and taps the suit they're strongest in. Then the other 5 cards arrive.",
    Demo: TrumpDemo,
  },
  {
    title: "Follow suit",
    body: (
      <>
        Play a card of the suit that was led if you can — the cards you may play glow. If you can't,
        play anything. The <strong>highest trump</strong> wins, otherwise the highest card of the
        suit led. The winner leads next.
        <br />
        <strong>Leading trumps:</strong> only the player who chose them may lead a trump straight
        away. Everyone else waits until someone has <strong>cut</strong> (played a trump when out of
        the suit led) or the player who chose trumps has played one, unless trumps are all they have
        left.
      </>
    ),
    Demo: TrickDemo,
  },
  {
    title: "Extra tricks pay off",
    body: "Next round, for each trick you won over your target you take a card, face down, from someone who fell short — then give them back any card you don't want — even the one you just took — as long as you keep at least 1 of its suit.",
    Demo: PullDemo,
  },
  {
    title: "Scoring",
    body: (
      <>
        Each round: <strong>+1</strong> for each trick over your target, <strong>−1</strong> for
        each one short, 0 if you made it exactly. Play as many rounds as you like — the{" "}
        <strong>highest total wins</strong>. Tap 📋 Scores any time.
      </>
    ),
  },
];
