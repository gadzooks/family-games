import { COLORS, type Dice } from "@fg/game-qwixx";

export interface DieTiming {
  delayMs: number;
  durationMs: number;
  /** Keeps rolling after the others have settled. */
  straggler: boolean;
  /** Whole turns about each axis during this roll (sign = direction). */
  turnsX: number;
  turnsY: number;
  /** How crooked it comes to rest, in degrees. */
  tilt: number;
  /** Bounce height in px. */
  lift: number;
}

/**
 * A small seeded random generator (mulberry32). The seed comes from the rolled numbers, so
 * the animation looks random but is the same on every phone (nice on a video call).
 */
function seeded(seed: number): (min: number, max: number) => number {
  let a = seed >>> 0;
  return (min, max) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return min + (((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * (max - min);
  };
}

/** How many dice linger: usually one or two, sometimes more for drama. */
function stragglerCount(roll: number): number {
  if (roll < 0.35) return 1;
  if (roll < 0.7) return 2;
  if (roll < 0.9) return 3;
  return 4;
}

/** Timings for the six dice (w1, w2, red, yellow, green, blue). */
export function rollTimings(dice: Dice | null): DieTiming[] {
  const values = [dice?.w1, dice?.w2, ...COLORS.map((c) => dice?.[c])];
  const random = seeded(values.reduce<number>((seed, v) => seed * 7 + (v ?? 0), 0));

  // Shuffle the dice still in play; the first few of the shuffle are the stragglers.
  const order = values
    .flatMap((v, i) => (v === undefined ? [] : [{ i, key: random(0, 1) }]))
    .sort((a, b) => a.key - b.key)
    .map((d) => d.i);
  // Always leave at least one die that lands early, so the others stand out.
  const count = Math.min(stragglerCount(random(0, 1)), order.length - 1);
  const stragglers = order.slice(0, count);

  return values.map((_, i) => {
    const rank = stragglers.indexOf(i);
    const straggler = rank >= 0;
    // The first straggler is the dramatic one: it is always among the very last.
    const durationMs = Math.round(
      rank === 0 ? random(2900, 3700) : straggler ? random(1700, 2900) : random(700, 1300),
    );
    const seconds = durationMs / 1000;
    const direction = random(0, 1) < 0.5 ? -1 : 1;
    return {
      delayMs: Math.round(random(0, 220)),
      durationMs,
      straggler,
      turnsX: Math.max(1, Math.round(seconds * random(1, 2.3))),
      turnsY: direction * Math.max(1, Math.round(seconds * random(0.4, 1.4))),
      tilt: Math.round(random(-8, 8)),
      lift: Math.round(straggler ? random(16, 26) : random(8, 18)),
    };
  });
}

/** When the last die has landed. */
export const rollLength = (timings: DieTiming[]): number =>
  Math.max(...timings.map((t) => t.delayMs + t.durationMs));

/** Share of the spin spent slowing down, before the die rocks to a stop. */
const SPIN_PART = 0.8;

/**
 * A CSS `linear()` easing curve: starts fast, steadily slows down, tips a little past the
 * face, then rocks back and settles. Browsers without `linear()` ignore it and use the
 * plain slow-down from index.css.
 */
export function rollEasing(timing: DieTiming): string {
  // The overshoot is a fixed angle, so it is a smaller share of a longer spin.
  const rock = (timing.straggler ? 30 : 14) / (Math.abs(timing.turnsX) * 360);
  const points: [progress: number, time: number][] = [];
  for (let step = 0; step <= 16; step++) {
    const u = step / 16;
    points.push([(1 + rock) * (1 - (1 - u) ** 3), u * SPIN_PART]);
  }
  // Rock back and forth, each swing smaller than the last.
  points.push([1 - rock * 0.45, 0.9], [1 + rock * 0.15, 0.96], [1, 1]);
  return `linear(${points.map(([p, t]) => `${p.toFixed(4)} ${(t * 100).toFixed(1)}%`).join(", ")})`;
}
