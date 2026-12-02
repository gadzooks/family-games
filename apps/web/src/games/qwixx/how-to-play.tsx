// how-to-play.tsx

// The Qwixx "How to play" walkthrough: one short card per rule, each with a tiny
// looping demo built from the same pieces as the real board (rows, crosses, dice).
// Everything here is scripted: no game state, no server.

import { type Color, ROW_NUMBERS } from "@fg/game-qwixx";
import { type ReactNode, useEffect, useState } from "react";
import type { RuleStep } from "../types";
import { Die } from "./dice";
import type { DieTiming } from "./roll";
import { Cross, LockIcon } from "./sheet";
import { ROW } from "./styles";

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Steps through a demo's frames (each shown for its own number of ms), then starts over.
 * Returns the current frame and how many times it has looped (starting at 1, so a die can
 * use it as its roll counter). With reduced motion, it just shows the last frame.
 */
function useFrames(durations: readonly number[]): { frame: number; loop: number } {
  const [still] = useState(prefersReducedMotion);
  const [at, setAt] = useState({ frame: 0, loop: 1 });
  useEffect(() => {
    if (still) return;
    const id = setTimeout(
      () =>
        setAt(({ frame, loop }) =>
          frame + 1 < durations.length ? { frame: frame + 1, loop } : { frame: 0, loop: loop + 1 },
        ),
      durations[at.frame],
    );
    return () => clearTimeout(id);
  }, [at, durations, still]);
  return still ? { frame: durations.length - 1, loop: 0 } : at;
}

type CellLook = "hot" | "bad";

