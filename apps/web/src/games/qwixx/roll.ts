import { COLORS, type Dice } from "@fg/game-qwixx";

/** How long a die spins; "stragglers" keep rolling after the others have settled. */
export const SPIN_MS = 900;
export const STRAGGLER_MS = [2000, 2600] as const;
const STAGGER_MS = 60;

export interface DieTiming {
  delayMs: number;
  durationMs: number;
  straggler: boolean;
}

/**
 * Timings for the six dice (w1, w2, red, yellow, green, blue). One or two are picked to
 * keep rolling. The pick is derived from the rolled numbers rather than Math.random, so
 * every phone in the room sees the same dice teetering (nice on a video call).
 */
export function rollTimings(dice: Dice | null): DieTiming[] {
  const values = [dice?.w1, dice?.w2, ...COLORS.map((c) => dice?.[c])];
  const timings = values.map((_, i) => ({
    delayMs: i * STAGGER_MS,
    durationMs: SPIN_MS,
    straggler: false,
  }));
  const inPlay = values.flatMap((v, i) => (v === undefined ? [] : [i]));
  if (inPlay.length === 0) return timings;

  const hash = values.reduce<number>((h, v) => (h * 7 + (v ?? 0)) % 100_003, 1);
  const first = inPlay[hash % inPlay.length] as number;
  const rest = inPlay.filter((i) => i !== first);
  // Two stragglers on most rolls, one on the others.
  const second = hash % 3 === 0 ? undefined : rest[Math.floor(hash / 7) % rest.length];
  const picked = second === undefined ? [first] : [second, first];
  picked.forEach((die, n) => {
    // A lone straggler gets the longest spin.
    const durationMs = STRAGGLER_MS[picked.length === 1 ? 1 : n] as number;
    timings[die] = { ...(timings[die] as DieTiming), durationMs, straggler: true };
  });
  return timings;
}

/** When the last die has landed. */
export const rollLength = (timings: DieTiming[]): number =>
  Math.max(...timings.map((t) => t.delayMs + t.durationMs));
