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