/** A row of the score sheet in miniature. `crossed` cells get the real pen-stroke cross. */
function MiniRow({
  color,
  crossed = [],
  dead = [],
  look = {},
  locked = false,
  faded = false,
}: {
  color: Color;
  crossed?: number[];
  dead?: number[];
  look?: Partial<Record<number, CellLook>>;
  locked?: boolean;
  faded?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-12 gap-0.5 rounded-md p-0.5 transition-opacity ${ROW[color].bg} ${
        faded ? "opacity-40" : ""
      }`}
    >
      {ROW_NUMBERS[color].map((n) => {
        const state = look[n];
        return (
          <span
            key={n}
            className={`relative flex h-6 items-center justify-center rounded text-[11px] font-bold tabular-nums transition ${
              state === "hot"
                ? "z-10 scale-125 bg-sun text-ink shadow-md ring-2 ring-ink"
                : state === "bad"
                  ? "z-10 animate-shake bg-white text-berry ring-2 ring-berry"
                  : `bg-white/90 ${ROW[color].text}`
            } ${dead.includes(n) && !crossed.includes(n) ? "opacity-30" : ""}`}
          >
            {n}
            {crossed.includes(n) && <Cross compact />}
          </span>
        );
      })}
      <span
        className={`flex h-6 items-center justify-center rounded ${
          locked ? "animate-banner-pop bg-ink text-white" : "bg-white/40 text-white"
        }`}
      >
        <LockIcon compact />
      </span>
    </div>
  );
}

/** A short caption that pops in whenever its text changes. */
function Caption({ children, tone = "ink" }: { children: ReactNode; tone?: "ink" | "berry" }) {
  return (
    <p
      key={String(children)}
      className={`animate-banner-pop text-center font-display text-sm font-bold ${
        tone === "berry" ? "text-berry" : "text-ink"
      }`}
    >
      {children}
    </p>
  );
}

// A quick, cheerful tumble for the demo dice (the real game derives these from the roll).
const tumble = (turnsX: number, tilt: number): DieTiming => ({
  delayMs: 0,
  durationMs: 900,
  straggler: false,
  turnsX,
  turnsY: 1,
  tilt,
  lift: 12,
});
const TUMBLES = [tumble(2, 6), tumble(-2, -8), tumble(3, 3), tumble(-3, -4), tumble(2, 9)];

/** A die in a demo: tumbles at the start of every loop, can glow to say "use me". */
function DemoDie({
  value,
  color,
  loop,
  rolling,
  glow = false,
  i = 0,
}: {
  value: number;
  color?: Color;
  loop: number;
  rolling: boolean;
  glow?: boolean;
  i?: number;
}) {
  return (
    <div
      className={`rounded-lg p-0.5 transition ${glow ? "ring-4 ring-sun" : "ring-4 ring-transparent"}`}
    >
      <Die
        value={value}
        color={color}
        rollId={loop}
        rolling={rolling}
        timing={TUMBLES[i % TUMBLES.length]}
      />
    </div>
  );
}

// ---- The demos, one per card ------------------------------------------------------

const FOUR_ROWS = [900, 700, 700, 700, 1800] as const;
function FourRowsDemo() {
  const { frame } = useFrames(FOUR_ROWS);
  const upTo = (k: number, nums: number[]) => (frame >= k ? nums : []);
  return (
    <div className="flex w-full flex-col gap-1">
      <MiniRow color="red" crossed={upTo(1, [3, 6])} />
      <MiniRow color="yellow" crossed={upTo(2, [5])} />
      <MiniRow color="green" crossed={upTo(3, [10, 8])} />
      <MiniRow color="blue" crossed={upTo(4, [11, 7, 4])} />
    </div>
  );
}

const LEFT_TO_RIGHT = [1500, 2500, 3000, 3500] as const;
function LeftToRightDemo() {
  const { frame } = useFrames(LEFT_TO_RIGHT);
  const crossed = frame === 0 ? [] : frame === 1 ? [3] : [3, 6];
  return (
    <div className="flex w-full flex-col gap-3">
      <MiniRow
        color="red"
        crossed={crossed}
        dead={frame >= 1 ? [2, ...(frame >= 2 ? [4, 5] : [])] : []}
        look={frame === 3 ? { 4: "bad" } : {}}
      />
      {frame === 1 && <Caption>Cross off 3…</Caption>}
      {frame === 2 && <Caption>…skip ahead to 6. Fine!</Caption>}
      {frame === 3 && <Caption tone="berry">Back to 4? Too late ✗</Caption>}
    </div>
  );
}

const WHITE_DICE = [1100, 900, 2200] as const;
function WhiteDiceDemo() {
  const { frame, loop } = useFrames(WHITE_DICE);
  const players: { name: string; color?: Color }[] = [
    { name: "Asha", color: "red" },
    { name: "Ravi", color: "blue" },
    { name: "You" },
  ];
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div className="flex items-center gap-3">
        <DemoDie value={4} loop={loop} rolling={frame === 0} i={0} />
        <DemoDie value={5} loop={loop} rolling={frame === 0} i={1} />
        <span
          className={`font-display text-xl font-black transition-opacity ${frame >= 1 ? "opacity-100" : "opacity-0"}`}
        >
          = 9
        </span>
      </div>
      <div className="flex w-full flex-col gap-1">
        {players.map((p) => (
          <div key={p.name} className="flex items-center gap-2">
            <span className="w-10 shrink-0 text-right text-xs font-bold text-ink/60">{p.name}</span>
            <div className="min-w-0 flex-1">
              {p.color ? (
                <MiniRow color={p.color} crossed={frame >= 2 ? [9] : []} />
              ) : (
                <div className="flex h-7 items-center rounded-md bg-ink/5 px-2 text-xs font-semibold text-ink/50">
                  {frame >= 2 ? "Pass — that's allowed too" : "…"}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const COLOR_COMBO = [1100, 1300, 2200] as const;
function ColorComboDemo() {
  const { frame, loop } = useFrames(COLOR_COMBO);
  const rolling = frame === 0;
  const glow = frame >= 1;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className="flex scale-[0.8] items-center gap-1">
        <DemoDie value={3} loop={loop} rolling={rolling} glow={glow} i={0} />
        <DemoDie value={4} loop={loop} rolling={rolling} i={1} />
        <DemoDie value={5} color="red" loop={loop} rolling={rolling} glow={glow} i={2} />
        <DemoDie value={2} color="yellow" loop={loop} rolling={rolling} i={3} />
        <DemoDie value={6} color="green" loop={loop} rolling={rolling} i={4} />
        <DemoDie value={1} color="blue" loop={loop} rolling={rolling} i={0} />
      </div>
      {frame >= 1 ? <Caption>White 3 + red 5 = red 8</Caption> : <Caption>Your roll!</Caption>}
      <div className="w-full">
        <MiniRow
          color="red"
          crossed={frame >= 2 ? [8] : []}
          look={frame === 1 ? { 8: "hot" } : {}}
        />
      </div>
    </div>
  );
}

const PENALTY = [1300, 1300, 2200] as const;
function PenaltyDemo() {
  const { frame } = useFrames(PENALTY);
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <Caption>
        {frame === 0 ? "Your turn…" : frame === 1 ? "No good numbers 😬" : "Penalty!"}
      </Caption>
      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink/60">
        <span className="mr-1 uppercase tracking-wide">Penalties</span>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className="relative flex size-7 items-center justify-center rounded ring-2 ring-ink/20"
          >
            {i === 0 && frame >= 2 && <Cross compact={false} />}
          </span>
        ))}
        <span
          className={`ml-2 font-display text-2xl font-black text-berry ${
            frame >= 2 ? "animate-banner-pop" : "invisible"
          }`}
        >
          −5
        </span>
      </div>
    </div>
  );
}

const LOCK = [2500, 2500, 4000] as const;
function LockDemo() {
  const { frame } = useFrames(LOCK);
  const base = [12, 10, 9, 7, 5];
  return (
    <div className="flex w-full flex-col gap-2">
      <Caption>
        {frame === 0
          ? "5 crosses in green ✔"
          : frame === 1
            ? "Now the 2 is allowed…"
            : "Locked! Green is out for everyone"}
      </Caption>
      <MiniRow
        color="green"
        crossed={frame >= 2 ? [...base, 2] : base}
        dead={[11, 8, 6, 4, 3]}
        look={frame === 1 ? { 2: "hot" } : {}}
        locked={frame >= 2}
      />
      <MiniRow color="blue" crossed={[11, 9]} faded={frame >= 2} />
    </div>
  );
}

// Points for 1..12 crosses in a row: 1, 3, 6, 10, 15… (each extra X is worth one more).
const points = (marks: number) => (marks * (marks + 1)) / 2;
const SCORING = [700, 600, 600, 600, 600, 600, 1800] as const;
const SCORE_ROW = [2, 3, 5, 6, 8, 9, 11];
function ScoringDemo() {
  const { frame } = useFrames(SCORING);
  const marks = frame + 1;
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div className="w-full">
        <MiniRow color="yellow" crossed={SCORE_ROW.slice(0, marks)} />
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-semibold text-ink/60">
          {marks} X{marks === 1 ? "" : "'s"} =
        </span>
        <span key={marks} className="animate-banner-pop font-display text-4xl font-black">
          {points(marks)}
        </span>
        <span className="text-sm font-semibold text-ink/60">
          {marks === 1 ? "point" : "points"}
        </span>
      </div>
    </div>
  );
}

/** One line of the cheat sheet: an emoji, a bold label, then the rule. */
function Point({ icon, label, children }: { icon: string; label: string; children: ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm leading-snug">
      <span className="text-base" aria-hidden="true">
        {icon}
      </span>
      <div>
        <strong className="font-display text-ink">{label}</strong> {children}
      </div>
    </li>
  );
}

const SUMMARY = (
  <>
    <ul className="mt-2 flex flex-col gap-2.5 rounded-2xl bg-white p-3 ring-2 ring-ink/5">
      <Point icon="🎯" label="Goal:">
        cross off as many numbers as you can. Most points wins.
      </Point>
      <Point icon="🎲" label="Your roll:">
        ① white dice total in any row, ② one white + one coloured die in that colour's row. Both
        optional, but cross nothing at all and it's <strong className="text-berry">−5</strong>.
      </Point>
      <Point icon="👀" label="Others' rolls:">
        white dice total in any row, or pass. No penalty.
      </Point>
      <Point icon="🔒" label="Lock:">
        5 X's in a row? Cross its last number (12 or 2) to close it for everyone.
      </Point>
      <Point icon="🏁" label="Ends:">
        when 2 rows are locked or someone has 4 penalties.
      </Point>
    </ul>
    <p className="mt-2 text-sm">Next: each rule in action →</p>
  </>
);

export const qwixxRules: RuleStep[] = [
  {
    title: "Qwixx in 30 seconds",
    body: SUMMARY,
  },
  {
    title: "Cross off numbers",
    body: "Each player has a sheet with four coloured rows. Cross off as many numbers as you can. Most points wins!",
    Demo: FourRowsDemo,
  },
  {
    title: "Left to right only",
    body: "You can skip numbers, but anything left of your last X is gone for good.",
    Demo: LeftToRightDemo,
  },
  {
    title: "White dice are for everyone",
    body: "Players take turns rolling. On every roll, everyone may cross off the two white dice's total in any one row, or pass.",
    Demo: WhiteDiceDemo,
  },
  {
    title: "Your roll: add a colour",
    body: "The roller may also add one white die to one coloured die and cross off that total in the matching row.",
    Demo: ColorComboDemo,
  },
  {
    title: "Nothing crossed? −5",
    body: "If the roller crosses off nothing at all on their turn, they take a penalty. Passing on someone else's roll is always free.",
    Demo: PenaltyDemo,
  },
  {
    title: "Lock a row",
    body: "With 5 X's in a row you may cross its last number to lock it (bonus X!). That colour is then closed for everyone. The game ends when 2 rows are locked or someone has 4 penalties.",
    Demo: LockDemo,
  },
  {
    title: "Long rows score big",
    body: "Each row scores by how many X's it has. Add your rows, subtract penalties, and the highest total wins.",
    Demo: ScoringDemo,
  },
];
