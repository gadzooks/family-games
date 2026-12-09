import type { Color } from "@fg/game-qwixx";
import { useEffect, useState } from "react";
import { Die } from "../../games/qwixx/dice";
import type { DieTiming } from "../../games/qwixx/roll";
import { between, type IntroProps, ms, Stamp, useStep, vars } from "./parts";
import { seeded } from "./pick";

// Start-of-game shows for the dice games, with the same 3D dice Qwixx rolls.

const DICE: (Color | undefined)[] = [undefined, undefined, "red", "yellow", "green", "blue"];

/** A die's tumble: whole turns about each axis over `durationMs`, landing a bit crooked. */
const tumble = (random: () => number, durationMs: number, delayMs = 0): DieTiming => ({
  delayMs: ms(delayMs),
  durationMs: ms(durationMs),
  straggler: false,
  turnsX: 3,
  turnsY: random() < 0.5 ? -2 : 2,
  tilt: between(random, -12, 12),
  lift: 0,
});

/** The die spins only once its roll counter moves on from 0, so bump it after mounting. */
function useRolled(atMs = 0): number {
  const [rollId, setRollId] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setRollId(1), ms(atMs));
    return () => clearTimeout(t);
  }, [atMs]);
  return rollId;
}

/** A handful of dice thrown in from the side, bouncing and tumbling to a stop. */
export function Throw({ seed }: IntroProps) {
  const [dice] = useState(() => {
    const random = seeded(seed);
    return DICE.map((color, i) => ({
      i,
      color,
      value: 1 + Math.floor(random() * 6),
      timing: tumble(random, 1300, i * 60),
      style: vars({
        "--x": `${(i - 2.5) * 3.3}rem`,
        animation: `intro-throw ${ms(1300)}ms ${ms(i * 60)}ms both`,
      }),
    }));
  });
  const rollId = useRolled();
  return (
    <div className="absolute inset-0">
      {dice.map((d) => (
        <span
          key={d.i}
          className="absolute top-[calc(50%-1.375rem)] left-[calc(50%-1.375rem)] scale-[1.1]"
          style={d.style}
        >
          <Die value={d.value} color={d.color} rollId={rollId} timing={d.timing} />
        </span>
      ))}
    </div>
  );
}

/** A leather dice cup rattles, tips over, and the dice spill out across the table. */
export function Cup({ seed }: IntroProps) {
  const [dice] = useState(() => {
    const random = seeded(seed);
    return DICE.slice(0, 4).map((color, i) => ({
      i,
      color,
      value: 1 + Math.floor(random() * 6),
      timing: tumble(random, 800),
      left: `calc(50% + ${i * 2.9 - 3.2}rem)`,
      top: `calc(50% + ${between(random, -0.5, 2.5)}rem)`,
      animation: `intro-spill ${ms(800)}ms ${ms(1150 + i * 70)}ms cubic-bezier(0.2, 0.9, 0.4, 1) both`,
    }));
  });
  const rollId = useRolled(1150);
  return (
    <div className="absolute inset-0">
      <span
        className="absolute top-[calc(50%-5rem)] left-[calc(50%-10rem)] block h-24 w-20 rounded-t-md rounded-b-[1.75rem] border-t-[6px] border-[#4a2a12] bg-gradient-to-r from-[#5c3517] via-wood to-[#5c3517] shadow-xl"
        style={{
          transformOrigin: "50% 100%",
          animation: `intro-cup ${ms(1600)}ms ease-in-out both`,
        }}
      >
        <span className="absolute inset-x-2 top-1/2 h-1.5 rounded-full bg-sun/70" />
      </span>
      {dice.map((d) => (
        <span
          key={d.i}
          className="absolute scale-[1.05]"
          style={{ left: d.left, top: d.top, animation: d.animation }}
        >
          <Die value={d.value} color={d.color} rollId={rollId} timing={d.timing} />
        </span>
      ))}
    </div>
  );
}

const COUNT_TIMES = [80, 650, 1220].map(ms);
const COUNT_TIMING: DieTiming = {
  delayMs: 0,
  durationMs: ms(450),
  straggler: false,
  turnsX: 2,
  turnsY: 1,
  tilt: 0,
  lift: 18,
};

/** One big die lands on 3… 2… 1… GO! */
export function Countdown(_: IntroProps) {
  const step = useStep(COUNT_TIMES);
  const value = [null, 3, 2, 1][step] ?? null;
  return (
    <div className="absolute inset-0">
      <span className="absolute top-[calc(50%-1.375rem)] left-[calc(50%-1.375rem)] scale-[2.2]">
        <Die value={value} rollId={step} rolling={step > 0} timing={COUNT_TIMING} />
      </span>
      <Stamp atMs={ms(1800)} className="text-7xl">
        GO!
      </Stamp>
    </div>
  );
}
