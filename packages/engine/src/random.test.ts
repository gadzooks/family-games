import { describe, expect, it } from "vitest";
import { createSeededRandom, createTestCtx, rollDie } from "./random";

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
