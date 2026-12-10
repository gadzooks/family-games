import type { GameCtx } from "./types";

/**
 * Deterministic PRNG (mulberry32) for tests and replays. Same seed → same sequence.
 * Not for production dice: the server uses crypto-backed randomness.
 */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Convenience ctx for tests: seeded random, fixed clock. */
export function createTestCtx(seed = 1, now = 0): GameCtx {
  return { random: createSeededRandom(seed), now };
}

/** Roll one die: integer in [1, sides]. */
export function rollDie(ctx: GameCtx, sides = 6): number {
  return 1 + Math.floor(ctx.random() * sides);
}

/**
 * How long a fresh roll takes to land on screen (the web app's roll animation runs up to
 * ~4 s). Dice games return it from `botPauseMs`, so a computer doesn't move on a roll
 * nobody has seen yet.
 */
export const DICE_SETTLE_MS = 4000;

/** True when `next` holds dice that differ from `prev`'s: a fresh roll. Compares values. */
export function freshRoll(prev: unknown, next: unknown): boolean {
  return next != null && JSON.stringify(prev ?? null) !== JSON.stringify(next);
}

/**
 * Fisher–Yates shuffle into a new array (the input is untouched). Every order is equally
 * likely as long as `random` is uniform. Pass `ctx.random` from game code.
 */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
