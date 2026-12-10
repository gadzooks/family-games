import { describe, expect, it } from "vitest";
import { createSeededRandom, createTestCtx, freshRoll, rollDie, shuffle } from "./random";

describe("createSeededRandom", () => {
  it("is deterministic for a given seed", () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    const seqA = Array.from({ length: 10 }, a);
    const seqB = Array.from({ length: 10 }, b);
    expect(seqA).toEqual(seqB);
  });

  it("differs across seeds", () => {
    expect(createSeededRandom(1)()).not.toBe(createSeededRandom(2)());
  });

  it("stays in [0, 1)", () => {
    const r = createSeededRandom(7);
    for (let i = 0; i < 10_000; i++) {
      const x = r();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe("rollDie", () => {
  it("produces every face 1..6 and nothing else", () => {
    const ctx = createTestCtx(123);
    const counts = new Map<number, number>();
    for (let i = 0; i < 6000; i++) {
      const v = rollDie(ctx);
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    // Loose uniformity check: each face within ±20% of 1000.
    for (const n of counts.values()) {
      expect(n).toBeGreaterThan(800);
      expect(n).toBeLessThan(1200);
    }
  });

  it("respects the sides argument", () => {
    const ctx = createTestCtx(5);
    for (let i = 0; i < 500; i++) {
      const v = rollDie(ctx, 3);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(3);
    }
  });
});

describe("shuffle", () => {
  it("returns a permutation and leaves the input alone", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(input, createSeededRandom(3));
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it("is deterministic for a seed and puts every item everywhere", () => {
    expect(shuffle([1, 2, 3], createSeededRandom(9))).toEqual(
      shuffle([1, 2, 3], createSeededRandom(9)),
    );
    const r = createSeededRandom(5);
    const firsts = new Set<number>();
    for (let i = 0; i < 200; i++) firsts.add(shuffle([1, 2, 3, 4], r)[0] as number);
    expect(firsts).toEqual(new Set([1, 2, 3, 4]));
  });
});

describe("freshRoll", () => {
  it("is true only when new dice differ from the old ones", () => {
    expect(freshRoll(null, [3, 4])).toBe(true);
    expect(freshRoll([3, 4], [5, 6])).toBe(true);
    expect(freshRoll({ w1: 1, w2: 2 }, { w1: 1, w2: 2 })).toBe(false); // same values
    expect(freshRoll([3, 4], null)).toBe(false); // dice cleared
    expect(freshRoll(undefined, undefined)).toBe(false);
  });
});
